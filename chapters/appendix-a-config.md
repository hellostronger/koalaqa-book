# 附录 A · 配置参考手册

> KoalaQA 的配置项分为 RAG、LLM、OSS、MQ、DB 几大类。本附录列出所有关键配置项。

## A.1 RAG 配置

```go
// 摘自 pkg/config/config.go（推断）
type Rag struct {
    BaseURL string  // RAG 引擎地址（如 https://rag.example.com）
    APIKey  string  // RAG API Key
    DEBUG   bool    // 调试模式（无法回答时输出原因）
}
```

| 配置项 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| BaseURL | string | - | RAG 引擎地址 |
| APIKey | string | - | RAG API Key |
| DEBUG | bool | false | 调试模式 |

## A.2 LLM 模型配置

```go
// 摘自 model/llm.go（推断）
type LLM struct {
    Base
    RagID      string     // RAG 引擎中的模型 ID
    Model      string     // 模型名称（如 gpt-4o）
    ShowName   string     // 显示名称
    Provider   string     // 提供商（OpenAI/Azure/...）
    BaseURL    string     // API 地址
    APIKey     string     // API Key
    APIHeader  string     // 自定义请求头
    APIVersion string     // API 版本
    Type       LLMType    // 模型类型（Chat/Embedding）
    IsActive   bool       // 是否激活
    Status     LLMStatus  // 模型状态
    Message    string     // 错误信息
    Parameters JSONB      // 额外参数
}
```

## A.3 Bot 配置

```go
// 摘自 model/bot.go:13-21
type BotInfo struct {
    Avatar           string  // 头像
    Name             string  // 机器人名称
    UnknownPrompt    string  // 无法回答时的提示语
    AnswerRef        bool    // 是否显示引用来源
    KeywordsEnable   bool    // 是否启用关键词过滤
    Keywords         string  // 逗号分隔的关键词列表
    GeneralKnowledge bool    // 是否允许使用常识
}
```

| 配置项 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| Name | string | - | 机器人显示名称 |
| UnknownPrompt | string | "无法回答问题" | 无法回答时的提示 |
| AnswerRef | bool | false | 是否显示引用来源 |
| KeywordsEnable | bool | false | 是否启用 AC 自动机过滤 |
| Keywords | string | "" | 敏感关键词（逗号分隔） |
| GeneralKnowledge | bool | false | 知识库不足时是否用常识补充 |

## A.4 GeneralKnowledge 模式对比

| 模式 | Prompt 行为 | 适用场景 |
|------|------------|---------|
| 关闭 | 仅使用知识库，禁止推测 | 严格知识边界的企业客服 |
| 开启 | 知识库优先，常识补充 | 通用客服 + 基础问答 |

## A.5 客服渠道配置

```go
// 摘自 model/system.go（推断）
type SystemChatConfig struct {
    ClientID     string  // 应用 ID
    ClientSecret string  // 应用密钥
    CorpID       string  // 企业 ID（企微/钉钉）
    Token        string  // 验证 Token
    AESKey       string  // 加密密钥
    TemplateID   string  // 消息模板 ID（钉钉）
}
```

## A.6 RAG 检索参数

```go
// 摘自 pkg/rag/rag.go:9-18
type QueryRecordsReq struct {
    DatasetID           string   // 数据集 ID
    Query               string   // 查询文本
    TopK                int      // 返回结果数（默认 10）
    Metadata            Metadata // Metadata 过滤条件
    Tags                []string // 标签过滤
    SimilarityThreshold float64  // 相似度阈值
    MaxChunksPerDoc     int      // 每文档最大 chunk 数
    Histories           []string // 聊天历史
}
```

## 小结

- **RAG 配置**：BaseURL + APIKey + DEBUG
- **Bot 配置**：关键词过滤 + 常识开关 + 引用来源
- **LLM 配置**：支持多模型、多提供商
- **客服渠道**：企微/钉钉各自的认证配置
