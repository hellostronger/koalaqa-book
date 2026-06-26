# 附录 C · 术语表

> 本术语表收录 KoalaQA 源码中出现的核心技术术语。

## C

**AC 自动机（Aho-Corasick Automaton）**
一种多模式字符串匹配算法，复杂度 O(M)，与关键词数量无关。KoalaQA 用其实现流式关键词过滤。

**Anydoc**
KoalaQA 的多平台文档适配层，支持飞书/钉钉/语雀/URL/Sitemap 等 7 种平台。

## D

**Dataset**
RAG 引擎中的数据集合，一个 KoalaQA 实例对应一个 Dataset。

**DocStatus**
KBDocument 的处理状态，共 9 种：PendingExport -> ExportSuccess -> PendingApply -> Appling -> ApplySuccess 等。

**DocType**
文档类型：Question（QA 问答对）、Document（普通文档）、Space（知识空间）、Web（网页）。

## F

**FIM（Fill-in-the-Middle）**
代码/文本续写技术，根据光标前后的文本生成中间内容。

**FX（Uber FX）**
Go 语言的依赖注入框架，KoalaQA 使用它实现模块化。

## G

**GeneralKnowledge**
Bot 配置项，控制是否允许 LLM 在知识库不足时使用常识补充回答。

**GroupItem**
分组项，知识库文档可以关联分组，检索时通过 Metadata 过滤实现精准召回。

## K

**KBDocument**
知识库文档，核心实体，包含标题、内容、状态、分组等信息。

**KnowledgeBase**
知识库，顶层抽象，包含多个 KBDocument。

## M

**Metadata**
文档的元数据过滤条件，包括 DocType/Platform/GroupIDs，用于 RAG 检索时的精准过滤。

## N

**NATS**
高性能消息队列，KoalaQA 用于异步事件驱动。

## Q

**QA 文档**
人工审核的问答对，命中时逐字输出，禁止 LLM 改写。

## R

**RAG（Retrieval-Augmented Generation）**
检索增强生成，先从知识库检索相关内容，再交给 LLM 生成回答。

**raglite**
KoalaQA 使用的 RAG 引擎，提供向量检索、文档索引、Query 改写等能力。

**RouteGroups**
智能分组路由，LLM 根据用户问题自动选择 2-3 个最相关的分组。

## S

**singleflight**
Go 并发模式，防止同一请求被重复处理。KoalaQA 在 Discussion 服务中使用。

**Stream[T]**
KoalaQA 的泛型流式传输封装，基于 channel 实现。

**SummaryByContent**
帖子搜索总结功能，搜索相似帖子后用 LLM 总结为可读答案。

## T

**Topic**
NATS 消息主题，KoalaQA 定义了 TopicKBDocumentRag/TopicDiscChange/TopicRagDocUpdate 等。

## Z

**ZCR（Zero Contact Resolution）**
零人工介入解决率，KoalaQA 的核心目标，通过 AI 自动解决约 90% 的用户问题。
