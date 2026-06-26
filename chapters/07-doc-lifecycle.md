# 第 7 章 · 文档生命周期状态机

> KBDocument 的 9 种状态构成复杂的生命周期。本章深入解析状态机的设计、流转规则与异常处理。

## 7.1 状态机全景

```
                    ┌─────────────────┐
                    │  PendingExport  │  ← 上传/导入
                    └────────┬────────┘
                             │
                    [Anydoc 转换]
                             │
              ┌──────────────┴──────────────┐
              │                             │
              ▼                             ▼
    ┌─────────────────┐           ┌─────────────────┐
    │ ExportSuccess   │           │ ExportFailed    │
    └────────┬────────┘           └─────────────────┘
             │
    [发布 MQ 消息]
             │
             ▼
    ┌─────────────────┐
    │ PendingApply    │  ← 等待 RAG 索引
    └────────┬────────┘
             │
    [RAG 开始处理]
             │
             ▼
    ┌─────────────────┐
    │ Appling         │  ← RAG 正在索引
    └────────┬────────┘
             │
    ┌────────┴────────┐
    │                 │
    ▼                 ▼
┌─────────────────┐  ┌─────────────────┐
│ ApplySuccess    │  │ ApplyFailed     │
└─────────────────┘  └─────────────────┘
```

## 7.2 状态定义

```go
// 摘自 model/kb_document.go:11-24
type DocStatus uint

const (
    DocStatusUnknown DocStatus = iota
    DocStatusApplySuccess      // 应用成功
    DocStatusPendingReview     // 待审核
    DocStatusPendingApply      // 待应用
    DocStatusApplyFailed       // 应用失败
    DocStatusAppling           // 应用中
    DocStatusPendingExport     // 待导出
    DocStatusExportSuccess     // 导出成功
    DocStatusExportFailed      // 导出失败
    DocStatusPendingExec       // 待执行
)
```

## 7.3 状态流转触发点

### 7.3.1 上传/导入 → PendingExport

```go
// 摘自 svc/kb_docment.go:241-275
func (d *KBDocument) export(ctx context.Context, platform platform.PlatformType, baseInfo BaseExportReq, optFuncs ...anydoc.ExportFunc) (string, error) {
    o := anydoc.GetExportOpt(optFuncs...)
    var (
        status = model.DocStatusPendingExport  // ← 初始状态
        msg    string
    )
    taskID, err := d.anydoc.Export(ctx, platform, baseInfo.UUID, baseInfo.DocID, anydoc.ExportOpt(o))
    if err != nil {
        status = model.DocStatusExportFailed  // ← 导出失败
        msg = err.Error()
    }

    err = d.repoDoc.CreateOnIDConflict(ctx, &model.KBDocument{
        // ...
        Status:       status,
        Message:      msg,
    })
    // ...
}
```

### 7.3.2 Anydoc 回调 → ExportSuccess/ExportFailed

Anydoc 转换完成后，通过 webhook 或轮询更新状态：

```go
// 摘自 sub/anydoc_task.go（推断）
func (a *AnydocTask) Handle(ctx context.Context, msg mq.Message) error {
    data := msg.(topic.MsgAnydocTask)
    
    if data.Success {
        // 更新为 ExportSuccess
        err := a.doc.UpdateDocStatus(ctx, data.KBID, data.DocID, model.DocStatusExportSuccess, "")
    } else {
        // 更新为 ExportFailed
        err := a.doc.UpdateDocStatus(ctx, data.KBID, data.DocID, model.DocStatusExportFailed, data.Error)
    }
    
    // 发布 TopicKBDocumentRag 消息，触发 RAG 索引
    a.pub.Publish(ctx, topic.TopicKBDocumentRag, topic.MsgKBDocument{
        OP:    topic.OPInsert,
        KBID:  data.KBID,
        DocID: data.DocID,
    })
    
    return nil
}
```

### 7.3.3 RAG 状态回调 → Appling/ApplySuccess/ApplyFailed

RAG 引擎通过 NATS 回调通知状态变更：

