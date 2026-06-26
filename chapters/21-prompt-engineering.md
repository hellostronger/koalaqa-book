# 第 21 章 · Prompt 工程全景

> KoalaQA 内置了 14+ 套 Prompt 模板，覆盖客服问答、论坛回帖、内容总结、文字润色等场景。本章全景解析 Prompt 工程体系。

## 21.1 Prompt 模板清单

| 模板 | 文件 | 用途 |
|------|------|------|
| SystemChatPrompt | prompt.go | 非流式客服问答（JSON 输出） |
| SystemStreamChatPrompt | prompt.go | 流式客服问答（1/2/3 输出） |
| SystemChatWithThinkPrompt | prompt.go | 带思考链的问答 |
| SystemGroupRoutePrompt | prompt.go | 智能分组路由 |
| SystemQuestionSummaryPrompt | prompt.go | 问题提炼 |
| SystemAnswerSummaryPrompt | prompt.go | 答案总结 |
| SystemBlogSummaryPrompt | prompt.go | 博客摘要 |
| QASimilarityPrompt | qa_similary.go | QA 相似性检测 |
| SimilarityPrompt | similary.go | 通用相似性分析 |
| NeedHumanPrompt | need_human.go | 转人工意图识别 |
| PolishTextPrompt | polish.go | 文字润色 |
| SystemCompletePrompt | complete.go | FIM 续写 |
| SystemHotQuestionPrompt | hot_question.go | 热点归纳 |
| DiscussionSummarySystemPrompt | discussion_summary.go | 帖子搜索总结 |

## 21.2 Prompt 设计原则

### 21.2.1 角色定义

每个 Prompt 都以角色定义开头：

```
你是知识库问答助手。基于下方知识库回答用户问题。
你是一个专业的相似性分析专家。
你是社区运营团队的热点问题编辑。
你是一名产品经理，擅长从论坛帖子中提取明确的产品需求。
```

### 21.2.2 规则分层

使用 Markdown 标题组织规则层级：

```
## 规则
### 回复目标
### 避免重复
### 知识优先级
### 回答要求
### QA 文档输出
### 礼貌性回复处理
```

### 21.2.3 输出格式约束

每个 Prompt 都严格约束输出格式：

- JSON 格式：客服问答、分组路由、热点归纳
- 数字标识：流式客服（1/2/3）
- 纯文本：润色、问题提炼
- Markdown：帖子总结

### 21.2.4 负面示例

Prompt 中包含大量"禁止"规则：

```
- 禁止推测、延伸或补充知识库未明确表述的内容
- 禁止凭空编造图片或与知识库无关的可视化内容
- 禁止对 URL 做任何修改
- 禁止在输出中使用任何图标、表情、emoji
```

## 21.3 模板变量

Go template 语法注入动态内容：

```html
{{if .GeneralKnowledge}}知识库不足时可用常识补充。{{end}}
{{if .BlockKeywords}}不能出现以下关键词："{{.BlockKeywords}}"{{end}}
{{- range $i, $doc := .KnowledgeDocuments}}
<doc title="{{$doc.Title}}" qa="{{if $doc.QA}}true{{else}}false{{end}}">
{{$doc.Content}}
</doc>
{{- end}}
```

## 21.4 Prompt 热更新

支持运行时更新 System Prompt：

```go
// 摘自 svc/llm.go:692-695
func (l *LLM) UpdateSystemChatPrompt(ctx context.Context, req UpdatePromptReq) error {
    llm.SystemChatPrompt = req.Prompt
    return nil
}
```

管理员可以在后台修改 Prompt，立即生效，无需重启。

## 小结

- **14+ 套模板**：覆盖所有 AI 场景
- **分层规则**：Markdown 标题组织结构
- **严格格式**：JSON/数字/纯文本明确约束
- **负面示例**：大量"禁止"规则防止幻觉
- **热更新**：运行时修改 Prompt
