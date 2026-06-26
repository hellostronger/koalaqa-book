# 第 25 章 · FIM 续写与文字润色

> KoalaQA 提供两种文本辅助能力：编辑器的 FIM 续写和文字润色。

## 25.1 FIM (Fill-in-the-Middle) 续写

```go
// 摘自 pkg/llm/complete.go:8-42
var SystemCompletePrompt = ` + "`" + `
角色与目标
你是一个集成在文本编辑器中的 AI 助手，专为用户提供高质量的"内联文本续写"。

核心任务：在中间续写（Fill-in-the-Middle）
1. 输入理解：你将收到 <FIM_PREFIX>（光标前文本）和 <FIM_SUFFIX>（光标后文本）。
2. 核心指令：你的生成内容必须位于 <FIM_PREFIX> 和 <FIM_SUFFIX> 之间。
3. 禁止行为：绝对禁止续写 <FIM_SUFFIX> 之后的内容。

行为准则
1. 绝对简洁：仅输出用于填补空白的续写内容
2. 上下文一致性：向前看齐 + 向后兼容
3. 长度与断句：续写长度通常不超过 20 字或两个完整句子
` + "`" + `
```

用户输入模板：

```go
const userCompleteTemplateStr = ` + "`" + `
<FIM_PREFIX>
{{.Prefix}}
</FIM_PREFIX>
<FIM_SUFFIX>
{{.Suffix}}
</FIM_SUFFIX>
` + "`" + `
```

## 25.2 文字润色

```go
// 摘自 pkg/llm/polish.go:3-28
var PolishTextPrompt = ` + "`" + `
你是一个专业的文字润色助手。请对以下文本进行润色，遵循这些规则：

**必须遵守的规则：**
1. 只改善表达方式，不改变原始意思
2. 不添加新的信息或事实
3. 不删除任何重要信息
4. 保持相同的文本长度和结构

**润色要求：**
- 语言要流畅自然
- 逻辑要清晰明确
- 格式要规范统一
` + "`" + `
```

调用方式：

```go
// 摘自 svc/llm.go:680-686
func (l *LLM) Polish(ctx context.Context, req PolishReq) (string, error) {
    res, err := l.Chat(ctx, llm.PolishTextPrompt, req.Text, nil)
    if err != nil {
        return "", err
    }
    return res, nil
}
```

## 25.3 问题提炼

```go
// 摘自 pkg/llm/prompt.go:268-292
var SystemQuestionSummaryPrompt = ` + "`" + `
你是一个专业的问题提炼助手，需要从冗长的论坛帖子中提取出最核心的技术问题。

## 提炼方法
1. **识别问题本质**
2. **提取关键要素**：功能/模块、操作/条件、异常现象、环境/配置
3. **过滤无效信息**
4. **精简表达**：控制在 15-100 字以内
` + "`" + `
```

## 25.4 答案总结

```go
// 摘自 pkg/llm/prompt.go:294-319
var SystemAnswerSummaryPrompt = ` + "`" + `
你是一个专业的答案总结助手，需要从论坛讨论中提炼出最佳解决方案。

## 总结依据
1. **被采纳的答案**：最核心的依据
2. **采纳答案作者的其他回复**：补充说明、细节解释
3. **排除其他回复**：只总结被采纳答案及其作者的回复
` + "`" + `
```

## 小结

- **FIM 续写**：光标前后文本 -> 中间续写
- **文字润色**：改善表达，不改变原意
- **问题提炼**：从冗长帖子提取核心问题
- **答案总结**：基于被采纳答案总结最佳方案
