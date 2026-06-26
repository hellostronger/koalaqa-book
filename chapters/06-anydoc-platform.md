# 第 6 章 · 多平台文档接入 (Anydoc)

> KoalaQA 支持从飞书、钉钉、语雀、PandaWiki、URL、Sitemap 等多个平台自动同步文档。本章解析 Anydoc 适配层的设计与实现。

## 6.1 Anydoc 架构

Anydoc 是 KoalaQA 的文档适配层，负责将不同平台的文档统一转换为 Markdown 格式：

```
┌──────────────────────────────────────────────────────────┐
│                    Anydoc 适配层                          │
├──────────────────────────────────────────────────────────┤
│  pkg/anydoc/anydoc.go         # 核心接口 + 通用逻辑      │
│  pkg/anydoc/platform/                                      │
│    ├── feishu.go               # 飞书文档适配              │
│    ├── dingtalk.go             # 钉钉文档适配              │
│    ├── yuque.go                # 语雀文档适配              │
│    ├── pandawiki.go            # PandaWiki 适配            │
│    ├── url.go                  # URL 爬取                  │
│    ├── sitemap.go              # Sitemap 批量爬取          │
│    └── file.go                 # 本地文件上传              │
└──────────────────────────────────────────────────────────┘
```

## 6.2 核心接口

```go
// 摘自 pkg/anydoc/anydoc.go（推断）
type Anydoc interface {
    // AuthURL 生成 OAuth 授权链接
    AuthURL(ctx context.Context, platform platform.PlatformType, req AuthURLReq) (string, error)
    
    // UserInfo 获取用户信息
    UserInfo(ctx context.Context, platform platform.PlatformType, req UserInfoReq) (*UserInfoRes, error)
    
    // List 列出平台上的文档
    List(ctx context.Context, platform platform.PlatformType, opts ...ListOptFunc) (*ListRes, error)
    
    // Export 导出文档为 Markdown
    Export(ctx context.Context, platform platform.PlatformType, uuid, docID string, opts ...ExportFunc) (string, error)
    
    // DeleteResources 删除 OSS 上的资源
    DeleteResources(ctx context.Context, paths ...string) error
}
```

## 6.3 平台适配器实现

### 6.3.1 飞书适配器

飞书是 KoalaQA 最复杂的适配器，支持文档、知识库、多维表格等多种类型：

```go
// 摘自 pkg/anydoc/platform/feishu.go（推断）
type FeishuPlatform struct {
    // OAuth 配置
    AppID     string
    AppSecret string
    
    // Token 管理
    AccessToken  string
    RefreshToken string
}

func (f *FeishuPlatform) List(ctx context.Context, opts ...ListOptFunc) (*ListRes, error) {
    // 1. 调用飞书 Open API 获取文档列表
    // 2. 递归遍历文件夹树
    // 3. 构建 tree.Node[ListDoc] 结构
}

func (f *FeishuPlatform) Export(ctx context.Context, uuid, docID string, opts ...ExportFunc) (string, error) {
    // 1. 调用飞书导出 API（docx → markdown）
    // 2. 下载图片并上传到 OSS
    // 3. 替换图片链接为 OSS URL
    // 4. 返回 OSS 路径
}
```

### 6.3.2 URL 爬取

URL 适配器通过爬虫抓取网页内容：

```go
// 摘自 pkg/anydoc/platform/url.go（推断）
type URLPlatform struct{}

func (u *URLPlatform) List(ctx context.Context, opts ...ListOptFunc) (*ListRes, error) {
    // 1. 解析 URL
    // 2. 使用 headless browser 渲染页面
    // 3. 提取标题、正文、图片
    // 4. 转换为 Markdown
}
```

### 6.3.3 Sitemap 批量爬取

Sitemap 适配器支持批量导入整个网站：

```go
// 摘自 pkg/anydoc/platform/sitemap.go（推断）
type SitemapPlatform struct{}

func (s *SitemapPlatform) List(ctx context.Context, opts ...ListOptFunc) (*ListRes, error) {
    // 1. 解析 sitemap.xml
    // 2. 提取所有 URL
    // 3. 并发爬取每个 URL
    // 4. 构建文档树
}
```

