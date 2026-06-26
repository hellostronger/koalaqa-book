# 第 3 章 · 技术栈与架构设计

> KoalaQA 采用 Go 1.22 + React 18 + PostgreSQL + NATS + raglite 的技术栈，通过 Uber FX 依赖注入框架实现模块化，通过消息队列实现异步事件驱动。

## 3.1 技术栈全景

```
┌─────────────────────────────────────────────────────────────────┐
│                       前端 (ui/)                                 │
│   React 18 + TypeScript 5.8 + Next.js                          │
│   前台(front) + 后台管理(admin)                                   │
├─────────────────────────────────────────────────────────────────┤
│                       网关层                                      │
│   Nginx 反向代理 + HTTPS                                        │
├─────────────────────────────────────────────────────────────────┤
│                       后端 (backend/)                             │
│   Go 1.22 + Gin (HTTP) + Uber FX (DI) + GORM (ORM)            │
├──────────────┬──────────────┬──────────────────────────────────┤
│  PostgreSQL  │    NATS      │   raglite (RAG Engine)           │
│  业务数据     │  消息队列     │   向量检索 + 文档索引              │
├──────────────┴──────────────┴──────────────────────────────────┤
│                       存储层                                      │
│   MinIO / S3 (OSS) — Markdown 文档存储                          │
└─────────────────────────────────────────────────────────────────┘
```

## 3.2 Uber FX 依赖注入

KoalaQA 使用 Uber FX 实现依赖注入，每个 Service 通过 `init()` 注册：

```go
// 摘自 svc/llm.go:36-50
func newLLM(rag rag.Service, dataset *repo.Dataset, doc *repo.KBDocument, kit *ModelKit, bot *Bot,
    cfg config.Config, disc *repo.Discussion, comm *repo.Comment, repoLLM *repo.LLM) *LLM {
    return &LLM{
        rag:     rag,
        dataset: dataset,
        logger:  glog.Module("llm"),
        doc:     doc,
        kit:     kit,
        cfg:     cfg,
        disc:    disc,
        comm:    comm,
        bot:     bot,
        repoLLM: repoLLM,
    }
}

func init() {
    registerSvc(newLLM)
}
```

这种模式的优势：
- **自动解析依赖**：FX 根据函数签名自动注入依赖
- **模块化注册**：每个文件通过 `init()` 自注册
- **生命周期管理**：支持 Start/Stop Hook

## 3.3 消息队列架构

KoalaQA 使用 NATS 作为消息队列，实现**事件驱动的异步处理**：

```
[发布端]                    [NATS Broker]                [订阅端]
svc/kb_docment.go  ─→  TopicKBDocumentRag  ─→  sub/kb_document.go
                           (文档变更)             (触发 RAG 索引)

svc/discussion.go  ─→  TopicDiscChange    ─→  sub/disc_rag.go
                           (帖子变更)             (帖子 RAG 索引)

raglite 回调      ─→  TopicRagDocUpdate  ─→  sub/rag.go
                           (索引完成)             (更新文档状态)

svc/kb_docment.go  ─→  TopicKBSpace       ─→  sub/kb_space.go
                           (空间变更)             (批量同步)
```

### 3.3.1 Topic 定义

```go
// 摘自 pkg/topic/rag.go（推断）
const (
    TopicKBDocumentRag  = "kb_document_rag"   // 知识库文档 → RAG
    TopicDiscChange     = "disc_change"       // 帖子变更
    TopicRagDocUpdate   = "rag_doc_update"    // RAG 文档状态更新
    TopicKBSpace        = "kb_space"          // 知识空间同步
    TopicHotQuestion    = "hot_question"      // 热门问题
    TopicDocMetadata    = "doc_metadata"      // 文档 Metadata 更新
)
```

### 3.3.2 订阅者模式

每个订阅者实现统一的 `mq.MessageHandler` 接口：

```go
// 摘自 sub/kb_document.go:36-54
func (k *KBDoc) MsgType() mq.Message {
    return topic.MsgKBDocument{}
}

func (k *KBDoc) Topic() mq.Topic {
    return topic.TopicKBDocumentRag
}

func (k *KBDoc) Group() string {
    return "koala_kb_document_rag_doc"
}

func (k *KBDoc) AckWait() time.Duration {
    return time.Minute * 2
}

func (k *KBDoc) Concurrent() uint {
    return 10  // 最大并发 10
}
```

## 3.4 分层设计详解

### 3.4.1 Router 层

Gin 路由 + 中间件链：

```
intercept/
├── auth.go           # JWT 认证
├── cors.go           # 跨域处理
├── csrf.go           # CSRF 防护
├── session.go        # 会话管理
├── not_guest.go      # 禁止游客
├── only_admin.go     # 仅管理员
├── public_access.go  # 公开访问
├── trace.go          # 链路追踪
└── user_block.go     # 用户封禁
```

