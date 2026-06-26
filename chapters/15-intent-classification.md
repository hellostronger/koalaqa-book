# 第 15 章 · 三档意图分类

> KoalaQA 的流式客服回答采用独特的"三档分类"设计：LLM 首先判断"能回答/不能回答/转人工"，然后再输出具体内容。这个设计大幅提升了用户体验。

## 15.1 三档设计

```
LLM 输出第一行：
├── 1 → 能够回答，继续输出回答内容
├── 2 → 无法回答，返回默认答案
└── 3 → 用户要求转人工客服
```

## 15.2 Prompt 中的分类规则

```
<!-- 摘自 pkg/llm/prompt.go:151-186 -->
## 输出格式
严格按照以下格式输出，不得有任何偏差：

**第一行必须只包含以下之一：**
- 1（表示能够回答）
- 2（表示无法回答）
- 3（表示用户要求转人工客服）

**第二行开始：**
- 如果第一行是 1，则输出回答内容（Markdown格式）
- 如果第一行是 2，则{{if .Debug}}输出无法回答的原因{{else}}不输出任何内容{{end}}
- 如果第一行是 3，则不输出任何内容

**禁止：**
- 直接输出答案而不带数字标识
- 在数字标识前后添加任何其他内容
- 使用其他格式（如JSON、true/false等）

正确示例1：
2
{{if .Debug}}无法回答的原因{{end}}

正确示例2：
1
该问题的答案

正确示例3：
3
```

## 15.3 流式解析实现

这是 KoalaQA 的一个精妙设计——在流式输出中解析首字符：

```go
// 摘自 svc/discussion.go:2316-2413
wrapSteam.Recv(func() (llm.AskSessionStreamItem, error) {
    if ret {
        return llm.AskSessionStreamItem{}, io.EOF
    }

    text, c, ok := stream.Text(cancelCtx)
    if !ok {
        canceled = c
        if !parsed {
            ret = true
            if canceled {
                text = cancelText
                aiResBuilder.WriteString(text)
                return llm.AskSessionStreamItem{
                    Type:    "text",
                    Content: text,
                }, nil
            }
            aiResBuilder.WriteString(defaultAnswer)
            return llm.AskSessionStreamItem{
                Type:    "text",
                Content: defaultAnswer,
            }, nil
        } else if canceled {
            ret = true
            return llm.AskSessionStreamItem{
                Type:    "canceled",
                Content: "true",
            }, nil
        }
        return llm.AskSessionStreamItem{}, io.EOF
    }
    
    if !parsed {
        // 只需要读取1个字符（数字 1/2/3）
        maxLength := 1
        text = strings.TrimLeft(text, " \t\n\r")
        if text == "" {
            return llm.AskSessionStreamItem{
                Type:    "text",
                Content: "",
            }, nil
        }

        length := min(len(text), maxLength-answerText.Len())
        if answerText.Len() < maxLength {
            answerText.WriteString(text[:length])
            if answerText.Len() < maxLength {
                return llm.AskSessionStreamItem{
                    Type:    "text",
                    Content: "",
                }, nil  // ← 还没收集到 1 个字符，继续等待
            }
        }

        trimmed := strings.TrimSpace(answerText.String())
        switch trimmed {
        case "1":
            // 能够回答，去掉 "1" 后继续输出
            text = text[min(length, len(text)):]
        case "2":
            // 无法回答
            text = defaultAnswer
            if !d.in.Cfg.RAG.DEBUG {
                ret = true
            }
        case "3":
            // 用户要求转人工
            text = llm.HumanAssistanceResponse
            aiResBuilder.WriteString(text)
            ret = true
            needHuman = true

            return llm.AskSessionStreamItem{
                Type:    "need_human",
                Content: text,
            }, nil
        default:
            // 没有识别标识，把已读取的内容作为答案的一部分
            text = answerText.String() + text[min(length, len(text)):]
        }

        parsed = true
    }

    aiResBuilder.WriteString(text)

    return llm.AskSessionStreamItem{
        Type:    "text",
        Content: text,
    }, nil
})
```

## 15.4 关键设计点

### 15.4.1 首字符缓冲

```go
maxLength := 1
text = strings.TrimLeft(text, " \t\n\r")
```

流式输出是逐 token 到达的。系统会缓冲直到收集到 1 个有效字符。

### 15.4.2 分类决策

| 首字符 | 行为 | 用户看到 |
|--------|------|---------|
| `1` | 去掉首字符，继续流式输出回答 | 逐步看到回答内容 |
| `2` | 返回默认答案"无法回答问题" | "无法回答问题" |
| `3` | 返回转人工提示 | "您好！如果您需要人工协助..." |

### 15.4.3 need_human 事件

转人工时发送特殊事件类型：

```go
return llm.AskSessionStreamItem{
    Type:    "need_human",
    Content: text,
}, nil
```

前端可以识别这个事件类型，显示特殊的 UI（如"转人工"按钮）。

### 15.4.4 Debug 模式

```go
case "2":
    text = defaultAnswer
    if !d.in.Cfg.RAG.DEBUG {
        ret = true  // ← 非 Debug 模式直接结束
    } else {
        d.logger.WithContext(ctx).With("answer_text", answerText.String()).Info("ask answer text")
    }
```

Debug 模式下，即使无法回答也会输出 LLM 给出的原因。

## 15.5 转人工标准回复

```go
// 摘自 pkg/llm/need_human.go:21
const HumanAssistanceResponse = "您好！如果您需要人工协助，请前往社区，发帖详细描述您的问题，我们的客服人员会尽快与您联系并提供帮助。感谢您的理解与配合！"
```

## 15.6 非流式的 JSON 分类

非流式模式（论坛回帖）使用 JSON 格式：

```
<!-- 摘自 pkg/llm/prompt.go:73-84 -->
## 输出格式
严格返回单行合法 JSON，禁止输出任何其他内容。

字段定义：
- matched (bool): 知识库是否能回答该问题
- answer (string): 回答内容
- sources (array): 引用的文档标题列表
- reason (string): 论据说明

示例：
{"matched":true,"answer":"答案内容","sources":[{"title":"文档标题", "id":"文档ID"}],"reason":"依据说明"}
```

JSON 响应的解析：

```go
// 摘自 pkg/llm/response.go:26-47
func ParseChatResponse(raw string) (*ChatResponse, error) {
    raw = strings.TrimSpace(raw)

    // 尝试直接解析
    var resp ChatResponse
    if err := json.Unmarshal([]byte(raw), &resp); err == nil {
        resp.Sources = deduplicateSources(resp.Sources)
        return &resp, nil
    }

    // 尝试提取 JSON（处理代码块或前后缀）
    extracted := extractJSON(raw)
    if extracted != "" {
        if err := json.Unmarshal([]byte(extracted), &resp); err == nil {
            resp.Sources = deduplicateSources(resp.Sources)
            return &resp, nil
        }
    }

    return nil, errors.New("JSON解析失败: " + truncate(raw, 200))
}
```

## 15.7 准确率价值

| 设计 | 效果 |
|------|------|
| 三档分类 | 快速识别无法回答的问题，避免胡编乱造 |
| 转人工识别 | 及时转接，提升用户满意度 |
| 流式解析 | 首字符决策，无需等待完整回答 |
| Debug 模式 | 开发者可以看到"为什么无法回答" |

## 小结

- **三档分类**：1=能回答、2=不能回答、3=转人工
- **流式首字符解析**：缓冲 1 个字符后决策
- **need_human 事件**：前端可识别并显示特殊 UI
- **JSON 模式**：非流式场景使用结构化输出
- **Debug 模式**：输出无法回答的原因
