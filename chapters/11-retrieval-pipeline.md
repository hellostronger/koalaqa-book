# 第 11 章 · 智能检索流水线

> 这是 KoalaQA 准确率提升的**核心章节**。`queryKnowledgeDocuments` 函数是整个 AI 客服的大脑，负责从知识库中检索出最相关的内容。本章将逐行解析这个关键函数的实现。

## 11.1 流水线全景

```
[用户提问]
    ↓
[Step 1] Query 预处理
    ├→ 拼接分组名称到 Query
    └→ 提取聊天历史
    ↓
[Step 2] RAG 语义检索
    ├→ rag.QueryRecords()
    │   ├→ 向量相似度匹配
    │   ├→ Metadata 过滤
    │   ├→ ChatHistory 改写 Query
    │   └→ TopK + SimilarityThreshold 筛选
    └→ 返回 rewrittenQuery + chunks
    ↓
[Step 3] 文档详情回查
    ├→ doc.GetByRagIDs()
    └→ 获取完整文档信息（标题/类型/分组）
    ↓
[Step 4] 内容重组
    ├→ 按 DocID 合并 chunks
    ├→ QA 文档直接使用原始 Markdown
    └→ 普通文档使用 RAG chunk 内容
    ↓
[Step 5] 构建 KnowledgeDocument 列表
    ├→ Title / Content / Source / QA
    └→ 注入到 System Prompt
    ↓
[LLM 生成回答]
```

## 11.2 核心函数解析

```go
// 摘自 svc/llm.go:611-674
// queryKnowledgeDocuments 查询相关知识文档
func (l *LLM) queryKnowledgeDocuments(ctx context.Context, query string, metadata rag.Metadata, histories ...string) (string, []llm.KnowledgeDocument, error) {
    logger := l.logger.WithContext(ctx)

    logger.With("query", query).Debug("query knowledge documents")

    // ========== Step 1: RAG 语义检索 ==========
    rewrittenQuery, records, err := l.rag.QueryRecords(ctx, rag.QueryRecordsReq{
        DatasetID: l.dataset.GetBackendID(ctx),
        Query:     query,
        Metadata:  metadata,
        Histories: histories,
    })
    if err != nil {
        return "", nil, fmt.Errorf("RAG query failed: %w", err)
    }
    
    // ========== Step 2: 按文档合并 chunks ==========
    docContent := make(map[string]string)
    for _, ragRecord := range records {
        docContent[ragRecord.DocID] += "\n" + ragRecord.Content
    }
    
    // ========== Step 3: 收集 RagIDs ==========
    var (
        ragIDs []string
        ragIDM = make(map[string]struct{})
    )
    for _, record := range records {
        ragIDs = append(ragIDs, record.DocID)
        ragIDM[record.DocID] = struct{}{}
    }
    logger.With("rag_ids", ragIDs).Debug("RAG query success")
    
    // ========== Step 4: 回查文档详情 ==========
    docs, err := l.doc.GetByRagIDs(ctx, ragIDs)
    if err != nil {
        return "", nil, fmt.Errorf("get document detail failed: %w", err)
    }

    // ========== Step 5: 清理已删除的 RAG 记录 ==========
    for _, doc := range docs {
        delete(ragIDM, doc.RagID)
    }

    if len(ragIDM) > 0 {
        deleteRagIDs := make([]string, 0, len(ragIDM))
        for ragID := range ragIDM {
            deleteRagIDs = append(deleteRagIDs, ragID)
        }

        err = l.rag.DeleteRecords(ctx, l.dataset.GetBackendID(ctx), deleteRagIDs)
        if err != nil {
            logger.WithErr(err).With("rag_ids", deleteRagIDs).Warn("delete not exist rag failed")
        }
    }

    // ========== Step 6: 构建 KnowledgeDocument 列表 ==========
    knowledgeDocs := make([]llm.KnowledgeDocument, 0, len(docs))
    for _, doc := range docs {
        content := docContent[doc.RagID]
        if doc.DocType == model.DocTypeQuestion {
            content = string(doc.Markdown)  // ← QA 文档使用原始内容
        }
        knowledgeDocs = append(knowledgeDocs, llm.KnowledgeDocument{
            Title:   doc.Title,
            Content: content,
            Source:  strconv.Itoa(int(doc.ID)),
            QA:      doc.DocType == model.DocTypeQuestion,  // ← 标记为 QA
        })
    }
    return rewrittenQuery, knowledgeDocs, nil
}
```

## 11.3 六大步骤详解

### Step 1: RAG 语义检索

这是整个流水线的入口。关键参数：

| 参数 | 来源 | 作用 |
|------|------|------|
| `DatasetID` | 系统配置 | 指定检索的知识库 |
| `Query` | 用户问题 + 分组名 | 检索关键词 |
| `Metadata` | 分组过滤条件 | 精准召回 |
| `Histories` | 聊天历史 | Query 改写 |

### Step 2: 按文档合并 Chunks

RAG 返回的是 Chunk 级别的结果，同一个文档可能有多个 Chunk。这里按 `DocID` 合并：

```go
docContent := make(map[string]string)
for _, ragRecord := range records {
    docContent[ragRecord.DocID] += "\n" + ragRecord.Content
}
```

**为什么这样设计？** 一个文档可能被分成多个 Chunk，如果只返回单个 Chunk，LLM 可能无法理解完整上下文。

### Step 3-4: 回查文档详情 + 清理

