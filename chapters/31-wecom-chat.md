# 第 31 章 · 企业微信客服接入

> KoalaQA 支持企业微信作为客服渠道，用户在企微中直接对话 AI 客服。

## 31.1 消息加解密

```go
// 摘自 pkg/crypt/wecom.go（375行）
// 企业微信消息使用 AES 加密
// 包含签名验证、消息解密、消息加密
```

## 31.2 智能客服模式

```go
// 摘自 pkg/chat/wecom_service.go（498行）
// 企业微信客服模式
// 支持：文本消息、图片消息、事件消息
// 流式输出：通过 SSE 推送到前端
```

## 31.3 Bot 回调

```go
// 摘自 svc/chat.go:42-195
func (c *Chat) botCallback(ctx context.Context, req chat.BotReq) (*llm.Stream[string], error) {
    // 1. 创建/获取会话
    // 2. 调用 Discussion.Ask
    // 3. 解析流式输出
    // 4. 无法回答时搜索论坛帖子
    // 5. 返回格式化的回答
}
```

## 31.4 配置管理

```go
// 摘自 svc/chat.go:256-283
func (c *Chat) checkConfig(typ chat.Type, cfg model.SystemChatConfig) error {
    switch typ {
    case chat.TypeWecom, chat.TypeWecomService:
        if cfg.CorpID == "" { return errors.New("empty corp_id") }
        if cfg.Token == "" { return errors.New("empty token") }
        if cfg.AESKey == "" { return errors.New("empty aes_key") }
    }
    return nil
}
```

## 小结

- **消息加解密**：AES 加密 + 签名验证
- **智能客服**：AI 回答 + 论坛搜索降级
- **配置校验**：CorpID/Token/AESKey 必填
