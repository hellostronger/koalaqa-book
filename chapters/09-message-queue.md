# 第 9 章 · 消息队列与异步编排

> KoalaQA 使用 NATS 消息队列实现事件驱动的异步处理。本章解析消息队列的设计模式、Topic 定义与订阅者实现。

## 9.1 为什么需要消息队列

KoalaQA 的文档处理流程涉及多个耗时操作：

```
[用户上传文档]
    ↓
Anydoc 转换（数秒~数分钟）
    ↓
RAG 向量化索引（数秒~数分钟）
    ↓
状态回调更新（异步）
```

如果同步处理，用户需要等待数分钟才能看到结果。通过消息队列，可以：

1. **异步解耦**：上传后立即返回，后台异步处理
2. **削峰填谷**：批量导入时，消息队列缓冲请求
3. **失败重试**：处理失败时可以重新投递
4. **状态追踪**：通过消息回调更新处理状态

## 9.2 Topic 定义

KoalaQA 定义了多个 Topic，每个 Topic 对应一种事件：

```go
// 摘自 pkg/topic/（推断）
const (
    // 知识库相关
    TopicKBDocumentRag  = "kb_document_rag"   // 知识库文档变更
    TopicKBSpace        = "kb_space"          // 知识空间同步
    TopicDocMetadata    = "doc_metadata"      // 文档 Metadata 更新
    
    // 帖子相关
    TopicDiscChange     = "disc_change"       // 帖子变更
    TopicHotQuestion    = "hot_question"      // 热门问题
    
    // RAG 回调
    TopicRagDocUpdate   = "rag_doc_update"    // RAG 文档状态更新
    
    // Anydoc 任务
    TopicAnydocTask     = "anydoc_task"       // Anydoc 导出任务
)
```

## 9.3 消息结构

每个 Topic 对应特定的消息结构：

```go
// 摘自 pkg/topic/（推断）
type MsgKBDocument struct {
    OP    string  // OPInsert / OPUpdate / OPDelete
    KBID  uint
    DocID uint
    RagID string  // 删除时需要
}

type MsgKBSpace struct {
    OP          string
    KBID        uint
    FolderID    uint
    SubFolderID uint
    UpdateType  KBSpaceUpdateType  // Incr / Full / Failed
}

type MsgDiscChange struct {
    OP       string
    ForumID  uint
    DiscID   uint
    RagID    string
}

type MsgRagDocUpdateEvent struct {
    ID       string           // RAG Document ID
    Status   RagDocStatus     // Running / Succeeded / Failed
    Keywords []string         // 提取的关键词
    Message  string           // 错误信息
}
```

## 9.4 发布者实现

### 9.4.1 知识库文档发布

```go
// 摘自 svc/kb_docment.go:361-367
if err := d.pub.Publish(ctx, topic.TopicKBDocumentRag, topic.MsgKBDocument{
    OP:    topic.OPInsert,
    KBID:  kbID,
    DocID: doc.ID,
}); err != nil {
    return 0, err
}
```

### 9.4.2 帖子变更发布

```go
// 摘自 svc/discussion.go（推断）
d.in.Pub.Publish(ctx, topic.TopicDiscChange, topic.MsgDiscChange{
    OP:      topic.OPInsert,
    ForumID: disc.ForumID,
    DiscID:  disc.ID,
})
```

### 9.4.3 热门问题发布

```go
// 摘自 svc/discussion.go:2192-2197
err = d.in.Pub.Publish(ctx, topic.TopicHotQuestion, topic.MsgHotQuestion{
    Content: req.Question,
})
if err != nil {
    d.logger.WithContext(ctx).WithErr(err).Warn("pub hot question failed")
}
```

## 9.5 订阅者实现

每个订阅者实现 `mq.MessageHandler` 接口：

```go
// 摘自 sub/kb_document.go:36-54
type KBDoc struct {
    logger  *glog.Logger
    doc     *svc.KBDocument
    dataset *repo.Dataset
    rag     rag.Service
}

func (k *KBDoc) MsgType() mq.Message {
    return topic.MsgKBDocument{}
}

func (k *KBDoc) Topic() mq.Topic {
    return topic.TopicKBDocumentRag
}

func (k *KBDoc) Group() string {
    return "koala_kb_document_rag_doc"  // ← 消费者组
}

func (k *KBDoc) AckWait() time.Duration {
    return time.Minute * 2  // ← ACK 超时时间
}

func (k *KBDoc) Concurrent() uint {
    return 10  // ← 最大并发数
}

func (k *KBDoc) Handle(ctx context.Context, msg mq.Message) error {
    docMsg := msg.(topic.MsgKBDocument)
    k.logger.WithContext(ctx).With("msg", docMsg).Info("receive doc msg")
    
    switch docMsg.OP {
    case topic.OPInsert, topic.OPUpdate:
        return k.handleInsert(ctx, docMsg.KBID, docMsg.DocID)
    case topic.OPDelete:
        return k.handleDelete(ctx, docMsg.RagID)
    }
    return nil
}
```

### 9.5.1 关键配置

