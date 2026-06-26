# 第 14 章 · QA 文档优先输出

> KoalaQA 对 QA 文档（手动录入的问答对）采用特殊处理：命中时逐字输出，禁止 LLM 改写。这是准确率提升的关键策略。

## 14.1 为什么需要 QA 文档

普通的文档（PDF/Markdown/网页）经过 RAG chunk 切割后，可能会出现：

1. **内容截断**：答案被分成多个 chunk，不完整
2. **格式破坏**：表格、列表被拆散
3. **语义偏移**：LLM 在总结时引入错误

QA 文档是**人工审核过**的问答对，质量最高。KoalaQA 的设计是：

```
QA 文档命中 → 逐字输出，禁止改写
普通文档命中 → LLM 基于内容生成回答
```

## 14.2 Prompt 中的 QA 规则

```
<!-- 摘自 pkg/llm/prompt.go:53-55 -->
### QA 文档输出
- 每个知识库文档包含 qa 字段，qa=true 表示问答原文
- 当问题匹配的知识库文档 qa=true 时，回答必须严格按照该文档 content 原文输出，禁止改写、补充或删减
```

流式版本的规则略有不同：

```
<!-- 摘自 pkg/llm/prompt.go:132-134 -->
### QA 文档输出
- 知识库文档包含 qa 字段，qa=true 表示问答原文
- 当命中的文档 qa=true 时，必须逐字使用该文档 content，禁止改写、增删或补充
```

## 14.3 代码实现

### 14.3.1 标记 QA 文档

在检索结果中，QA 文档会被标记：

```go
// 摘自 svc/llm.go:660-672
knowledgeDocs := make([]llm.KnowledgeDocument, 0, len(docs))
for _, doc := range docs {
    content := docContent[doc.RagID]
    if doc.DocType == model.DocTypeQuestion {
        content = string(doc.Markdown)  // ← 使用原始完整 Markdown
    }
    knowledgeDocs = append(knowledgeDocs, llm.KnowledgeDocument{
        Title:   doc.Title,
        Content: content,
        Source:  strconv.Itoa(int(doc.ID)),
        QA:      doc.DocType == model.DocTypeQuestion,  // ← 标记为 QA
    })
}
```

### 14.3.2 注入 Prompt

QA 标记会通过 XML 属性传入 Prompt：

```html
<!-- 摘自 pkg/llm/prompt.go:13-15 -->
<doc title="{{$doc.Title}}" id="{{$doc.Source}}" qa="{{if $doc.QA}}true{{else}}false{{end}}">
{{$doc.Content}}
</doc>
```

LLM 看到 `qa="true"` 后，会严格遵守逐字输出规则。

## 14.4 QA 文档的内容处理

普通文档使用 RAG 返回的 chunk 内容，QA 文档直接使用原始 Markdown：

```go
content := docContent[doc.RagID]          // 普通文档：RAG chunk
if doc.DocType == model.DocTypeQuestion {
    content = string(doc.Markdown)         // QA 文档：原始完整内容
}
```

这保证了：
- QA 答案**不被 chunk 切割**
- **格式完整**（表格、列表、代码块等）
- **无信息遗漏**

## 14.5 QA 文档的创建

管理员可以通过后台创建 QA 文档：

```go
// 摘自 svc/kb_docment.go:337-369
func (d *KBDocument) CreateQA(ctx context.Context, kbID uint, req DocCreateQAReq) (uint, error) {
    doc := model.KBDocument{
        KBID:     kbID,
        DocType:  model.DocTypeQuestion,  // ← 标记为 QA 类型
        Title:    req.Title,
        Desc:     req.Desc,
        Markdown: []byte(req.Markdown),   // ← 完整的问答内容
        Status:   model.DocStatusExportSuccess,  // ← 直接标记为成功
        ExportAt: model.Timestamp(time.Now().Unix()),
    }
    err := d.repoDoc.Create(ctx, &doc)
    if err != nil {
        return 0, err
    }

    // 发布消息触发 RAG 索引
    if err := d.pub.Publish(ctx, topic.TopicKBDocumentRag, topic.MsgKBDocument{
        OP:    topic.OPInsert,
        KBID:  kbID,
        DocID: doc.ID,
    }); err != nil {
        return 0, err
    }
    return doc.ID, nil
}
```

QA 文档不需要 Anydoc 转换，直接进入 RAG 索引。

## 14.6 QA 相似性检测

创建 QA 时，会检查是否与已有 QA 重复：

```go
// 摘自 pkg/llm/qa_similary.go（完整 Prompt）
var QASimilarityPrompt = `
## 角色定义
你是一个专业的问答对相似性分析专家...

## 判断标准
1. **问题相似性**：
   - 问题表达的核心意图和需求是否相同
   - 允许不同的语言表达方式
   - 关注问题的本质含义而非表面文字

2. **回答相似性**：
   - 回答提供的解决方案或信息是否基本一致
   - 回答的详细程度和丰富度需要相当
   
3. **整体判断**：
   - 问题和回答都需要在语义上相似才认为是重复

## 输出要求
- 问题相似且答案相似：输出 0
- 问题相似但答案不相似：输出相似问题的 ID
- 问题不相似：输出 -1
`
```

这个机制可以：
- **避免重复 QA**：相同问题不创建多个 QA
- **发现答案不一致**：相同问题、不同答案时提醒管理员

## 14.7 QA Review 机制

管理员可以审核 AI 生成的 QA：

```go
// 摘自 svc/kb_docment.go:1325-1371
func (d *KBDocument) Review(ctx context.Context, req ReviewReq) error {
    doc, err := d.GetByID(ctx, req.KBID, req.QAID)
    // ...
    
    if req.AddNew {
        // 创建新的 QA
        err := d.repoDoc.UpdateByModel(ctx, &model.KBDocument{
            Title:    req.Title,
            Markdown: []byte(req.Content),
            Status:   model.DocStatusExportSuccess,
        }, repo.QueryWithEqual("id", req.QAID))
        // 触发 RAG 更新
        d.pub.Publish(ctx, topic.TopicKBDocumentRag, topic.MsgKBDocument{
            OP:    topic.OPUpdate,
            KBID:  req.KBID,
            DocID: req.QAID,
        })
        return nil
    }
    
    // 覆盖已有 QA
    if err := d.repoDoc.DeleteByID(ctx, req.QAID); err != nil {
        return err
    }
    err = d.repoDoc.UpdateByModel(ctx, &model.KBDocument{
        Title:    req.Title,
        Markdown: []byte(req.Content),
        Status:   model.DocStatusPendingApply,
    }, repo.QueryWithEqual("id", doc.SimilarID))
    // ...
}
```

## 14.8 QA 优先级的 Prompt 策略

Prompt 中明确要求 LLM 优先使用 QA 文档：

```
### 知识优先级
- 知识库匹配时，优先使用知识库内容
- 多个文档内容冲突时，优先采用更具体、更详细的描述
```

当 QA 文档命中时，LLM 不会尝试用自己的知识补充或改写。

## 小结

- **QA 文档** 是人工审核的高质量问答对
- **逐字输出**：命中 QA 时 LLM 被禁止改写
- **完整内容**：QA 不走 chunk 切割，使用原始 Markdown
- **相似性检测**：创建时检查是否重复
- **Review 机制**：管理员可以审核和修改 QA
- **优先级最高**：QA 文档优先于普通文档
