# 第 2 章 · 仓库结构全景

> KoalaQA 是一个 Go + React 全栈项目，后端 54k 行 Go 代码、前端 77k 行 TypeScript 代码。本章带你快速掌握仓库的目录结构与各模块职责。

## 2.1 顶层目录

```
KoalaQA/
├── backend/          # Go 后端（核心）
│   ├── cmd/server/   # 入口 main.go
│   ├── svc/          # 业务逻辑层（Service）
│   ├── repo/         # 数据访问层（Repository）
│   ├── model/        # 数据模型 + GORM 定义
│   ├── router/       # HTTP 路由 + Gin Handler
│   ├── pkg/          # 通用包（RAG/LLM/Anydoc/MQ/...）
│   ├── sub/          # 消息订阅处理器
│   ├── intercept/    # 中间件
│   ├── migration/    # 数据库迁移
│   └── server/       # HTTP Server 启动
├── ui/
│   ├── front/        # 前台 React 用户界面
│   └── admin/        # 后台管理界面
├── docker/           # Docker 配置文件
├── .github/          # CI/CD Actions
└── docker-compose.yml
```

## 2.2 后端分层架构

KoalaQA 采用经典的**四层分层架构**：

```
┌─────────────────────────────────────────────┐
│  Router 层 (router/)                        │  ← HTTP Handler + Gin
├─────────────────────────────────────────────┤
│  Service 层 (svc/)                          │  ← 业务编排
├─────────────────────────────────────────────┤
│  Repository 层 (repo/)                      │  ← 数据库操作
├─────────────────────────────────────────────┤
│  Model 层 (model/)                          │  ← GORM 模型定义
└─────────────────────────────────────────────┘
```

此外还有两个横向模块：

- **`pkg/`**：通用基础包，RAG、LLM、Anydoc、MQ、OSS 等
- **`sub/`**：消息订阅处理器，消费 NATS 消息

## 2.3 后端核心目录详解

### 2.3.1 svc/ — 业务逻辑层

| 文件 | 行数 | 职责 |
|------|------|------|
| `discussion.go` | 2892 | **核心**：帖子 CRUD、Ask 问答、Search、AI 回帖 |
| `kb_docment.go` | 1465 | 知识库文档管理、多平台导入导出 |
| `user.go` | 1061 | 用户管理、认证、权限 |
| `llm.go` | 699 | **核心**：LLM 调用、知识库检索、Prompt 编排 |
| `chat.go` | 405 | 客服机器人管理（企微/钉钉） |
| `bot.go` | - | 机器人配置、关键词过滤 |

### 2.3.2 pkg/ — 通用基础包

| 包名 | 行数 | 职责 |
|------|------|------|
| `pkg/llm/` | ~1,200 | Prompt 模板、LLM 调用封装、流式输出 |
| `pkg/rag/` | ~260 | RAG 引擎抽象接口 + raglite SDK 封装 |
| `pkg/anydoc/` | ~545 | 多平台文档适配（飞书/钉钉/语雀等） |
| `pkg/chat/` | ~1,300 | 企微/钉钉客服消息收发 |
| `pkg/keyword/` | ~235 | AC 自动机关键词匹配 |
| `pkg/cron/` | ~1,200 | 定时任务（AI 洞察、热点、无效知识） |
| `pkg/mq/` | - | NATS 消息队列封装 |

### 2.3.3 sub/ — 消息订阅

| 文件 | 行数 | 职责 |
|------|------|------|
| `kb_document.go` | 143 | 知识库文档 → RAG 索引 |
| `kb_space.go` | 498 | 知识空间同步（批量导入/增量更新） |
| `disc_rag.go` | 130 | 帖子变更 → RAG 索引 |
| `rag.go` | 124 | RAG 状态回调 → 文档状态更新 |
| `anydoc_task.go` | - | Anydoc 导出任务处理 |

### 2.3.4 model/ — 数据模型