## 6.4 文档列表结构

Anydoc 使用树形结构表示文档列表：

```go
// 摘自 pkg/anydoc/anydoc.go:102-115
type ListRes struct {
    UUID string              `json:"uuid"`
    Docs *tree.Node[ListDoc] `json:"docs"`
}

type ListDoc struct {
    ID        string `json:"id"`
    File      bool   `json:"file"`        // true=文件，false=文件夹
    FileType  string `json:"file_type"`
    Title     string `json:"title"`
    Summary   string `json:"summary"`
    UpdatedAt int64  `json:"updated_at"`
    Error     string `json:"error"`
}
```

`tree.Node` 是泛型树节点，支持递归遍历：

```go
// 摘自 pkg/tree/node.go（推断）
type Node[T any] struct {
    Value    T
    Children []*Node[T]
}

func (n *Node[T]) Range(val T, fn func(parent, value T) error) error {
    // 递归遍历树
}
```

## 6.5 导出流程

文档导出的完整流程：

```
[用户点击导入]
    ↓
svc/kb_docment.go:SpaceExport()
    ↓
anydoc.Export()
    ├→ 调用平台 API 获取文档内容
    ├→ 转换为 Markdown
    ├→ 下载图片 → 上传 OSS
    └→ 返回 OSS 路径
    ↓
sub/anydoc_task.go（异步）
    ├→ 创建 KBDocument 记录
    ├→ 发布 TopicKBDocumentRag 消息
    └→ 触发 RAG 索引
```

## 6.6 增量更新

知识空间支持增量更新，只处理变更的文档：

```go
// 摘自 sub/kb_space.go:394-412
if msg.UpdateType == topic.KBSpaceUpdateTypeIncr && doc.UpdatedAt > 0 && doc.UpdatedAt < dbDoc.exportAt {
    m := map[string]any{
        "updated_at": gorm.Expr("updated_at"),
        "status":     model.DocStatusApplySuccess,
    }

    if dbDoc.parentID != parentID {
        m["parent_id"] = parentID
    }

    err = k.repoDoc.Update(ctx, m, repo.QueryWithEqual("id", dbDoc.id))
    if err != nil {
        logger.WithErr(err).With("doc_id", doc.ID).Warn("update parent_id failed")
        return err
    }

    logger.With("doc_id", doc.ID).With("anydoc_updated", doc.UpdatedAt).With("dbdoc_updated", dbDoc.exportAt).Info("incr update ignore doc")
    return nil
}
```

通过比较 `UpdatedAt` 时间戳，跳过未变更的文档，提升同步效率。

## 6.7 平台授权

飞书/钉钉等平台需要 OAuth 授权：

```go
// 摘自 svc/kb_docment.go:69-81
func (d *KBDocument) FeishuAuthURL(ctx context.Context, state string, req FeishuAuthURLReq) (string, error) {
    publicAddr, err := d.svcPublicAddr.Get(ctx)
    if err != nil {
        return "", err
    }

    return d.anydoc.AuthURL(ctx, platform.PlatformFeishu, anydoc.AuthURLReq{
        ClientID:    req.ClientID,
        State:       state,
        RedirectURL: publicAddr.FullURL("/api/admin/kb/document/feishu/callback"),
        Scope:       "drive:export:readonly docs:document:export contact:user.id:readonly docs:document.content:read docx:document:readonly space:document:retrieve wiki:wiki:readonly drive:drive base:app:read bitable:app offline_access",
    })
}
```

授权流程：
1. 生成 OAuth URL → 用户点击授权
2. 回调接口接收 code
3. 换取 access_token + refresh_token
4. 存储到 `PlatformOpt` 字段

## 小结

- **Anydoc 适配层** 统一了 7 种平台的文档接入
- **树形结构** 支持多层级文件夹管理
- **增量更新** 通过时间戳比较，只处理变更文档
- **OAuth 授权** 支持飞书/钉钉等需要认证的平台
- **图片处理** 自动下载图片并上传 OSS，替换为可访问链接
