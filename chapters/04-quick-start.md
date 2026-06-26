# 第 4 章 · 快速上手

> KoalaQA 支持 Docker 一键部署。本章介绍如何快速搭建 KoalaQA 环境，完成首次配置，体验 AI 客服的核心能力。

## 4.1 环境要求

| 组件 | 最低版本 | 说明 |
|------|---------|------|
| Docker | 20.x+ | 容器化运行环境 |
| Linux 系统 | - | 推荐 Ubuntu 20.04+ |
| root 权限 | - | 安装脚本需要 |

## 4.2 一键安装

```bash
bash -c "$(curl -fsSL https://release.baizhi.cloud/koala-qa/manager.sh)"
```

安装过程持续数分钟，完成后终端输出：

```
SUCCESS  控制台信息:
SUCCESS    访问地址(内网): https://*.*.*.*:443
SUCCESS    访问地址(外网): https://*.*.*.*:443
SUCCESS    用户名: admin
SUCCESS    邮箱: admin@email.com
SUCCESS    密码: **********************
```

## 4.3 首次配置流程

### Step 1: 登录系统

浏览器访问安装输出的地址，使用 `admin@email.com` 和初始密码登录。

### Step 2: 配置 AI 模型

> ⚠️ KoalaQA 由 AI 大模型驱动，**必须先配置 AI 模型**才能正常使用。

在后台管理 → AI 设置中配置：

```
┌─────────────────────────────────────┐
│  AI 模型配置                         │
├─────────────────────────────────────┤
│  Provider:  OpenAI / Azure / 自定义  │
│  API Base:  https://api.openai.com  │
│  API Key:   sk-xxx                   │
│  Model:     gpt-4o / qwen-max / ... │
└─────────────────────────────────────┘
```

需要配置两类模型：
- **Chat 模型**：用于对话生成
- **Embedding 模型**：用于知识库向量化

### Step 3: 导入知识库

在后台 → AI 知识库中导入文档：

1. 创建知识库
2. 选择导入方式（文件上传/URL/飞书/钉钉/...）
3. 等待文档处理完成（状态变为"应用成功"）

### Step 4: 配置客服渠道

在后台 → 客服设置中配置企微/钉钉/Web 插件。

## 4.4 Docker Compose 部署

如果需要更精细的控制，可以使用 `docker-compose.yml`：

```yaml
# 摘自 docker-compose.yml（简化）
services:
  koalaqa:
    image: koalaqa/app:latest
    ports:
      - "443:443"
    depends_on:
      - postgres
      - nats
      - minio
      - raglite

  postgres:
    image: postgres:16
    volumes:
      - pgdata:/var/lib/postgresql/data

  nats:
    image: nats:latest
    command: ["-c", "/deploy/nats.conf"]

  minio:
    image: minio/minio
    command: server /data

  raglite:
    image: koalaqa/raglite:latest
    # RAG 向量引擎
```

## 4.5 源码开发环境

### 4.5.1 后端

```bash
cd backend
go mod tidy
go run cmd/server/main.go
```

### 4.5.2 前端

```bash
cd ui/front
npm install
npm run dev

cd ui/admin
npm install
npm run dev
```

## 4.6 核心配置项

```go
// 摘自 pkg/config/config.go（推断）
type Config struct {
    RAG    Rag    // RAG 引擎配置
    LLM    LLM    // LLM 模型配置
    OSS    OSS    // 对象存储配置
    MQ     MQ     // NATS 消息队列配置
    DB     DB     // 数据库配置
}

type Rag struct {
    BaseURL string  // RAG 引擎地址
    APIKey  string  // RAG API Key
    DEBUG   bool    // 调试模式
}
```

## 4.7 验证安装

### 检查服务状态

```bash
# 检查所有容器
docker ps

# 查看日志
docker logs koalaqa-app-1
```

### 测试 AI 问答

在前台页面打开客服窗口，输入问题测试：

```
用户: 如何配置 AI 模型？
AI:   [流式输出回答]
```

## 小结

- KoalaQA 支持 **Docker 一键安装**，数分钟内完成部署
- 首次使用需要完成 **3 步配置**：AI 模型 → 知识库 → 客服渠道
- 推荐使用 **百智云模型广场** 快速接入 AI 模型
- 源码开发需要分别启动后端（Go）和前端（React）