```go
// 摘自 sub/rag.go:84-123
var kbDocStatusMap = map[topic.RagDocStatus][2]model.DocStatus{
    topic.RagDocStatusRunning:   {model.DocStatusPendingApply, model.DocStatusAppling},
    topic.RagDocStatusSucceeded: {model.DocStatusAppling, model.DocStatusApplySuccess},
    topic.RagDocStatusFailed:    {model.DocStatusAppling, model.DocStatusApplyFailed},
}

func (r *ragDoc) updateKbDocStatus(ctx context.Context, data topic.MsgRagDocUpdateEvent) error {
    status, ok := kbDocStatusMap[data.Status]
    if !ok {
        return nil
    }

    logger := r.logger.WithContext(ctx).With("msg", data)
    logger.Info("upadte kb_doc status")
    
    updateM := map[string]any{
        "status":     status[1],
        "updated_at": time.Now(),
    }
    
    switch data.Status {
    case topic.RagDocStatusFailed:
        if data.Message == "" {
            data.Message = "rag apply failed"
        }
        if len(data.Message) > 200 {
            data.Message = data.Message[:200]  // 截断错误信息
        }
        updateM["message"] = data.Message
    case topic.RagDocStatusSucceeded:
        updateM["message"] = ""  // 清空错误信息
    }

    err := r.repoDoc.Update(ctx, updateM, 
        repo.QueryWithEqual("rag_id", data.ID), 
        repo.QueryWithEqual("status", status[0]))  // 只更新当前状态的文档
    if err != nil {
        logger.WithErr(err).Warn("update kb doc status failed", err)
        return err
    }

    return nil
}
```

## 7.4 状态查询与过滤

前端可以按状态过滤文档：

```go
// 摘自 svc/kb_docment.go:300-328
func (d *KBDocument) List(ctx context.Context, kbID uint, docType model.DocType, req DocListReq) (*model.ListRes[DocListItem], error) {
    var res model.ListRes[DocListItem]

    err := d.repoDoc.List(ctx, &res.Items,
        repo.QueryWithEqual("kb_id", kbID),
        repo.QueryWithILike("title", req.Title),
        repo.QueryWithEqual("file_type", req.FileType),
        repo.QueryWithEqual("doc_type", docType),
        repo.QueryWithPagination(&req.Pagination),
        repo.QueryWithOrderBy("id DESC"),
        repo.QueryWithEqual("status", req.Status),  // ← 按状态过滤
    )
    // ...
}
```

## 7.5 重新索引

支持手动触发重新索引：

```go
// 摘自 svc/kb_docment.go:1407-1443
func (d *KBDocument) DocReindex(ctx context.Context, req DocReindexReq) error {
    if len(req.IDs) == 0 {
        return nil
    }

    // 1. 批量更新状态为 PendingApply
    err := d.repoDoc.Update(ctx, map[string]any{
        "status": model.DocStatusPendingApply,
    }, repo.QueryWithEqual("id", req.IDs, repo.EqualOPEqAny),
        repo.QueryWithEqual("file_type", model.FileTypeFolder, repo.EqualOPNE),
        repo.QueryWithEqual("rag_id", "", repo.EqualOPNE))
    if err != nil {
        return err
    }

    // 2. 调用 RAG 引擎重新索引
    return d.repoDoc.BatchProcess(ctx, 100, func(docs []*model.KBDocument) error {
        for _, doc := range docs {
            err := d.rag.ReindexDocument(ctx, d.repoDataset.GetBackendID(ctx), doc.RagID)
            if err != nil {
                e := d.repoDoc.Update(ctx, map[string]any{
                    "status":  model.DocStatusApplyFailed,
                    "message": err.Error(),
                }, repo.QueryWithEqual("id", doc.ID))
                if e != nil {
                    d.logger.WithContext(ctx).WithErr(e).With("doc_id", doc.ID).Warn("reindex document failed")
                }
                continue
            }
        }
        return nil
    }, /* ... */)
}
```

## 7.6 异常处理

### 7.6.1 导出失败

导出失败时，记录错误信息到 `Message` 字段：

```go
status = model.DocStatusExportFailed
msg = err.Error()
```

### 7.6.2 RAG 索引失败

RAG 索引失败时，截断错误信息（最多 200 字符）：

```go
if len(data.Message) > 200 {
    data.Message = data.Message[:200]
}
updateM["message"] = data.Message
```

### 7.6.3 状态不一致防护

更新状态时，使用 `status[0]` 作为前置条件，防止并发冲突：

```go
err := r.repoDoc.Update(ctx, updateM, 
    repo.QueryWithEqual("rag_id", data.ID), 
    repo.QueryWithEqual("status", status[0]))  // ← 只有当前状态匹配才更新
```

## 7.7 状态统计

后台管理界面可以查看各状态的文档数量：

```go
// 摘自 svc/kb_docment.go:316-325
err = d.repoDoc.Count(ctx, &res.Total,
    repo.QueryWithEqual("kb_id", kbID),
    repo.QueryWithILike("title", req.Title),
    repo.QueryWithEqual("file_type", req.FileType),
    repo.QueryWithEqual("doc_type", docType),
    repo.QueryWithEqual("status", req.Status),
)
```

## 小结

- **9 种状态** 构成完整的文档生命周期
- **异步驱动**：状态流转通过 NATS 消息队列触发
- **状态防护**：更新时校验前置状态，防止并发冲突
- **错误追踪**：`Message` 字段记录失败原因
- **重新索引**：支持手动触发 RAG 重新索引
