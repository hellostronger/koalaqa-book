# 第 27 章 · 热点问题归纳

> KoalaQA 自动将相似的用户提问归纳为一个代表性问题，帮助运营团队发现核心痛点。

## 27.1 热点归纳 Prompt

```go
// 摘自 pkg/llm/hot_question.go:3-27
const SystemHotQuestionPrompt = ` + "`" + `
你是社区运营团队的热点问题编辑，需要把同一主题下的多条提问归纳为一个最能代表核心痛点的"重点问题"。

## 任务
1. 先归纳这些提问的共同目标、触发操作、受影响的环境或版本，以及出现的异常现象。
2. 如果描述存在差异，优先保留多数问题都提及的要素。
3. 删除重复语句和客套话，只保留定位问题所必需的信息。
4. 输出语言需与多数问题使用的语言一致。

## 输出
- 严格返回单行 JSON：{"success":bool,"question":string}
- "question" 为 30 字以内的问句，覆盖主题、场景、动作和异常
` + "`" + `
```

## 27.2 热门问题收集

用户每次提问都会发布热门问题消息：

```go
// 摘自 svc/discussion.go:2192-2197
err = d.in.Pub.Publish(ctx, topic.TopicHotQuestion, topic.MsgHotQuestion{
    Content: req.Question,
})
```

## 27.3 定时归纳

`pkg/cron/hot_question.go`（365 行）定时将收集到的问题归纳：

```
[收集的问题]
    |
    v
[按主题聚类]
    |
    v
[LLM 归纳] -> {"success":true,"question":"KoalaQA 安装时内存不足怎么办？"}
    |
    v
[写入热门问题列表]
```

## 小结

- **自动收集**：每次用户提问自动记录
- **LLM 归纳**：多问题 -> 一个代表性问题
- **30 字限制**：简洁有力的问题描述
- **运营价值**：发现核心痛点，指导知识库补充
