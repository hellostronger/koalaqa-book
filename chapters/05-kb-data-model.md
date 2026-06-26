# 第 5 章 · 知识库数据模型

> 知识库是 KoalaQA 的核心资产。本章深入解析知识库的数据模型设计，包括 KnowledgeBase、KBDocument、DocStatus 状态机等核心类型。

## 5.1 KnowledgeBase 模型

```go
// 摘自 model/knowledge_base.go:1-12
package model

type KnowledgeBase struct {
    Base

    Name string `gorm:"column:name;type:text"`
    Desc string `gorm:"column:desc;type:text"`
}

func init() {
    registerAutoMigrate(&KnowledgeBase{})
}
```

KnowledgeBase 是最顶层的抽象，代表一个独立的知识库实例。每个知识库包含多个文档。

## 5.2 KBDocument 模型

KBDocument 是知识库的核心实体，代表一个知识文档：

```go
// 摘自 model/kb_document.go:84-107
type KBDocument struct {
    Base

    KBID         uint                  `json:"kb_id" gorm:"column:kb_id;index"`
    RagID        string                `json:"rag_id" gorm:"column:rag_id;index"`
    Platform     platform.PlatformType `json:"platform" gorm:"column:platform"`
    PlatformOpt  JSONB[PlatformOpt]    `json:"platform_opt" gorm:"column:platform_opt;type:jsonb"`
    ExportOpt    JSONB[ExportOpt]      `json:"export_opt" gorm:"column:export_opt;type:jsonb"`
    ExportTaskID string                `json:"export_task_id" gorm:"column:export_task_id;type:text;uniqueIndex;default:null"`
    DocID        string                `json:"doc_id" gorm:"column:doc_id;type:text"`
    Title        string                `json:"title" gorm:"column:title;type:text"`
    Desc         string                `json:"desc" gorm:"column:desc;type:text"`
    Markdown     []byte                `json:"markdown" gorm:"column:markdown;type:bytea"`
    JSON         []byte                `json:"json" gorm:"column:json;type:bytea"`
    FileType     FileType              `json:"file_type" gorm:"column:file_type"`
    DocType      DocType               `json:"doc_type" gorm:"column:doc_type"`
    Status       DocStatus             `json:"status" gorm:"column:status"`
    ParentID     uint                  `json:"parent_id" gorm:"column:parent_id;type:bigint;default:0"`
    RootParentID uint                  `json:"root_parent_id" gorm:"column:root_parent_id;type:bigint;default:0"`
    SimilarID    uint                  `json:"similar_id" gorm:"column:similar_id;type:bigint;default:0"`
    Message      string                `json:"message" gorm:"column:message;type:text"`
    GroupIDs     Int64Array            `json:"group_ids" gorm:"column:group_ids;type:bigint[]"`
    ExportAt     Timestamp             `json:"export_at" gorm:"type:timestamp with time zone"`
}
```

### 5.2.1 关键字段说明

| 字段 | 类型 | 作用 |
|------|------|------|
| `KBID` | uint | 所属知识库 ID |
| `RagID` | string | RAG 引擎中的文档 ID（向量化后的标识） |
| `Platform` | PlatformType | 来源平台（飞书/钉钉/URL/...） |
| `DocID` | string | 平台侧的原始文档 ID |
| `Markdown` | []byte | 文档内容（Markdown 格式） |
| `FileType` | FileType | 文件类型（Markdown/HTML/PDF/...） |
| `DocType` | DocType | 文档类型（Question/Document/Space/Web） |
| `Status` | DocStatus | 处理状态（9 种状态） |
| `ParentID` | uint | 父文档 ID（用于文件夹树） |
| `GroupIDs` | Int64Array | 所属分组（用于 Metadata 过滤） |

## 5.3 DocType 文档类型

```go
// 摘自 model/kb_document.go:26-34
type DocType uint

const (
    DocTypeUnknown DocType = iota
    DocTypeQuestion       // QA 问答对
    DocTypeDocument       // 普通文档
    DocTypeSpace          // 知识空间（飞书/钉钉空间）
    DocTypeWeb            // 网页爬取
)
```

### 5.3.1 DocType 的业务含义

| DocType | 含义 | 用途 |
|---------|------|------|
| `DocTypeQuestion` | QA 问答对 | **优先级最高**，命中时逐字输出 |
| `DocTypeDocument` | 普通文档 | 手动上传的 Markdown/PDF |
| `DocTypeSpace` | 知识空间 | 从飞书/钉钉同步的文档空间 |
| `DocTypeWeb` | 网页 | 从 URL/Sitemap 爬取的网页 |

## 5.4 DocStatus 状态机