### 3.4.2 Service 层

Service 是业务逻辑的核心，关键设计模式：

1. **`sync.Map` 缓存**：Chat 服务使用 `sync.Map` 缓存 Bot 实例
2. **`singleflight.Group`**：Discussion 使用 singleflight 防并发
3. **`sync.Mutex`**：更新操作使用互斥锁
4. **`context.Context`**：全链路上下文传递

```go
// 摘自 svc/discussion.go:68-75
type Discussion struct {
    in discussionIn       // FX 注入的所有依赖

    sf          singleflight.Group   // 防并发
    logger      *glog.Logger
    streamStop  sync.Map             // 流式停止控制
    webhookType map[model.DiscussionType]message.Type
}
```

### 3.4.3 Repository 层

Repository 封装 GORM 操作，使用 Options 模式：

```go
// 摘自 svc/kb_docment.go:300-328
err := d.repoDoc.List(ctx, &res.Items,
    repo.QueryWithEqual("kb_id", kbID),
    repo.QueryWithILike("title", req.Title),
    repo.QueryWithEqual("file_type", req.FileType),
    repo.QueryWithEqual("doc_type", docType),
    repo.QueryWithPagination(&req.Pagination),
    repo.QueryWithOrderBy("id DESC"),
    repo.QueryWithEqual("status", req.Status),
)
```

## 3.5 RAG 引擎架构

RAG 引擎通过接口抽象，支持多后端：

```go
// 摘自 pkg/rag/rag.go:42-57
type Service interface {
    CreateDataset(ctx context.Context) (string, error)
    UpdateDataset(ctx context.Context, datasetID string, req UpdateDatasetReq) error
    UpsertRecords(ctx context.Context, req UpsertRecordsReq) (string, error)
    QueryRecords(ctx context.Context, req QueryRecordsReq) (string, []*model.NodeContentChunk, error)
    DeleteRecords(ctx context.Context, datasetID string, docIDs []string) error
    DeleteDataset(ctx context.Context, datasetID string) error
    DatasetProcessFinish(ctx context.Context, datasetID string) (bool, error)
    UpdateDocumentMetadata(ctx context.Context, datasetID string, docID string, metadata Metadata) error
    ReindexDocument(ctx context.Context, datasetID string, docID string) error

    GetModelList(ctx context.Context) ([]*model.LLM, error)
    AddModel(ctx context.Context, model *model.LLM) (string, error)
    UpdateModel(ctx context.Context, model *model.LLM) error
    DeleteModel(ctx context.Context, model *model.LLM) error
}
```

目前唯一实现是 `CTRag`，基于 `raglite-go-sdk`。

## 3.6 数据流全景

以"用户提问 → AI 回答"为例：

```
[用户] → [HTTP/SSE] → [Router] → [Discussion.Ask]
                                      │
                                      ├→ detectAskGroups() → [LLM.RouteGroups] → 选 2-3 个分组
                                      │
                                      ├→ LLM.StreamAnswer()
                                      │       │
                                      │       ├→ queryKnowledgeDocuments()
                                      │       │       │
                                      │       │       ├→ rag.QueryRecords() → [RAG Engine]
                                      │       │       │       └→ 向量检索 + Metadata 过滤
                                      │       │       │
                                      │       │       └→ doc.GetByRagIDs() → [DB]
                                      │       │               └→ 回查文档详情
                                      │       │
                                      │       └→ StreamChat() → [LLM API]
                                      │               └→ System Prompt + Knowledge + Question
                                      │
                                      └→ 流式输出 → [SSE] → [用户]
```

## 3.7 并发模型

| 场景 | 机制 | 说明 |
|------|------|------|
| Ask 流式问答 | goroutine + channel | Stream 泛型封装 |
| 消息消费 | NATS + Concurrent | 每订阅者配置并发数 |
| Bot 缓存 | sync.Map | 无锁并发读写 |
| 防重复请求 | singleflight | Discussion 级别去重 |
| 流式停止 | context.Cancel + sync.Map | 优雅取消 |
| 定时任务 | cron + atomic | 防止并发执行 |

## 小结

- **技术栈**：Go 1.22 + Gin + Uber FX + GORM + PostgreSQL + NATS + raglite
- **分层架构**：Router → Service → Repository → Model，依赖注入解耦
- **异步驱动**：NATS 消息队列实现文档索引、状态更新的异步处理
- **并发设计**：goroutine + channel + singleflight + sync.Map 组合拳
- **RAG 抽象**：Service 接口隔离，当前基于 raglite 实现
