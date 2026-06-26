# 第 26 章 · 帖子 RAG 自动索引

> 论坛帖子会被自动索引到 RAG 引擎，让 AI 客服可以引用社区的历史讨论。

## 26.1 双次索引策略

```go
// 摘自 sub/disc_rag.go:67-117
func (d *DiscRag) handleInsert(ctx context.Context, data topic.MsgDiscChange) error {
    // 第一次：完整内容索引（标题+正文+评论）
    ragRes, err := d.llm.GeneratePrompt(ctx, svc.GeneratePromptOpts{
        Mode:    svc.PromptModeRetrieval,
        DiscIDs: []uint{data.DiscID},
    })
    
    ragID, err := d.rag.UpsertRecords(ctx, rag.UpsertRecordsReq{
        DatasetID:  forum.DatasetID,
        DocumentID: data.RagID,
        Title:      disc.Title,
        Content:    ragRes.Content,
        Metadata:   disc.Metadata(),
    })
    
    // 第二次：关键词模式索引（仅标题+正文，无评论）
    noCommRes, err := d.llm.GeneratePrompt(ctx, svc.GeneratePromptOpts{
        Mode:    svc.PromptModeRetrievalNoComments,
        DiscIDs: []uint{data.DiscID},
    })
    
    _, err = d.rag.UpsertRecords(ctx, rag.UpsertRecordsReq{
        DatasetID:        forum.DatasetID,
        DocumentID:       ragID,
        Content:          noCommRes.Content,
        Metadata:         disc.Metadata(),
        KeywordsOnlyMode: true,  // 仅关键词模式
    })
}
```

| 索引 | 内容 | 模式 | 用途 |
|------|------|------|------|
| 第一次 | 标题+正文+评论 | 完整索引 | 语义检索 |
| 第二次 | 标题+正文 | 关键词模式 | 精准匹配 |

## 26.2 标签自动提取

RAG 索引完成后，自动提取的关键词会回写到帖子标签：

```go
// 摘自 sub/rag.go:62-82
func (r *ragDoc) updateDiscussion(ctx context.Context, data topic.MsgRagDocUpdateEvent) error {
    if data.Status != topic.RagDocStatusSucceeded {
        return nil
    }

    if data.Keywords == nil {
        return nil
    }

    err := r.repoDisc.UpdateTagsByRagID(ctx, data.ID, data.Keywords)
    if err != nil {
        logger.WithErr(err).Warn("update discussion tags failed")
        return err
    }
    return nil
}
```

## 26.3 删除处理

```go
// 摘自 sub/disc_rag.go:119-129
func (d *DiscRag) handleDelete(ctx context.Context, forumID uint, ragID string) error {
    forum, err := d.forum.GetByID(ctx, forumID)
    if err != nil {
        return nil
    }
    if err := d.rag.DeleteRecords(ctx, forum.DatasetID, []string{ragID}); err != nil {
        return err
    }
    return nil
}
```

## 小结

- **双次索引**：完整索引（语义检索）+ 关键词索引（精准匹配）
- **标签回写**：RAG 提取的关键词自动成为帖子标签
- **自动清理**：帖子删除时同步清理 RAG 索引
