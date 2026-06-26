# 第 12 章 · Query 改写与上下文增强

> 用户的问题往往不够精确，尤其是在多轮对话中。KoalaQA 通过多种机制增强 Query，提升检索准确率。

## 12.1 为什么需要 Query 改写

```
多轮对话场景：

用户: KoalaQA 支持哪些文档格式？
AI:   支持 Markdown、PDF、Word、HTML 等...

用户: 那图片呢？
      ↓
原始 Query: "那图片呢？"  ← 语义不完整
改写 Query: "KoalaQA 支持哪些图片格式"  ← 补全上下文
```

## 12.2 Query 增强策略

### 12.2.1 分组名拼接

```go
// 摘自 svc/llm.go:136-141
query := req.Question

groupIDs, groupNames := req.GroupInfo()

if len(groupNames) > 0 {
    query += "\n" + strings.Join(groupNames, ",")
}
```

如果用户属于"前端开发"分组，Query 会变成：

```
原始: "如何配置路由？"
增强: "如何配置路由？\n前端开发,React,Vue"
```

RAG 引擎可以利用分组信息更好地匹配文档。

### 12.2.2 聊天历史传递

```go
// 摘自 svc/llm.go:144-151
chatHistoies := make([]string, 0)
for _, v := range req.Context {
    if v.Bot {
        continue  // ← 只传用户问题，跳过 Bot 回复
    }
    chatHistoies = append(chatHistoies, v.Content)
}
```

聊天历史传给 RAG 引擎：

```go
// 摘自 svc/llm.go:617-622
rewrittenQuery, records, err := l.rag.QueryRecords(ctx, rag.QueryRecordsReq{
    DatasetID: l.dataset.GetBackendID(ctx),
    Query:     query,
    Metadata:  metadata,
    Histories: histories,  // ← 聊天历史
})
```

RAG 引擎内部会利用历史进行 Query 改写。

### 12.2.3 RAG 引擎的 Query 改写

raglite SDK 的 `Retrieve` 接口会返回改写后的 Query：

```go
// 摘自 pkg/rag/ct.go:113-143
res, err := c.client.Search.Retrieve(ctx, &raglite.RetrieveRequest{
    DatasetID:           req.DatasetID,
    Query:               req.Query,
    TopK:                req.TopK,
    Metadata:            metadata,
    Tags:                req.Tags,
    SimilarityThreshold: req.SimilarityThreshold,
    MaxChunksPerDoc:     req.MaxChunksPerDoc,
    ChatHistory:         chatHistory,  // ← 聊天历史
})
// ...
return res.Query, nodes, nil  // ← res.Query 是改写后的 Query
```

改写后的 Query 会传递给 LLM，帮助 LLM 理解用户真实意图。

## 12.3 完整的 Query 流转

```
[用户输入] "那图片呢？"
    ↓
[Step 1] 拼接分组名
    → "那图片呢？\n前端开发,React"
    ↓
[Step 2] 提取聊天历史
    → ["KoalaQA 支持哪些文档格式？"]
    ↓
[Step 3] 传递给 RAG
    → rag.QueryRecords(query, histories)
    ↓
[Step 4] RAG 内部改写
    → rewrittenQuery = "KoalaQA 支持哪些图片格式"
    ↓
[Step 5] 传递给 LLM
    → System Prompt 中使用 rewrittenQuery
```

## 12.4 帖子场景的 Query 构建

论坛帖子的 Query 构建更加复杂：

```go
// 摘自 pkg/llm/discussion.go:118-127
func (t *DiscussionPromptTemplate) Question() string {
    q := t.Discussion.Title
    if t.Discussion.Content != "" {
        q += " " + t.Discussion.Content  // ← 标题 + 内容
    }
    if t.NewComment != nil {
        q += " " + t.NewComment.Content  // ← 加上新评论内容
    }
    return q
}
```

## 12.5 内容清洗

对于过长的内容，会进行清洗：

```go
// 摘自 pkg/llm/discussion.go:136-140
// 清理帖子内容中的无意义内容（base64图片、冗长日志等），避免 token 超限
// maxLen=8000 约为 ~3000-4000 tokens，为知识库检索和回复留出空间
t.Discussion.Content = util.CleanContentForLLM(t.Discussion.Content, 8000)
if t.NewComment != nil {
    t.NewComment.Content = util.CleanContentForLLM(t.NewComment.Content, 1000)
}
```

`CleanContentForLLM` 会：
- 移除 base64 图片
- 截断冗长日志
- 保留关键信息

## 12.6 检索内容构建

用于 RAG 索引的纯文本内容：

```go
// 摘自 pkg/llm/discussion.go:155-177
func (t *DiscussionPromptTemplate) BuildContentForRetrieval() string {
    var builder strings.Builder

    // 添加帖子标题和内容
    builder.WriteString(t.Discussion.Title)
    builder.WriteString("\n")
    builder.WriteString(t.Discussion.Content)
    builder.WriteString("\n")

    // 添加所有评论内容（按时间排序）
    comments := make([]model.CommentDetail, len(t.AllComments))
    copy(comments, t.AllComments)
    sort.Slice(comments, func(i, j int) bool {
        return comments[i].CreatedAt < comments[j].CreatedAt
    })

    for _, comment := range comments {
        builder.WriteString(comment.Content)
        builder.WriteString("\n")
    }

    return strings.TrimSpace(builder.String())
}
```

按时间顺序拼接标题 + 内容 + 所有评论，形成完整的检索文本。

## 12.7 双次索引的 Query 差异

帖子会被索引两次，两次使用不同的内容：

```go
// 摘自 sub/disc_rag.go:67-116
func (d *DiscRag) handleInsert(ctx context.Context, data topic.MsgDiscChange) error {
    // 第一次：完整内容（包含评论）
    ragRes, err := d.llm.GeneratePrompt(ctx, svc.GeneratePromptOpts{
        Mode:    svc.PromptModeRetrieval,
        DiscIDs: []uint{data.DiscID},
    })
    content := ragRes.Content
    
    ragID, err := d.rag.UpsertRecords(ctx, rag.UpsertRecordsReq{
        DatasetID:  forum.DatasetID,
        DocumentID: data.RagID,
        Title:      disc.Title,
        Content:    content,  // ← 完整内容
        Metadata:   disc.Metadata(),
    })
    
    // 第二次：无评论内容（仅标题 + 帖子正文）
    noCommRes, err := d.llm.GeneratePrompt(ctx, svc.GeneratePromptOpts{
        Mode:    svc.PromptModeRetrievalNoComments,
        DiscIDs: []uint{data.DiscID},
    })
    
    _, err = d.rag.UpsertRecords(ctx, rag.UpsertRecordsReq{
        DatasetID:        forum.DatasetID,
        DocumentID:       ragID,
        Content:          noCommRes.Content,  // ← 仅标题+正文
        Metadata:         disc.Metadata(),
        KeywordsOnlyMode: true,  // ← 关键词模式
    })
}
```

| 索引 | 内容 | 模式 | 用途 |
|------|------|------|------|
| 第一次 | 标题+正文+评论 | 完整索引 | 语义检索 |
| 第二次 | 标题+正文 | 关键词模式 | 精准匹配 |

## 小结

- **分组名拼接**：将用户分组信息注入 Query
- **聊天历史**：传递多轮对话上下文给 RAG 引擎
- **RAG 改写**：raglite 内部根据历史改写 Query
- **内容清洗**：移除 base64、截断冗长内容
- **双次索引**：完整索引 + 关键词模式，覆盖不同检索场景
