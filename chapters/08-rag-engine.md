# 第 8 章 · RAG 引擎封装

> KoalaQA 通过 `pkg/rag` 包封装 RAG 引擎，当前基于 raglite SDK 实现。本章解析 RAG 引擎的接口设计与实现细节。

## 8.1 RAG Service 接口

```go
// 摘自 pkg/rag/rag.go:42-57
type Service interface {
    // Dataset 管理
    CreateDataset(ctx context.Context) (string, error)
    UpdateDataset(ctx context.Context, datasetID string, req UpdateDatasetReq) error
    DeleteDataset(ctx context.Context, datasetID string) error
    DatasetProcessFinish(ctx context.Context, datasetID string) (bool, error)
    
    // Document 管理
    UpsertRecords(ctx context.Context, req UpsertRecordsReq) (string, error)
    QueryRecords(ctx context.Context, req QueryRecordsReq) (string, []*model.NodeContentChunk, error)
    DeleteRecords(ctx context.Context, datasetID string, docIDs []string) error
    UpdateDocumentMetadata(ctx context.Context, datasetID string, docID string, metadata Metadata) error
    ReindexDocument(ctx context.Context, datasetID string, docID string) error
    
    // Model 管理
    GetModelList(ctx context.Context) ([]*model.LLM, error)
    AddModel(ctx context.Context, model *model.LLM) (string, error)
    UpdateModel(ctx context.Context, model *model.LLM) error
    DeleteModel(ctx context.Context, model *model.LLM) error
}
```

接口分为三组：
- **Dataset 管理**：创建/更新/删除知识库
- **Document 管理**：上传/查询/删除/重新索引文档
- **Model 管理**：管理 Embedding 模型

## 8.2 CTRag 实现

当前唯一实现是 `CTRag`，基于 raglite-go-sdk：

```go
// 摘自 pkg/rag/ct.go:16-38
type CTRag struct {
    logger *glog.Logger
    client *raglite.Client
}

func NewCTRag(cfg config.Config) (Service, error) {
    c := &CTRag{
        logger: glog.Module("rag"),
    }
    if err := c.Init(cfg.RAG); err != nil {
        return nil, err
    }
    return c, nil
}

func (c *CTRag) Init(cfg config.Rag) error {
    client, err := raglite.NewClient(cfg.BaseURL, raglite.WithAPIKey(cfg.APIKey))
    if err != nil {
        return err
    }
    c.client = client
    return nil
}
```

## 8.3 Document 上传

```go
// 摘自 pkg/rag/ct.go:69-93
func (c *CTRag) UpsertRecords(ctx context.Context, req UpsertRecordsReq) (string, error) {
    logger := c.logger.WithContext(ctx).With("dataset_id", req.DatasetID).With("rag_id", req.DocumentID)
    logger.Debug("upsert records")
    
    var metadata map[string]any
    if req.Metadata != nil {
        metadata = req.Metadata.Map()
    }
    
    data := &raglite.UploadDocumentRequest{
        DatasetID:        req.DatasetID,
        DocumentID:       req.DocumentID,
        Title:            req.Title,
        File:             strings.NewReader(req.Content),  // ← Markdown 内容
        Filename:         fmt.Sprintf("%s.md", uuid.NewString()),
        Metadata:         metadata,
        Tags:             req.Tags,
        ExtractKeywords:  req.ExtractKeywords,
        KeywordsOnlyMode: req.KeywordsOnlyMode,  // ← 关键词模式
    }
    
    doc, err := c.client.Documents.Upload(ctx, data)
    if err != nil {
        return "", err
    }
    
    logger.With("doc_id", doc.DocumentID).Debug("upload document success")
    return doc.DocumentID, nil
}
```

### 8.3.1 KeywordsOnlyMode

这是一个关键特性，用于**双次索引**策略：

```go
// 摘自 sub/disc_rag.go:106-116
_, err = d.rag.UpsertRecords(ctx, rag.UpsertRecordsReq{
    DatasetID:        forum.DatasetID,
    DocumentID:       ragID,
    Content:          noCommRes.Content,
    Metadata:         disc.Metadata(),
    KeywordsOnlyMode: true,  // ← 仅提取关键词
})
```

当 `KeywordsOnlyMode: true` 时，RAG 引擎只提取关键词用于检索，不存储完整内容，提升检索精准度。

## 8.4 Document 查询

