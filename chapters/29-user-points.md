# 第 29 章 · 用户积分与等级

> KoalaQA 通过积分和等级系统激励用户贡献内容。

## 29.1 积分来源

| 行为 | 积分 | 说明 |
|------|------|------|
| 发帖 | +N | 创建帖子 |
| 回答被采纳 | +N | 最佳答案 |
| 获得点赞 | +N | 内容质量 |
| 每日登录 | +N | 活跃度 |

## 29.2 Rank 等级体系

`pkg/cron/rank_contribute.go` 定时计算用户贡献排名。

`model.Rank` 支持多种类型：
- `RankTypeInvalidKnowledge`：无效知识排行
- `RankTypeAIInsight`：AI 洞察排行
- `RankTypeContribute`：贡献排行

## 29.3 积分记录

```go
// 摘自 model/user_point_record.go（推断）
type UserPointRecord struct {
    Base
    UserID uint
    Points int
    Type   string
    Desc   string
}
```

## 小结

- **积分激励**：发帖、回答、点赞获得积分
- **贡献排行**：月度/周排名
- **等级体系**：积分累计升级
