# 第 30 章 · 通知与 Webhook

> KoalaQA 支持多渠道通知：站内消息、邮件、微信、Webhook。

## 30.1 通知类型

| 类型 | 触发场景 |
|------|---------|
| 新回复 | 帖子被回复 |
| 被采纳 | 回答被采纳 |
| 系统通知 | AI 洞察、无效知识 |
| Webhook | 外部系统集成 |

## 30.2 Webhook 消息生成

```go
// 摘自 pkg/webhook/message/（推断）
type Generator struct{}

func (g *Generator) AIInsight(ctx context.Context, msgType Type) (*Message, error) {
    // 根据类型生成不同的消息模板
}
```

## 30.3 微信通知

`pkg/notify_sub/wechat.go` 支持企业微信消息推送。

## 30.4 消息订阅

```go
// 摘自 model/message_notify_sub.go（推断）
type MessageNotifySub struct {
    UserID uint
    Types  []NotifyType
    Channel NotifyChannel  // Web/Email/WeChat
}
```

用户可以选择接收哪些类型的通知，以及通过什么渠道。

## 小结

- **多渠道**：站内/邮件/微信/Webhook
- **可配置**：用户自定义通知偏好
- **自动化**：AI 洞察自动推送给管理员
