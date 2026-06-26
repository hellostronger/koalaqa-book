# 第 28 章 · AI 洞察系统

> KoalaQA 的 AI 洞察系统自动发现知识缺口，引导管理员补充知识库。

## 28.1 洞察类型

| 类型 | 来源 | 说明 |
|------|------|------|
| 无效知识 | invalidKnowledge 定时任务 | 低满意度文档 |
| 知识缺口 | AI 分析用户提问 | 知识库无法回答的高频问题 |
| 答案优化 | 用户反馈 | 需要改进的已有答案 |

## 28.2 AI 洞察到 QA 的转化

管理员可以将 AI 洞察转化为 QA 文档：

```go
// 摘自 svc/kb_docment.go:337-359
func (d *KBDocument) CreateQA(ctx context.Context, kbID uint, req DocCreateQAReq) (uint, error) {
    doc := model.KBDocument{
        KBID:     kbID,
        DocType:  model.DocTypeQuestion,
        Title:    req.Title,
        Desc:     req.Desc,
        Markdown: []byte(req.Markdown),
        Status:   model.DocStatusExportSuccess,
    }
    err := d.repoDoc.Create(ctx, &doc)
    
    // 关联 AI 洞察记录
    if req.AIInsightID > 0 {
        err = d.repoRank.Update(ctx, map[string]any{
            "associate_id": doc.ID,
        }, repo.QueryWithEqual("id", req.AIInsightID), 
           repo.QueryWithEqual("type", model.RankTypeAIInsight))
    }
    
    // 触发 RAG 索引
    d.pub.Publish(ctx, topic.TopicKBDocumentRag, topic.MsgKBDocument{...})
    return doc.ID, nil
}
```

## 28.3 RAG 清理定时任务

`pkg/cron/remove_ai_insight_rag.go` 定期清理过期的 AI 洞察 RAG 记录。

## 小结

- **自动发现**：无效知识、知识缺口、答案优化
- **一键转化**：AI 洞察 -> QA 文档
- **闭环优化**：发现 -> 补充 -> 验证 -> 提升