| 文件 | 核心类型 | 说明 |
|------|---------|------|
| `kb_document.go` | `KBDocument` | 知识库文档，9 种状态 |
| `knowledge_base.go` | `KnowledgeBase` | 知识库元数据 |
| `bot.go` | `BotInfo` | 机器人配置（头像/关键词/常识开关） |
| `discussion.go` | `Discussion` | 帖子/问答 |
| `node.go` | `NodeContentChunk` | RAG 检索结果 Chunk |
| `llm.go` | `LLM` | LLM 模型配置 |

## 2.4 Prompt 模板体系

`pkg/llm/prompt.go`（341 行）是整个 AI 能力的大脑：

| Prompt 变量 | 用途 |
|-------------|------|
| `SystemChatPrompt` | 非流式客服问答（JSON 格式输出） |
| `SystemStreamChatPrompt` | 流式客服问答（1/2/3 三档输出） |
| `SystemChatWithThinkPrompt` | 带思考链的问答 |
| `SystemGroupRoutePrompt` | 智能分组路由 |
| `SystemQuestionSummaryPrompt` | 问题提炼 |
| `SystemAnswerSummaryPrompt` | 答案总结 |
| `SystemBlogSummaryPrompt` | 博客摘要 |

另有专用 Prompt：
- `QASimilarityPrompt` — QA 相似性判断
- `SimilarityPrompt` — 通用相似性分析
- `NeedHumanPrompt` — 转人工意图识别
- `PolishTextPrompt` — 文字润色
- `SystemCompletePrompt` — FIM 续写
- `SystemHotQuestionPrompt` — 热点归纳
- `DiscussionSummarySystemPrompt` — 帖子搜索总结

## 2.5 前端目录

```
ui/
├── front/               # 前台（用户侧）
│   └── src/
│       ├── app/
│       │   ├── customer-service/  # 客服组件
│       │   ├── [route_name]/     # 动态路由论坛页
│       │   └── profile/          # 个人中心
│       └── api/                  # API 调用
├── admin/               # 后台管理
│   └── src/
│       ├── pages/
│       │   ├── ai/kb/           # 知识库管理
│       │   ├── ai/ChatConfig.tsx # AI 配置
│       │   └── settings/        # 系统设置
│       └── api/                 # API 调用
```

## 2.6 关键代码文件 TOP 20

| 排名 | 文件 | 行数 | 重要度 |
|------|------|------|--------|
| 1 | `svc/discussion.go` | 2892 | ⭐⭐⭐ |
| 2 | `svc/kb_docment.go` | 1465 | ⭐⭐⭐ |
| 3 | `svc/user.go` | 1061 | ⭐⭐ |
| 4 | `svc/llm.go` | 699 | ⭐⭐⭐ |
| 5 | `router/user_auth.go` | 680 | ⭐⭐ |
| 6 | `router/discussion_auth.go` | 622 | ⭐⭐ |
| 7 | `router/admin/kb_document.go` | 552 | ⭐⭐ |
| 8 | `pkg/anydoc/anydoc.go` | 545 | ⭐⭐ |
| 9 | `sub/kb_space.go` | 498 | ⭐⭐ |
| 10 | `pkg/chat/wecom_service.go` | 498 | ⭐⭐ |
| 11 | `router/admin/kb_space.go` | 496 | ⭐⭐ |
| 12 | `svc/chat.go` | 405 | ⭐⭐ |
| 13 | `pkg/llm/prompt.go` | 341 | ⭐⭐⭐ |
| 14 | `pkg/cron/hot_question.go` | 365 | ⭐ |
| 15 | `pkg/cron/invalid_knowledge.go` | 257 | ⭐⭐ |

## 小结

- KoalaQA 采用 **Go + React 全栈架构**，后端 54k 行 + 前端 77k 行
- 后端四层分层：**Router → Service → Repository → Model**
- 核心模块集中在 `svc/discussion.go`（2892 行）和 `svc/llm.go`（699 行）
- `pkg/llm/prompt.go` 定义了 **7+ 套 Prompt 模板**，是 AI 能力的大脑
- `sub/` 目录通过 **消息订阅** 解耦文档同步与 RAG 索引
