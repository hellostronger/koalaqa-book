# 第 33 章 · Web 插件客服

> KoalaQA 提供可嵌入的 Web 客服组件。

## 33.1 前端组件

```
ui/front/src/app/customer-service/
└── ui/CustomerServiceContent.tsx  // 2949行
```

## 33.2 SSE 流式输出

前端通过 Server-Sent Events 接收流式回答：

```typescript
const eventSource = new EventSource('/api/chat/stream');
eventSource.onmessage = (event) => {
    const data = JSON.parse(event.data);
    switch (data.type) {
        case 'thinking': showThinking(); break;
        case 'searching': showSearching(); break;
        case 'text': appendText(data.content); break;
        case 'need_human': showHumanButton(); break;
    }
};
```

## 33.3 客服开关

```go
// 摘自 svc/chat.go:2179-2181
webPlugin, err := d.in.WebPlugin.Get(ctx)
if !webPlugin.Enabled && !webPlugin.Plugin {
    return nil, errors.New("disabled")
}
```

## 33.4 引用来源展示

```go
if botInfo.AnswerRef && len(resp.Sources) > 0 {
    resp.Answer += "\n\n---\n\n" + "引用来源: "
    for i, source := range resp.Sources {
        resp.Answer += fmt.Sprintf(`<span data-tooltip="...">[%d]</span> `, i+1)
    }
}
```

## 小结

- **SSE 流式**：实时推送 AI 回答
- **状态动画**：thinking/searching/text 状态
- **引用来源**：悬停查看引用文档
- **可嵌入**：作为插件嵌入任意网站
