import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'KoalaQA 源码解析',
  description: 'AI 驱动的智能售后问答平台深度剖析 — 重点解析知识库处理与客服准确率提升策略',
  lang: 'zh-CN',
  lastUpdated: true,

  head: [
    ['meta', { name: 'theme-color', content: '#46a342' }],
    ['link', { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' }],
  ],

  themeConfig: {
    logo: '/logo.svg',
    siteTitle: 'KoalaQA 源码解析',

    nav: [
      { text: '开始阅读', link: '/chapters/01-what-is-koalaqa' },
      { text: '目录', link: '/contents' },
      { text: '准确率专题', link: '/chapters/11-retrieval-pipeline' },
      {
        text: '相关链接',
        items: [
          { text: 'GitHub 仓库', link: 'https://github.com/chaitin/KoalaQA' },
          { text: '产品文档', link: 'https://koalaqa.docs.baizhi.cloud/welcome' },
          { text: '问答论坛', link: 'https://bbs.baizhi.cloud/' },
        ]
      }
    ],

    sidebar: [
      {
        text: 'Part 1 · 宏观认知',
        items: [
          { text: '第 1 章 · KoalaQA 是什么', link: '/chapters/01-what-is-koalaqa' },
          { text: '第 2 章 · 仓库结构全景', link: '/chapters/02-repo-overview' },
          { text: '第 3 章 · 技术栈与架构设计', link: '/chapters/03-architecture' },
          { text: '第 4 章 · 快速上手', link: '/chapters/04-quick-start' },
        ]
      },
      {
        text: 'Part 2 · 知识库基础设施',
        items: [
          { text: '第 5 章 · 知识库数据模型', link: '/chapters/05-kb-data-model' },
          { text: '第 6 章 · 多平台文档接入 (Anydoc)', link: '/chapters/06-anydoc-platform' },
          { text: '第 7 章 · 文档生命周期状态机', link: '/chapters/07-doc-lifecycle' },
          { text: '第 8 章 · RAG 引擎封装', link: '/chapters/08-rag-engine' },
          { text: '第 9 章 · 消息队列与异步编排', link: '/chapters/09-message-queue' },
          { text: '第 10 章 · OSS 与文件存储', link: '/chapters/10-oss-storage' },
        ]
      },
      {
        text: 'Part 3 · 准确率提升核心（重点）',
        items: [
          { text: '第 11 章 · 智能检索流水线', link: '/chapters/11-retrieval-pipeline' },
          { text: '第 12 章 · Query 改写与上下文增强', link: '/chapters/12-query-rewrite' },
          { text: '第 13 章 · Metadata 分组过滤', link: '/chapters/13-metadata-filter' },
          { text: '第 14 章 · QA 文档优先输出', link: '/chapters/14-qa-priority' },
          { text: '第 15 章 · 三档意图分类', link: '/chapters/15-intent-classification' },
          { text: '第 16 章 · 流式解析与转人工识别', link: '/chapters/16-stream-parse' },
          { text: '第 17 章 · AC 自动机关键词过滤', link: '/chapters/17-ac-automaton' },
          { text: '第 18 章 · 智能分组路由', link: '/chapters/18-group-routing' },
          { text: '第 19 章 · QA 相似性检测与去重', link: '/chapters/19-qa-similarity' },
          { text: '第 20 章 · 无效知识自动发现', link: '/chapters/20-invalid-knowledge' },
        ]
      },
      {
        text: 'Part 4 · Prompt 工程与对话',
        items: [
          { text: '第 21 章 · Prompt 工程全景', link: '/chapters/21-prompt-engineering' },
          { text: '第 22 章 · 客服对话主流程', link: '/chapters/22-customer-service' },
          { text: '第 23 章 · 论坛智能回帖', link: '/chapters/23-discussion-reply' },
          { text: '第 24 章 · 帖子搜索总结', link: '/chapters/24-discussion-summary' },
          { text: '第 25 章 · FIM 续写与文字润色', link: '/chapters/25-completion-polish' },
        ]
      },
      {
        text: 'Part 5 · 论坛与社区',
        items: [
          { text: '第 26 章 · 帖子 RAG 自动索引', link: '/chapters/26-disc-rag' },
          { text: '第 27 章 · 热点问题归纳', link: '/chapters/27-hot-questions' },
          { text: '第 28 章 · AI 洞察系统', link: '/chapters/28-ai-insight' },
          { text: '第 29 章 · 用户积分与等级', link: '/chapters/29-user-points' },
          { text: '第 30 章 · 通知与 Webhook', link: '/chapters/30-notification' },
        ]
      },
      {
        text: 'Part 6 · 客服接入层',
        items: [
          { text: '第 31 章 · 企业微信客服接入', link: '/chapters/31-wecom-chat' },
          { text: '第 32 章 · 钉钉客服接入', link: '/chapters/32-dingtalk-chat' },
          { text: '第 33 章 · Web 插件客服', link: '/chapters/33-web-plugin' },
        ]
      },
      {
        text: '附录',
        items: [
          { text: '附录 A · 配置参考手册', link: '/chapters/appendix-a-config' },
          { text: '附录 B · 准确率提升策略总览', link: '/chapters/appendix-b-accuracy-summary' },
          { text: '附录 C · 术语表', link: '/chapters/appendix-c-glossary' },
        ]
      },
    ],

    socialLinks: [
      { icon: 'github', link: 'https://github.com/chaitin/KoalaQA' }
    ],

    footer: {
      message: '基于 KoalaQA 开源项目分析 · AGPL-3.0 License',
      copyright: 'Copyright © 2026 KoalaQA Book'
    },

    search: {
      provider: 'local',
    },

    editLink: {
      pattern: 'https://github.com/chaitin/KoalaQA/edit/main/:path',
      text: '在 GitHub 上编辑此页'
    }
  }
})
