# 目录

> KoalaQA 源码解析 — 共 35 章 + 3 篇附录，约 12.7 万行代码深度剖析

## Part 1 · 宏观认知

- [第 1 章 · KoalaQA 是什么](/chapters/01-what-is-koalaqa) — 项目定位、核心能力与 ZCR 目标
- [第 2 章 · 仓库结构全景](/chapters/02-repo-overview) — Go 后端 + React 前端目录解析
- [第 3 章 · 技术栈与架构设计](/chapters/03-architecture) — Uber FX 依赖注入、分层架构、异步事件驱动
- [第 4 章 · 快速上手](/chapters/04-quick-start) — Docker 一键部署与首次配置

## Part 2 · 知识库基础设施

- [第 5 章 · 知识库数据模型](/chapters/05-kb-data-model) — KnowledgeBase、KBDocument、DocStatus 状态机
- [第 6 章 · 多平台文档接入 (Anydoc)](/chapters/06-anydoc-platform) — 飞书/钉钉/语雀/URL/Sitemap 适配
- [第 7 章 · 文档生命周期状态机](/chapters/07-doc-lifecycle) — 9 种文档状态与异步流转
- [第 8 章 · RAG 引擎封装](/chapters/08-rag-engine) — raglite SDK 集成与 Dataset/Record 抽象
- [第 9 章 · 消息队列与异步编排](/chapters/09-message-queue) — NATS + Topic 发布订阅模式
- [第 10 章 · OSS 与文件存储](/chapters/10-oss-storage) — 文档 Markdown 存储与签名访问

## Part 3 · 准确率提升核心 ⭐

- [第 11 章 · 智能检索流水线](/chapters/11-retrieval-pipeline) — queryKnowledgeDocuments 全链路解析
- [第 12 章 · Query 改写与上下文增强](/chapters/12-query-rewrite) — 聊天历史 + 分组名 + RAG 重写
- [第 13 章 · Metadata 分组过滤](/chapters/13-metadata-filter) — 按 GroupIDs/DocType/Platform 精准过滤
- [第 14 章 · QA 文档优先输出](/chapters/14-qa-priority) — qa=true 文档逐字输出机制
- [第 15 章 · 三档意图分类](/chapters/15-intent-classification) — 1/2/3 三档流式分类设计
- [第 16 章 · 流式解析与转人工识别](/chapters/16-stream-parse) — 首字符解析 + need_human 事件
- [第 17 章 · AC 自动机关键词过滤](/chapters/17-ac-automaton) — 增量匹配、敏感词替换为...
- [第 18 章 · 智能分组路由](/chapters/18-group-routing) — LLM 自动选择 2-3 个最相关标签
- [第 19 章 · QA 相似性检测与去重](/chapters/19-qa-similarity) — 问题+答案双重相似性判断
- [第 20 章 · 无效知识自动发现](/chapters/20-invalid-knowledge) — 点踩率 × 时间衰减系数

## Part 4 · Prompt 工程与对话

- [第 21 章 · Prompt 工程全景](/chapters/21-prompt-engineering) — 7 套 Prompt 模板体系
- [第 22 章 · 客服对话主流程](/chapters/22-customer-service) — Ask/StreamAnswer 端到端流程
- [第 23 章 · 论坛智能回帖](/chapters/23-discussion-reply) — 评论树 + Bot 标识 + 避免重复
- [第 24 章 · 帖子搜索总结](/chapters/24-discussion-summary) — 多帖加权总结、引用标注
- [第 25 章 · FIM 续写与文字润色](/chapters/25-completion-polish) — Fill-in-the-Middle 编辑器续写

## Part 5 · 论坛与社区

- [第 26 章 · 帖子 RAG 自动索引](/chapters/26-disc-rag) — 双次索引策略（完整 + 关键词）
- [第 27 章 · 热点问题归纳](/chapters/27-hot-questions) — LLM 聚合多问题归纳核心痛点
- [第 28 章 · AI 洞察系统](/chapters/28-ai-insight) — 知识缺口自动发现
- [第 29 章 · 用户积分与等级](/chapters/29-user-points) — 贡献积分与 Rank 体系
- [第 30 章 · 通知与 Webhook](/chapters/30-notification) — Webhook + 多渠道消息推送

## Part 6 · 客服接入层

- [第 31 章 · 企业微信客服接入](/chapters/31-wecom-chat) — 消息加解密 + 智能客服
- [第 32 章 · 钉钉客服接入](/chapters/32-dingtalk-chat) — Stream 模式 + 卡片消息
- [第 33 章 · Web 插件客服](/chapters/33-web-plugin) — 前端嵌入式客服组件

## 附录

- [附录 A · 配置参考手册](/chapters/appendix-a-config) — RAG/LLM/Bot 全参数详解
- [附录 B · 准确率提升策略总览](/chapters/appendix-b-accuracy-summary) — 14 项策略汇总表
- [附录 C · 术语表](/chapters/appendix-c-glossary) — RAG/FIM/AC自动机/单飞...
