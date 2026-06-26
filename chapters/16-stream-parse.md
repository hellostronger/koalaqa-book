# 第 16 章 · 流式解析与转人工识别

> 流式输出是客服体验的关键。KoalaQA 的 `Stream[T]` 泛型流实现了优雅的流式数据传输与解析。

## 16.1 Stream 泛型实现

```go
// 摘自 pkg/llm/stream.go:1-89
type AskSessionStreamItem struct {
    Type    string   // "text" / "thinking" / "searching" / "need_human" / "canceled"
    Content string
}

type Stream[T any] struct {
    c    chan T       // 数据通道（缓冲 8）
    stop chan struct{} // 停止信号
}

func (l *Stream[T]) Close() {
    close(l.stop)
}

func (l *Stream[T]) Recv(f func() (T, error)) {
    defer close(l.c)
    for {
        content, err := f()
        if err != nil {
            return
        }
        select {
        case <-l.stop:
            return
        case l.c <- content:
        }
    }
}

func (l *Stream[T]) Text(ctx context.Context) (T, bool, bool) {
    select {
    case <-ctx.Done():
        return *new(T), true, false   // 上下文取消
    case content, ok := <-l.c:
        if !ok {
            return *new(T), false, false  // 通道关闭
        }
        return content, false, true  // 正常数据
    }
}

func NewStream[T any]() *Stream[T] {
    return &Stream[T]{
        c:    make(chan T, 8),
        stop: make(chan struct{}),
    }
}
```

## 16.2 流式事件类型

| Type | 含义 | 前端行为 |
|------|------|---------|
| `thinking` | 正在分析分组 | 显示"思考中"动画 |
| `searching` | 正在检索知识库 | 显示"搜索中"动画 |
| `text` | 文本回答内容 | 逐字渲染 Markdown |
| `need_human` | 需要转人工 | 显示转人工提示 |
| `canceled` | 用户取消 | 停止渲染 |

## 16.3 包装流

Ask 函数使用两层 Stream：

```
内层 Stream[string]     → LLM 原始输出
外层 Stream[StreamItem] → 经过分类解析后的事件
```

```go
// 摘自 svc/discussion.go:2244
wrapSteam := llm.NewStream[llm.AskSessionStreamItem]()

// 内层：LLM 流式输出
stream, err := d.in.LLM.StreamAnswer(cancelCtx, ...)

// 外层：解析 + 包装
go func() {
    wrapSteam.Recv(func() (llm.AskSessionStreamItem, error) {
        text, c, ok := stream.Text(cancelCtx)
        // 解析首字符 1/2/3
        // 转换为 StreamItem
    })
}()
```

## 16.4 停止控制

```go
// 摘自 svc/discussion.go:2236-2241
cancelCtx, cancel := context.WithCancel(ctx)

_, loaded := d.streamStop.LoadOrStore(req.SessionID, cancel)
if loaded {
    return nil, errStreaming  // ← 已有流在运行
}
```

通过 `sync.Map` 管理每个 Session 的流，防止同一会话并发请求。

## 16.5 客服场景的转人工

当 Bot 无法回答时，会引导用户到社区论坛：

```go
// 摘自 svc/chat.go:86-191
for {
    item, _, ok := stream.Text(ctx)
    if !ok {
        if stringBuilder.String() != "无法回答问题" {
            // 有回答内容，输出
            wrapStream.RecvOne(stringBuilder.String(), false)
            ret = true
        }
        break
    }

    switch item.Type {
    case "need_human":
        retText = "发帖"  // ← 转人工时，引导用户发帖
        fallthrough
    case "text":
        // 输出文本
    }
}

if ret {
    wrapStream.RecvOne(fmt.Sprintf("\n\n---\n\n[%s](%s)", retText, publicAddr.FullURL("/")), true)
    return
}
```

## 16.6 Bot 回调流处理

企业微信/钉钉客服场景下的流处理更加复杂：

```
[用户消息] → [Bot Callback] → [Discussion.Ask] → [Stream]
                                                      ↓
                                              能回答 → 直接输出
                                              不能回答 → 搜索论坛相似帖子
                                              转人工 → 引导发帖
```

```go
// 摘自 svc/chat.go:145-191
summaryStream, err := c.svcDisc.SummaryByContent(ctx, 0, SummaryByContentReq{
    SessionID:   sessionID,
    ForumID:     forums[0].ID,
    Source:      model.AskSessionSourceBot,
    ReferFormat: referFormat,
})

for {
    item, _, ok := summaryStream.Text(ctx)
    if !ok { break }

    switch item.Type {
    case "disc_count":
        if item.Content == "0" {
            wrapStream.RecvOne("抱歉，暂时没有找到相关帖子。", false)
            break
        }
        wrapStream.RecvOne("共找到"+item.Content+"个结果\n", false)
    case "disc":
        // 输出相似帖子链接
    case "text":
        wrapStream.RecvOne(item.Content, false)
    }
}

wrapStream.RecvOne(fmt.Sprintf("\n\n---\n\n[前往社区发帖提问](%s)", publicAddr.FullURL("/")), true)
```

## 小结

- **Stream[T] 泛型流**：基于 channel 的流式传输
- **双层 Stream**：内层 LLM 原始流 → 外层分类事件流
- **5 种事件类型**：thinking/searching/text/need_human/canceled
- **停止控制**：sync.Map + context.Cancel 组合
- **降级策略**：无法回答时搜索论坛相似帖子