回查 DB 获取文档的完整信息（标题、类型、分组等）。同时清理"孤儿记录"——RAG 中有但 DB 中没有的文档：

```go
if len(ragIDM) > 0 {
    deleteRagIDs := make([]string, 0, len(ragIDM))
    for ragID := range ragIDM {
        deleteRagIDs = append(deleteRagIDs, ragID)
    }
    err = l.rag.DeleteRecords(ctx, l.dataset.GetBackendID(ctx), deleteRagIDs)
    // ...
}
```

**这是一个数据一致性保障**：如果文档被删除但 RAG 索引没有同步清理，这里会自动修复。

### Step 5-6: 构建 KnowledgeDocument

关键区别：

```go
content := docContent[doc.RagID]
if doc.DocType == model.DocTypeQuestion {
    content = string(doc.Markdown)  // ← QA 文档使用原始完整内容
}
```

**QA 文档**（手动录入的问答对）直接使用原始 Markdown，不走 RAG chunk。这保证了：
- 答案**不被截断**
- 格式**不被破坏**
- 内容**不被遗漏**

## 11.4 KnowledgeDocument 结构

```go
// 摘自 pkg/llm/discussion.go:32-37
type KnowledgeDocument struct {
    Title   string `json:"title"`
    Content string `json:"content"`
    Source  string `json:"source,omitempty"`  // 文档 ID（用于引用来源）
    QA      bool   `json:"qa"`               // 是否为 QA 文档
}
```

## 11.5 注入 Prompt

检索结果会注入到 System Prompt 中：

```html
<!-- 摘自 pkg/llm/prompt.go:10-20 -->
<knowledge_base>
{{- if .KnowledgeDocuments}}
{{- range $i, $doc := .KnowledgeDocuments}}
<doc title="{{$doc.Title}}" id="{{$doc.Source}}" qa="{{if $doc.QA}}true{{else}}false{{end}}">
{{$doc.Content}}
</doc>
{{- end}}
{{- else}}
（空）
{{- end}}
</knowledge_base>
```

注意每个文档都带有 `qa` 属性，Prompt 中会根据这个属性决定输出策略。

## 11.6 准确率优化点

### 11.6.1 Query 增强

```go
// 摘自 svc/llm.go:136-141
query := req.Question

groupIDs, groupNames := req.GroupInfo()

if len(groupNames) > 0 {
    query += "\n" + strings.Join(groupNames, ",")  // ← 拼接分组名到 Query
}
```

将分组名称拼接到 Query 中，帮助 RAG 引擎更好地理解上下文。

### 11.6.2 聊天历史

```go
// 摘自 svc/llm.go:144-151
chatHistoies := make([]string, 0)
for _, v := range req.Context {
    if v.Bot {
        continue  // ← 跳过 Bot 回复，只用用户问题
    }
    chatHistoies = append(chatHistoies, v.Content)
}
```

聊天历史传给 RAG 引擎，用于 Query 改写。例如：

```
用户: KoalaQA 怎么安装？
AI:   使用 Docker 一键安装...
用户: 需要多少内存？
      ↓
Query 改写: "KoalaQA 安装需要多少内存？"
```

### 11.6.3 Metadata 过滤

```go
rewrittenQuery, knowledgeDocuments, err := l.queryKnowledgeDocuments(ctx, query, model.KBDocMetadata{
    GroupIDs: groupIDs,  // ← 只检索用户有权限的分组
})
```

按分组过滤，确保用户只能看到自己有权限的知识。

## 11.7 引用来源追踪

LLM 返回的回答会附带引用来源：

```go
// 摘自 svc/llm.go:312-317
if botInfo.AnswerRef && len(resp.Sources) > 0 {
    resp.Answer += "\n\n---\n\n" + "引用来源: "
    for i, source := range resp.Sources {
        resp.Answer += fmt.Sprintf(`<span data-tooltip="<h3>来源</h3><br>%s">[%d]</span> `, source.Title, i+1)
    }
}
```

用户可以通过悬停查看引用了哪些文档，增强可信度。

## 11.8 流水线时序图

```
User         Discussion       LLM            RAG            DB
  │              │              │              │              │
  │──Ask()──────→│              │              │              │
  │              │              │              │              │
  │              │──StreamAnswer()→│           │              │
  │              │              │              │              │
  │              │              │──QueryRecords()→│           │
  │              │              │  (query+metadata+histories) │
  │              │              │              │              │
  │              │              │←─rewrittenQuery+chunks──────│
  │              │              │              │              │
  │              │              │──GetByRagIDs()─────────────→│
  │              │              │              │              │
  │              │              │←─docs[]─────────────────────│
  │              │              │              │              │
  │              │              │──Build Prompt               │
  │              │              │  (System + Knowledge + Question)
  │              │              │              │              │
  │              │              │──StreamChat()→LLM API       │
  │              │              │              │              │
  │←──SSE stream─│←─────────────│              │              │
```

## 小结

- `queryKnowledgeDocuments` 是准确率提升的**核心函数**
- 六大步骤：Query 预处理 → RAG 检索 → 合并 chunks → 回查详情 → 清理孤儿 → 构建文档
- **QA 文档特殊处理**：直接使用原始 Markdown，不经过 chunk 切割
- **Query 增强**：拼接分组名 + 聊天历史改写
- **Metadata 过滤**：按分组精准召回
- **引用追踪**：回答附带文档来源
- **数据一致性**：自动清理 RAG 孤儿记录
