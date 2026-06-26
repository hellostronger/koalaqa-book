# 第 24 章 · 帖子搜索总结

> 当 AI 客服无法直接回答时，KoalaQA 会搜索论坛相似帖子，并用 LLM 总结为一份可读的答案。

## 24.1 总结 Prompt

```
<!-- 摘自 pkg/llm/discussion_summary.go:30-93 -->
你是一个专业的售后问答论坛助手，擅长针对问题，根据多个帖子内容做精准、可执行的总结。

## 优先参考
- 状态为「已解决」的帖子
- 时间较新的帖子
- 标签与当前用户问题高度匹配的帖子

## 降低权重
- 时间较久远的帖子
- 标签不完全匹配的帖子
- 状态为「待解决」或「已关闭」的讨论

## 输出结构
- 「问题概述」：一句话点出核心
- 「主要原因」与「推荐方案」：聚合所有帖子的可信信息
- 「注意事项/局限」或「下一步建议」
```

## 24.2 引用标注

支持内联引用格式：

```
如果回答的内容引用了帖子，请使用内联引用格式标注来源：
- 引用使用格式 [[文档序号](URL)]
- 句号前放置引用标记
- 引用多个帖子时使用组合引用
```

## 24.3 SummaryByContent

```go
// 摘自 svc/discussion.go:2630
func (d *Discussion) SummaryByContent(ctx context.Context, uid uint, req SummaryByContentReq) (*llm.Stream[llm.AskSessionStreamItem], error) {
    // 1. 搜索相似帖子
    // 2. 构建总结 Prompt
    // 3. LLM 流式生成总结
    // 4. 返回 disc_count / disc / text 事件
}
```

## 24.4 帖子信息模板

```go
// 摘自 pkg/llm/discussion_summary.go:97-115
const discussionSummaryUserTplStr = ` + "`" + `
{{- range $i, $disc := .Discussions}}
------
### 帖子类型：{{getDiscType $disc.Type}}
### 帖子标题：{{$disc.Title}}
### 帖子总结：{{$disc.Summary}}
### 帖子URL: {{$urlPrefix}}/{{$disc.UUID}}
### 发帖人：{{$disc.UserName}}
### 发帖时间：{{formatTime $disc.CreatedAt}}
### 帖子标签：{{join $disc.Tags ", "}}
### 帖子状态：{{getDiscState $disc.Resolved}}
{{- end}}
` + "`" + `
```

## 小结

- **加权总结**：优先已解决+新帖+标签匹配
- **引用标注**：内联引用帖子来源
- **结构化输出**：问题概述 -> 原因方案 -> 注意事项
- **流式输出**：disc_count + disc + text 事件