文档有 9 种状态，构成复杂的生命周期：

```go
// 摘自 model/kb_document.go:11-24
type DocStatus uint

const (
    DocStatusUnknown DocStatus = iota
    DocStatusApplySuccess      // 应用成功（已入库 RAG）
    DocStatusPendingReview     // 待审核
    DocStatusPendingApply      // 待应用（等待 RAG 处理）
    DocStatusApplyFailed       // 应用失败
    DocStatusAppling           // 应用中（RAG 正在处理）
    DocStatusPendingExport     // 待导出（等待 Anydoc 转换）
    DocStatusExportSuccess     // 导出成功（Anydoc 转换完成）
    DocStatusExportFailed      // 导出失败
    DocStatusPendingExec       // 待执行（队列中）
)
```

### 5.4.1 状态流转图

```
[上传/导入]
    ↓
DocStatusPendingExport  ──→ DocStatusExportFailed
    ↓                            (Anydoc 转换失败)
[Anydoc 转换]
    ↓
DocStatusExportSuccess
    ↓
DocStatusPendingApply   ──→ DocStatusApplyFailed
    ↓                            (RAG 索引失败)
[RAG 索引]
    ↓
DocStatusAppling
    ↓
DocStatusApplySuccess   ✅
```

### 5.4.2 状态更新机制

状态更新通过消息队列异步触发：

```go
// 摘自 sub/rag.go:84-88
var kbDocStatusMap = map[topic.RagDocStatus][2]model.DocStatus{
    topic.RagDocStatusRunning:   {model.DocStatusPendingApply, model.DocStatusAppling},
    topic.RagDocStatusSucceeded: {model.DocStatusAppling, model.DocStatusApplySuccess},
    topic.RagDocStatusFailed:    {model.DocStatusAppling, model.DocStatusApplyFailed},
}
```

RAG 引擎处理完成后，通过 NATS 回调通知 KoalaQA 更新状态。

## 5.5 FileType 文件类型

```go
// 摘自 model/kb_document.go:36-58
type FileType uint

const (
    FileTypeUnknown FileType = iota
    FileTypeMarkdown
    FileTypeHTML
    FileTypeJSON
    FileTypeURL
    FileTypeDOCX
    FileTypeDOC
    FileTypePPTX
    FileTypeXLSX
    FileTypeXLS
    FileTypePDF
    FileTypeImage
    FileTypeCSV
    FileTypeXML
    FileTypeZIP
    FileTypeEPub
    FileTypeFolder  // 文件夹
    FileTypeFile    // 未知文件类型
    FileTypeMax
)
```

支持 **18 种文件类型**，覆盖主流办公文档格式。

## 5.6 Metadata 过滤

KBDocument 支持通过 Metadata 进行精准检索：

```go
// 摘自 model/kb_document.go:136-163
type KBDocMetadata struct {
    DocType  DocType               `json:"doc_type,omitempty"`
    Platform platform.PlatformType `json:"platform,omitempty"`
    FileType FileType              `json:"file_type,omitempty"`
    GroupIDs Int64Array            `json:"group_ids,omitempty"`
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
        result["group_ids"] = d.GroupIDs
    }

    return result
}
```

Metadata 会在 RAG 检索时作为过滤条件，实现**精准召回**。

## 5.7 NodeContentChunk 检索结果

RAG 检索返回的结果单元：

```go
// 摘自 model/node.go:10-16
type NodeContentChunk struct {
    ID         string  `json:"id"`
    KBID       string  `json:"kb_id"`
    DocID      string  `json:"doc_id"`
    Content    string  `json:"content"`
    Similarity float64 `json:"similarity"`
}
```

每个 Chunk 代表一个文本片段，包含相似度分数。

## 5.8 文档树结构

KBDocument 通过 `ParentID` 和 `RootParentID` 构建文档树：

```
KnowledgeBase
└── Space (DocTypeSpace, ParentID=0)
    ├── Folder (FileTypeFolder, ParentID=Space.ID)
    │   ├── Document (FileTypeMarkdown, ParentID=Folder.ID)
    │   └── Document
    └── Folder
        └── Folder
            └── Document
```

这种设计支持**多层级文件夹**管理，类似飞书/钉钉的文档空间。

## 小结

- **KnowledgeBase** 是顶层抽象，包含多个 KBDocument
- **KBDocument** 是核心实体，包含 9 种状态、4 种类型、18 种文件格式
- **DocStatus** 状态机驱动文档从上传到 RAG 索引的完整生命周期
- **Metadata** 支持按 DocType/Platform/GroupIDs 精准过滤
- **文档树** 通过 ParentID/RootParentID 实现多层级管理
