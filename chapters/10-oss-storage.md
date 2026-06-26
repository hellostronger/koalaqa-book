# 第 10 章 · OSS 与文件存储

> KoalaQA 使用 MinIO/S3 兼容的对象存储服务存储文档的 Markdown 内容。本章解析 OSS 客户端的设计与文件存储策略。

## 10.1 OSS 客户端接口

```go
// 摘自 pkg/oss/（推断）
type Client interface {
    // Upload 上传文件
    Upload(ctx context.Context, path string, reader io.Reader, opts ...UploadOpt) (string, error)
    
    // Sign 生成签名 URL
    Sign(ctx context.Context, path string, opts ...SignOpt) (string, error)
    
    // Delete 删除文件
    Delete(ctx context.Context, path string) error
}
```

## 10.2 上传选项

```go
// 摘自 pkg/oss/（推断）
type UploadOpt struct {
    Bucket   string  // 存储桶名称
    Ext      string  // 文件扩展名
    FileSize int     // 文件大小
    Public   bool    // 是否公开访问
    LimitSize bool   // 是否限制大小
}

func WithBucket(bucket string) UploadOpt {
    return func(o *UploadOpt) {
        o.Bucket = bucket
    }
}

func WithExt(ext string) UploadOpt {
    return func(o *UploadOpt) {
        o.Ext = ext
    }
}

func WithFileSize(size int) UploadOpt {
    return func(o *UploadOpt) {
        o.FileSize = size
    }
}

func WithPublic() UploadOpt {
    return func(o *UploadOpt) {
        o.Public = true
    }
}
```

## 10.3 文档存储策略

KoalaQA 的文档存储分为两类：

### 10.3.1 知识库文档

知识库文档的 Markdown 内容存储在 OSS：

```go
// 摘自 svc/kb_docment.go:385-394
docPath := fmt.Sprintf("docs/%s.md", uuid.NewString())

ossPath, err := d.oc.Upload(ctx, docPath, strings.NewReader(disc.Content),
    oss.WithBucket("anydoc"),
    oss.WithExt(path.Ext(docPath)),
    oss.WithFileSize(len(disc.Content)),
)
if err != nil {
    return err
}

doc := model.KBDocument{
    // ...
    Markdown: []byte(util.TrimFirstDir(ossPath)),  // ← 存储 OSS 路径
    // ...
}
```

存储路径格式：`anydoc/docs/{uuid}.md`

### 10.3.2 用户上传附件

用户上传的图片/附件存储在 OSS：

```go
// 摘自 svc/kb_docment.go:611-624
func (d *KBDocument) UploadFile(ctx context.Context, kbID uint, req UploadFileReq) (string, error) {
    f, err := req.File.Open()
    if err != nil {
        return "", err
    }
    defer f.Close()

    return d.oc.Upload(ctx, d.ossDir(kbID), f,
        oss.WithExt(filepath.Ext(req.File.Filename)),
        oss.WithFileSize(int(req.File.Size)),
        oss.WithLimitSize(),  // ← 限制文件大小
        oss.WithPublic(),     // ← 公开访问
    )
}

func (d *KBDocument) ossDir(kbID uint) string {
    return fmt.Sprintf("assets/kb/%d/question", kbID)
}
```

存储路径格式：`anydoc/assets/kb/{kb_id}/question/{filename}`

## 10.4 签名访问

私有文件需要签名 URL 才能访问：

```go
// 摘自 svc/kb_docment.go:551-561
case model.DocTypeDocument, model.DocTypeWeb:
    publicAddress, err := d.svcPublicAddr.Get(ctx)
    if err != nil {
        return nil, err
    }

    markdownPath, err := d.oc.Sign(ctx, doc.Markdown, 
        oss.WithBucket("anydoc"), 
        oss.WithSignURL(publicAddress.Address))
    if err != nil {
        return nil, err
    }

    doc.Markdown = markdownPath  // ← 替换为签名 URL
```

