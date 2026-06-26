# 第 32 章 · 钉钉客服接入

> KoalaQA 支持钉钉机器人作为客服渠道。

## 32.1 Stream 模式

```go
// 摘自 pkg/chat/dingtalk.go（271行）
// 钉钉使用 Stream 模式接收消息
// 无需公网回调地址
```

## 32.2 卡片消息

钉钉支持交互式卡片消息：

```
┌─────────────────────────┐
│  AI 客服回答              │
│                         │
│  根据知识库，...          │
│                         │
│  [👍 有帮助] [👎 没帮助]   │
│  [📋 查看详情]            │
└─────────────────────────┘
```

## 32.3 配置项

```go
case chat.TypeDingtalk:
    if cfg.TemplateID == "" {
        return errors.New("empty template_id")
    }
```

## 小结

- **Stream 模式**：无需公网回调
- **卡片消息**：交互式反馈
- **TemplateID**：消息模板 ID 必填