| 方法 | 作用 | 示例值 |
|------|------|--------|
| `Topic()` | 订阅的 Topic | `TopicKBDocumentRag` |
| `Group()` | 消费者组名 | `koala_kb_document_rag_doc` |
| `AckWait()` | ACK 超时时间 | `2 * time.Minute` |
| `Concurrent()` | 最大并发数 | `10` |

### 9.5.2 消费者组

NATS 使用消费者组实现**负载均衡**：

```
Publisher ─→ NATS Broker ─→ Consumer Group A (10 workers)
                                    └→ Worker 1
                                    └→ Worker 2
                                    └→ ...
                                    └→ Worker 10
```

同一 Group 内的 Worker 会竞争消费消息，每条消息只被处理一次。

## 9.6 典型异步流程

### 9.6.1 知识库文档索引

```
[用户上传文档]
    ↓
svc/kb_docment.go:CreateQA()
    ├→ 创建 KBDocument 记录（Status=PendingExport）
    └→ Publish(TopicKBDocumentRag, MsgKBDocument{OP: Insert})
    ↓
sub/kb_document.go:Handle()
    ├→ 读取文档内容
    ├→ rag.UpsertRecords()
    ├→ 更新 RagID + Status=PendingApply
    └→ 返回（RAG 引擎异步处理）
    ↓
[RAG 引擎处理完成]
    ↓
raglite 回调 ─→ Publish(TopicRagDocUpdate, MsgRagDocUpdateEvent{Status: Succeeded})
    ↓
sub/rag.go:Handle()
    └→ 更新 Status=ApplySuccess ✅
```

### 9.6.2 帖子 RAG 索引

```
[用户发帖]
    ↓
svc/discussion.go:Create()
    └→ Publish(TopicDiscChange, MsgDiscChange{OP: Insert})
    ↓
sub/disc_rag.go:Handle()
    ├→ llm.GeneratePrompt() → 生成检索内容
    ├→ rag.UpsertRecords() → 完整内容索引
    ├→ llm.GeneratePrompt(PromptModeRetrievalNoComments) → 无评论内容
    └→ rag.UpsertRecords(KeywordsOnlyMode: true) → 关键词索引
    ↓
[双次索引完成] ✅
```

### 9.6.3 知识空间同步

```
[管理员配置飞书空间]
    ↓
svc/kb_docment.go:CreateSpaceFolder()
    └→ Publish(TopicKBSpace, MsgKBSpace{OP: Insert})
    ↓
sub/kb_space.go:Handle()
    ├→ anydoc.List() → 获取文档列表
    ├→ 遍历文档树
    │   ├→ 创建文件夹记录
    │   └→ SpaceExport() → 导出文档
    │       └→ Publish(TopicKBDocumentRag) → 触发每个文档的索引
    └→ 批量导入完成 ✅
```

## 9.7 错误处理

### 9.7.1 ACK 超时

如果 Worker 在 `AckWait` 时间内未返回 ACK，NATS 会重新投递消息：

```go
func (k *KBDoc) AckWait() time.Duration {
    return time.Minute * 2  // ← 2 分钟超时
}
```

### 9.7.2 幂等处理

订阅者需要实现幂等逻辑，因为消息可能被重复投递：

```go
// 摘自 sub/kb_document.go:68-78
func (k *KBDoc) handleInsert(ctx context.Context, kbID uint, docID uint) error {
    logger := k.logger.WithContext(ctx).With("kb_id", kbID).With("doc_id", docID)
    doc, err := k.doc.GetByID(ctx, kbID, docID)
    if err != nil {
        if errors.Is(err, database.ErrRecordNotFound) {
            return nil  // ← 文档不存在，忽略
        }
        logger.WithErr(err).Error("get doc failed")
        return err
    }
    // ...
}
```

### 9.7.3 失败重试

处理失败时，返回 error 触发 NATS 重试：

```go
if err != nil {
    logger.WithErr(err).Warn("upsert rag records failed")
    errMsg = err.Error()
    return nil  // ← 返回 nil 不重试，返回 err 会重试
}
```

## 9.8 并发控制

### 9.8.1 订阅者并发

每个订阅者可以配置最大并发数：

```go
func (k *KBDoc) Concurrent() uint {
    return 10  // ← 最多 10 个 Worker 并发处理
}
```

### 9.8.2 任务级并发控制

知识空间同步使用 `running` map 防止重复执行：

```go
// 摘自 sub/kb_space.go:30-48
func (k *kbSpace) run(id uint) bool {
    k.lock.Lock()
    defer k.lock.Unlock()

    if k.running[id] {
        return false  // ← 已在运行，跳过
    }

    k.running[id] = true
    return true
}

func (k *kbSpace) done(id uint) {
    k.lock.Lock()
    defer k.lock.Unlock()
    delete(k.running, id)
}
```

## 小结

- **NATS 消息队列** 实现异步解耦、削峰填谷、失败重试
- **Topic 分类**：知识库、帖子、RAG 回调等
- **订阅者模式**：实现 `MessageHandler` 接口，配置并发数
- **幂等处理**：防止重复投递导致数据不一致
- **并发控制**：订阅者级别 + 任务级别双重控制