```go
// 摘自 pkg/rag/ct.go:95-143
func (c *CTRag) QueryRecords(ctx context.Context, req QueryRecordsReq) (string, []*model.NodeContentChunk, error) {
    if req.TopK == 0 {
        req.TopK = 10  // 默认返回 10 个结果
    }

    var metadata map[string]any
    if req.Metadata != nil {
        metadata = req.Metadata.Map()
    }

    chatHistory := make([]raglite.ChatMessage, len(req.Histories))
    for i := range req.Histories {
        chatHistory[i] = raglite.ChatMessage{
            Role:    string(schema.User),
            Content: req.Histories[i],
        }
    }

    res, err := c.client.Search.Retrieve(ctx, &raglite.RetrieveRequest{
        DatasetID:           req.DatasetID,
        Query:               req.Query,
        TopK:                req.TopK,
        Metadata:            metadata,  // ← Metadata 过滤
        Tags:                req.Tags,
        SimilarityThreshold: req.SimilarityThreshold,  // ← 相似度阈值
        MaxChunksPerDoc:     req.MaxChunksPerDoc,  // ← 每文档最大 chunk 数
        ChatHistory:         chatHistory,  // ← 聊天历史（用于 Query 改写）
    })
    if err != nil {
        return "", nil, err
    }
    
    nodes := make([]*model.NodeContentChunk, 0, len(res.Results))
    for _, chunk := range res.Results {
        nodes = append(nodes, &model.NodeContentChunk{
            ID:         chunk.ChunkID,
            Content:    chunk.Content,
            DocID:      chunk.DocumentID,
            Similarity: chunk.Score,
        })
    }
    
    c.logger.WithContext(ctx).
        With("dataset_id", req.DatasetID).
        With("query", req.Query).
        With("tags", req.Tags).
        With("nodes_len", len(nodes)).
        Debug("query records success")

    return res.Query, nodes, nil  // ← 返回改写后的 Query + 检索结果
}
```

### 8.4.1 关键参数

| 参数 | 类型 | 作用 |
|------|------|------|
| `TopK` | int | 返回结果数量（默认 10） |
| `Metadata` | map | Metadata 过滤条件 |
| `SimilarityThreshold` | float64 | 相似度阈值（过滤低分结果） |
| `MaxChunksPerDoc` | int | 每文档最大 chunk 数 |
| `ChatHistory` | []ChatMessage | 聊天历史（用于 Query 改写） |

### 8.4.2 Query 改写

RAG 引擎会根据 `ChatHistory` 自动改写 Query：

```go
return res.Query, nodes, nil  // ← res.Query 是改写后的 Query
```

这个改写的 Query 会传递给 LLM，帮助 LLM 理解用户的真实意图。

## 8.5 Document 重新索引

```go
// 摘自 pkg/rag/ct.go:176-184
func (c *CTRag) ReindexDocument(ctx context.Context, datasetID string, docID string) error {
    _, err := c.client.Documents.Reindex(ctx, datasetID, docID)
    if err != nil {
        return err
    }

    c.logger.WithContext(ctx).With("dataset_id", datasetID).With("doc_id", docID).Debug("reindex rag document")
    return nil
}
```

重新索引会触发 RAG 引擎重新分块、向量化文档。

## 8.6 Model 管理

RAG 引擎需要 Embedding 模型来向量化文档：

```go
// 摘自 pkg/rag/ct.go:205-227
func (c *CTRag) AddModel(ctx context.Context, model *model.LLM) (string, error) {
    modelConfig, err := c.client.Models.Create(ctx, &raglite.CreateModelRequest{
        Name:        model.Model,
        Description: model.ShowName,
        Provider:    model.Provider,
        ModelName:   model.Model,
        ModelType:   string(model.Type),
        Config: raglite.AIModelConfig{
            APIBase:         model.BaseURL,
            APIKey:          model.APIKey,
            APIHeader:       model.APIHeader,
            APIVersion:      model.APIVersion,
            MaxTokens:       raglite.Ptr(8192),
            ExtraParameters: model.Parameters.Map(),
        },
        IsDefault: true,
    })
    if err != nil {
        return "", err
    }
    c.logger.WithContext(ctx).With("model_id", modelConfig.ID).Debug("create model success")
    return modelConfig.ID, nil
}
```

支持的 Embedding 模型：
- OpenAI `text-embedding-3-small`
- Azure OpenAI
- 自定义模型（兼容 OpenAI API）

## 8.7 Dataset 处理状态

```go
// 摘自 pkg/rag/ct.go:51-58
func (c *CTRag) DatasetProcessFinish(ctx context.Context, datasetID string) (bool, error) {
    stats, err := c.client.Datasets.GetStats(ctx, datasetID)
    if err != nil {
        return false, err
    }

    return stats.PendingDocs+stats.ProcessingDocs == 0, nil
}
```

通过检查 `PendingDocs` 和 `ProcessingDocs` 判断是否处理完成。

## 8.8 Metadata 更新

支持动态更新文档的 Metadata（如分组信息）：

```go
// 摘自 pkg/rag/ct.go:164-174
func (c *CTRag) UpdateDocumentMetadata(ctx context.Context, datasetID string, docID string, metadata Metadata) error {
    if _, err := c.client.Documents.Update(ctx, &raglite.UpdateDocumentRequest{
        DatasetID:  datasetID,
        DocumentID: docID,
        Metadata:   metadata.Map(),
    }); err != nil {
        return err
    }
    c.logger.WithContext(ctx).With("dataset_id", datasetID).With("doc_id", docID).With("metadata", metadata).Debug("update document group ids success")
    return nil
}
```

这个功能用于**动态调整分组**，更新后下次检索会自动应用新的过滤条件。

## 小结

- **Service 接口** 抽象了 RAG 引擎的核心能力
- **CTRag 实现** 基于 raglite-go-sdk
- **双次索引**：完整索引 + 关键词模式索引
- **Query 改写**：根据聊天历史自动改写 Query
- **Metadata 过滤**：支持按分组/类型精准检索
- **动态更新**：支持更新 Metadata 和重新索引
