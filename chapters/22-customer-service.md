# 第 22 章 · 客服对话主流程

> 从用户输入到 AI 回答，KoalaQA 的客服对话经历了完整的流水线。本章端到端解析 Ask 流程。

## 22.1 完整流程

```
[用户输入问题]
    |
    v
[Discussion.Ask]
    |
    +---> 限流检查 (20秒内最多3次)
    +---> WebPlugin 权限检查
    +---> Session 有效性检查
    +---> 发布热门问题消息
    |
    v
[分组路由] (如果未手动选择)
    |
    +---> detectAskGroups()
    |       |
    |       +---> buildAskGroupRouteOptions()
    |       +---> LLM.RouteGroups() -> 选 2-3 个标签
    |
    v
[记录用户问题到 AskSession]
    |
    v
[LLM.StreamAnswer]
    |
    +---> queryKnowledgeDocuments()
    |       |
    |       +---> rag.QueryRecords() -> 语义检索
    |       +---> doc.GetByRagIDs() -> 回查详情
    |       +---> 清理孤儿记录
    |
    +---> 关键词过滤设置
    +---> StreamChat() -> LLM API 流式调用
    |
    v
[流式解析]
    |
    +---> 首字符 1/2/3 分类
    +---> AC 自动机关键词过滤
    +---> StreamItem 事件输出
    |
    v
[记录 Bot 回答到 AskSession]
    |
    v
[SSE 推送到前端]
```

## 22.2 限流机制

```go
// 摘自 svc/discussion.go:110-125
func (d *Discussion) allow(args ...any) bool {
    return d.in.Limiter.Allow(d.limitKey(args...), time.Second*20, 3)
}
```

每个 Session 20 秒内最多 3 次请求。

## 22.3 AskSession 会话管理

```go
// 摘自 svc/discussion.go:2214-2234
// 加载历史
var askHistories []GenerateContextItem
err = d.in.AskSessionRepo.List(ctx, &askHistories,
    repo.QueryWithOrderBy("created_at ASC, id ASC"),
    repo.QueryWithEqual("uuid", req.SessionID),
    repo.QueryWithEqual("summary", false),
    repo.QueryWithEqual("user_id", uid),
)

// 记录用户问题
err = d.in.AskSessionRepo.Create(ctx, &model.AskSession{
    UUID:    req.SessionID,
    UserID:  uid,
    Bot:     false,
    Content: req.Question,
    Source:  req.Source,
})
```

## 22.4 Bot 回答记录

```go
// 摘自 svc/discussion.go:2416-2428
err = d.in.AskSessionRepo.Create(context.Background(), &model.AskSession{
    UUID:      req.SessionID,
    UserID:    uid,
    Source:    req.Source,
    Bot:       true,
    Canceled:  canceled,
    NeedHuman: needHuman,
    Content:   aiResBuilder.String(),
})
```

记录包含：是否取消、是否转人工、完整回答内容。

## 22.5 默认答案

```go
// 摘自 svc/discussion.go:2243
defaultAnswer := "无法回答问题"
```

当 LLM 判断无法回答时，返回此默认答案。

## 22.6 多轮对话

聊天历史会被传递给 RAG 和 LLM：

```go
// 摘自 svc/llm.go:135-182
func (l *LLM) StreamAnswer(ctx context.Context, sysPrompt string, req GenerateReq) (*llm.Stream[string], error) {
    // 聊天历史传给 RAG 用于 Query 改写
    chatHistoies := make([]string, 0)
    for _, v := range req.Context {
        if v.Bot { continue }
        chatHistoies = append(chatHistoies, v.Content)
    }
    
    rewrittenQuery, knowledgeDocuments, err := l.queryKnowledgeDocuments(ctx, query, metadata, chatHistoies...)
    
    // 聊天历史传给 LLM 用于上下文理解
    stream, err := l.StreamChat(ctx, sysPrompt, req.Prompt, params, req.Histories()...)
}
```

## 小结

- **完整流水线**：限流 -> 分组路由 -> 知识检索 -> LLM 生成 -> 流式输出
- **限流保护**：20 秒 3 次
- **会话管理**：AskSession 记录完整的对话历史
- **多轮对话**：历史同时传给 RAG 和 LLM
- **降级策略**：无法回答时返回默认答案