签名 URL 包含临时访问凭证，过期后需要重新签名。

## 10.5 图片处理

Anydoc 适配器在导入文档时，会自动处理图片：

```
[原始文档]
    ↓
[提取图片链接]
    ↓
[下载图片] → [上传 OSS]
    ↓
[替换为 OSS URL]
    ↓
[转换为 Markdown]
```

示例：

```markdown
# 原始文档（飞书）
![示意图](https://internal.feishu.cn/images/xxx.png)

# 转换后
![示意图](https://koalaqa.example.com/anydoc/docs/xxx/images/yyy.png)
```

## 10.6 资源删除

删除文档时，需要同步删除 OSS 上的资源：

```go
// 摘自 svc/kb_docment.go:500-539
func (d *KBDocument) Delete(ctx context.Context, kbID uint, docID uint) error {
    var doc model.KBDocument
    err := d.repoDoc.GetByID(ctx, &doc, kbID, docID)
    if err != nil {
        return err
    }
    
    err = d.repoDoc.Delete(ctx,
        repo.QueryWithEqual("kb_id", kbID),
        repo.QueryWithEqual("id", docID),
    )
    if err != nil {
        return err
    }

    if doc.DocType != model.DocTypeQuestion {
        if len(doc.Markdown) > 0 {
            if err := d.anydoc.DeleteResources(ctx, string(doc.Markdown)); err != nil {
                d.logger.WithErr(err).Error("failed to delete resources")
            }
        }
        if len(doc.JSON) > 0 {
            if err := d.anydoc.DeleteResources(ctx, string(doc.JSON)); err != nil {
                d.logger.WithErr(err).Error("failed to delete resources")
            }
        }
    }

    if doc.RagId != "" {
        if err := d.pub.Publish(ctx, topic.TopicKBDocumentRag, topic.MsgKBDocument{
            OP:    topic.OPDelete,
            KBID:  kbID,
            DocID: docID,
            RagId: doc.RagId,
        }); err != nil {
            return err
        }
    }

    return nil
}
```

## 10.7 存储桶规划

KoalaQA 使用两个存储桶：

| 存储桶 | 用途 | 访问权限 |
|--------|------|---------|
| `anydoc` | 知识库文档、导入的网页 | 私有（需签名） |
| `public` | 用户上传的附件、图片 | 公开（直接访问） |

## 10.8 文件大小限制

```go
// 摘自 pkg/oss/（推断）
const MaxFileSize = 50 * 1024 * 1024  // 50MB

func WithLimitSize() UploadOpt {
    return func(o *UploadOpt) {
        if o.FileSize > MaxFileSize {
            // 返回错误
        }
    }
}
```

## 10.9 下载工具函数

```go
// 摘自 pkg/oss/（推断）
func Download(ctx context.Context, url string, opts ...DownloadOpt) (io.ReadCloser, error) {
    // 从 OSS 下载文件
}
```

在 RAG 索引时使用：

```go
// 摘自 sub/kb_document.go:98-111
case model.DocTypeDocument, model.DocTypeSpace, model.DocTypeWeb:
    url := string(doc.Markdown)
    r, err := oss.Download(ctx, url, oss.WithBucket("anydoc"))
    if err != nil {
        logger.With("url", url).WithErr(err).Error("download markdown failed")
        errMsg = err.Error()
        return nil
    }
    defer r.Close()
    raw, err := io.ReadAll(r)
    if err != nil {
        logger.With("url", url).WithErr(err).Error("read markdown failed")
        errMsg = err.Error()
        return nil
    }
    content = string(raw)
```

## 小结

- **OSS 存储** 用于存储文档的 Markdown 内容和用户附件
- **签名访问** 私有文件需要签名 URL
- **图片处理** Anydoc 自动下载图片并上传 OSS
- **存储桶规划**：`anydoc`（私有）+ `public`（公开）
- **文件大小限制**：默认 50MB
- **资源删除**：删除文档时同步清理 OSS 资源
