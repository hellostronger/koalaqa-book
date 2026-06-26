# 第 13 章 · Metadata 分组过滤

> KoalaQA 支持将知识库文档按分组管理，检索时通过 Metadata 过滤实现精准召回。本章解析分组过滤的设计与实现。

## 13.1 分组机制

KoalaQA 的分组体系分为三层：

```
组织(Org)
└── 板块(Forum)
    └── 分组(Group)
        └── 分组项(GroupItem)
```

每个知识库文档可以关联一个或多个 `GroupItem`：

```go
// 摘自 model/kb_document.go:105
GroupIDs Int64Array `json:"group_ids" gorm:"column:group_ids;type:bigint[]"`
```

## 13.2 Metadata 构建

检索时，将分组 ID 转换为 Metadata 过滤条件：

```go
// 摘自 model/kb_document.go:127-163
func (d *KBDocument) Metadata() KBDocMetadata {
    return KBDocMetadata{
        DocType:  d.DocType,
        Platform: d.Platform,
        FileType: d.FileType,
        GroupIDs: d.GroupIDs,
    }
}

func (d KBDocMetadata) Map() map[string]any {
    result := make(map[string]any)

    if d.DocType != DocTypeUnknown {
        result["doc_type"] = d.DocType
    }
    if d.FileType != FileTypeUnknown {
        result["file_type"] = d.FileType
    }
    if d.Platform != platform.PlatformUnknown {
        result["platform"] = d.Platform
    }
    if len(d.GroupIDs) > 0 {
        result["group_ids"] = d.GroupIDs  // ← 分组 ID 数组
    }

    return result
}
```

## 13.3 检索时的过滤

```go
// 摘自 svc/llm.go:611-622
rewrittenQuery, records, err := l.rag.QueryRecords(ctx, rag.QueryRecordsReq{
    DatasetID: l.dataset.GetBackendID(ctx),
    Query:     query,
    Metadata:  metadata,  // ← 包含 GroupIDs 的过滤条件
    Histories: histories,
})
```

RAG 引擎会将 `group_ids` 作为过滤条件，只返回匹配分组的文档。

## 13.4 智能分组路由

当用户没有手动选择分组时，KoalaQA 会自动检测：

```go
// 摘自 svc/discussion.go:2260-2282
if len(groups) == 0 {
    err = wrapSteam.RecvOne(llm.AskSessionStreamItem{
        Type:    "thinking",
        Content: "thinking",
    }, false)
    // ...
    autoGroups, err := d.detectAskGroups(ctx, uid, req.Question)
    if err == nil {
        logger.With("groups", autoGroups).Info("detect ask groups")
        groups = autoGroups
    }
    err = wrapSteam.RecvOne(llm.AskSessionStreamItem{
        Type:    "searching",
        Content: "searching",
    }, false)
    // ...
}
```

`detectAskGroups` 使用 LLM 自动判断问题属于哪个分组。

## 13.5 动态更新 Metadata

当管理员修改文档的分组时，会同步更新 RAG 的 Metadata：

```go
// 摘自 svc/kb_docment.go:1379-1401
func (d *KBDocument) UpdateGroupIDs(ctx context.Context, req UpdateGroupIDsReq) error {
    if len(req.GroupIDs) > 0 {
        err := d.repoGroupItem.FilterIDs(ctx, &req.GroupIDs)
        if err != nil {
            return err
        }
    }

    // 更新数据库
    err := d.repoDoc.UpdateSpaceFolderGroupIDs(ctx, req.IDs, req.GroupIDs)
    if err != nil {
        return err
    }

    // 发布消息，触发 RAG Metadata 更新
    err = d.pub.Publish(ctx, topic.TopicDocMetadata, topic.MsgDocMetadata{
        Type: req.Type,
        IDs:  req.IDs,
    })
    if err != nil {
        return err
    }

    return nil
}
```

## 13.6 分组过滤的准确率价值

| 场景 | 无分组过滤 | 有分组过滤 |
|------|-----------|-----------|
| 企业有 3 个产品线 | 可能召回其他产品的文档 | 只召回当前产品的文档 |
| 多租户场景 | 可能泄露其他租户的知识 | 严格隔离 |
| 权限管理 | 无法控制知识可见范围 | 按角色/部门精准控制 |

## 13.7 用户分组关联

用户也关联了分组，检索时自动匹配：

```go
// 摘自 svc/discussion.go:2200-2212
var groups []model.GroupItemInfo
if len(req.GroupIDs) > 0 {
    groupIDs, err := d.in.UserRepo.UserGroupIDs(ctx, uid)
    if err != nil {
        return nil, err
    }
    err = d.in.GroupItemRepo.List(ctx, &groups,
        repo.QueryWithEqual("group_id", groupIDs, repo.EqualOPEqAny),
        repo.QueryWithEqual("id", req.GroupIDs, repo.EqualOPEqAny),
    )
    // ...
}
```

## 小结

- **三层分组体系**：Org → Forum → Group → GroupItem
- **Metadata 过滤**：RAG 检索时按 GroupIDs 精准召回
- **智能路由**：LLM 自动判断问题所属分组
- **动态更新**：修改分组后自动同步 RAG Metadata
- **权限隔离**：不同用户看到不同范围的知识
