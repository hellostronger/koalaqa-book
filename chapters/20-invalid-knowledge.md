# 第 20 章 · 无效知识自动发现

> KoalaQA 通过定时任务自动发现知识库中的"无效知识"——那些被频繁检索但用户满意度低的文档。

## 20.1 核心算法

```go
// 摘自 pkg/cron/invalid_knowledge.go:35-47
func (i *invalidKnowledge) coefficient(t, now time.Time) float64 {
    if t.AddDate(0, 0, 30).After(now) {
        return 0    // 30天内：不扣分
    }
    if t.AddDate(0, 0, 90).After(now) {
        return 1    // 30-90天：系数1
    }
    if t.AddDate(0, 0, 180).After(now) {
        return 1.5  // 90-180天：系数1.5
    }
    return 2        // 180天以上：系数2
}
```

**无效分数公式**：

```
Score = (DislikeCount + 1) / (HitCount + 1) * TimeCoefficient
```

- **DislikeCount**：用户点踩次数
- **HitCount**：被检索命中次数
- **TimeCoefficient**：时间衰减系数（越久未更新，系数越高）

## 20.2 定时任务

```go
// 摘自 pkg/cron/invalid_knowledge.go:31-33
func (i *invalidKnowledge) Period() string {
    return "0 0 10 1 *"  // 每月1号上午10点执行
}
```

## 20.3 执行流程

```
[每月1号 10:00]
    |
    v
[查询过去一个月的统计数据]
    |
    +---> HitCount > 0 的文档
    |
    v
[计算无效分数]
    |
    +---> Score = (Dislike+1)/(Hit+1) * 时间系数
    |
    v
[排序 + 取 Top 5]
    |
    v
[额外检查：30天未更新的文档]
    |
    +---> 零命中文档也需要关注
    |
    v
[写入 Rank 排行榜]
    |
    v
[Webhook 推送通知]
```

## 20.4 数据清理

```go
// 摘自 pkg/cron/invalid_knowledge.go:63-73
// 清理 4 个月前的数据
err := i.rank.Delete(ctx, 
    repo.QueryWithEqual("created_at", util.DayTrunc(now.AddDate(0, -4, 0)), repo.EqualOPLT),
    repo.QueryWithEqual("type", model.RankTypeInvalidKnowledge))

err = i.stat.Delete(ctx, 
    repo.QueryWithEqual("created_at", util.DayTrunc(now.AddDate(0, -4, 0)), repo.EqualOPLT),
    repo.QueryWithEqual("type", model.StatTypeKnowledgeHit))
```

## 20.5 零命中文档检测

除了低满意度文档，还检测长期未被检索的文档：

```go
// 摘自 pkg/cron/invalid_knowledge.go:138-157
docQuery := []repo.QueryOptFunc{
    repo.QueryWithSelectColumn("id, updated_at, title, doc_type"),
    repo.QueryWithEqual("updated_at", util.DayTrunc(now.AddDate(0, 0, -30)), repo.EqualOPLT),
    repo.QueryWithEqual("file_type", model.FileTypeFolder, repo.EqualOPNE),
    repo.QueryWithOrderBy("updated_at ASC, id ASC"),
    repo.QueryWithPagination(&model.Pagination{
        Page: 1,
        Size: 5,
    }),
}
// 排除已有命中记录的文档
if len(knowledgeDocIDs) > 0 {
    docQuery = append(docQuery, 
        repo.QueryWithEqual("id", knowledgeDocIDs, repo.EqualOPNotEqAny))
}
```

## 20.6 Webhook 通知

```go
// 摘自 pkg/cron/invalid_knowledge.go:229-239
msg, err := i.generator.AIInsight(ctx, message.TypeAIInsightInvalidKnowledge)
if err != nil {
    logger.WithErr(err).Error("generate msg failed")
    return
}

err = i.svcWebhook.Send(ctx, msg)
```

管理员会通过 Webhook 收到通知，及时补充或修改低质量知识。

## 20.7 并发防护

```go
// 摘自 pkg/cron/invalid_knowledge.go:49-53
func (i *invalidKnowledge) Run() {
    if !atomic.CompareAndSwapInt64(&i.running, 0, 1) {
        return  // 已在运行，跳过
    }
    defer atomic.CompareAndSwapInt64(&i.running, 1, 0)
    // ...
}
```

## 小结

- **无效分数** = (Dislike+1)/(Hit+1) * 时间系数
- **时间系数**：30天内=0，30-90天=1，90-180天=1.5，180天+=2
- **月度执行**：每月1号自动运行
- **Top 5 推送**：最差的知识文档通过 Webhook 通知管理员
- **零命中检测**：30天未更新且未被命中的文档也需要关注
