# 第 17 章 · AC 自动机关键词过滤

> KoalaQA 实现了增量版 AC 自动机（Aho-Corasick Automaton），用于实时过滤 LLM 输出中的敏感关键词。

## 17.1 为什么需要 AC 自动机

LLM 的输出不可控，可能包含竞品名称、内部代号、敏感信息等。

传统字符串替换的性能问题：N 个关键词 x M 长度文本 = O(N*M)。AC 自动机的复杂度是 O(M)，**与关键词数量无关**。

## 17.2 核心数据结构

```go
// 摘自 pkg/keyword/automaton.go:4-26
type Matcher struct {
    root       *node
    built      bool
    dirty      bool
    generation int
    defaultCur *Cursor
}

type Cursor struct {
    matcher *Matcher
    current *node
    failed  bool
    gen     int
}

type node struct {
    children map[rune]*node  // Trie 子节点
    fail     *node           // 失败指针
    baseLens []int           // 本节点匹配的关键词长度
    wordLens []int           // 包含 fail 链上所有匹配的关键词长度
    depth    int             // 节点深度
}
```

## 17.3 增量匹配的核心价值

传统 AC 自动机需要构建完成后才能匹配。KoalaQA 的实现支持**逐字符增量匹配**：

```go
// 摘自 pkg/keyword/automaton.go:175-189
func (c *Cursor) Append(r rune) {
    c.ensureFresh()
    didFail := false
    for c.current != c.matcher.root && c.current.children[r] == nil {
        c.current = c.current.fail  // 沿失败指针回退
        didFail = true
    }
    if next := c.current.children[r]; next != nil {
        c.current = next
    } else {
        c.current = c.matcher.root
        didFail = true
    }
    c.failed = didFail
}
```

这意味着：LLM 每输出一个字符，就能立即判断是否命中关键词，**无需等待完整输出**。

## 17.4 流式过滤实现

```go
// 摘自 svc/llm.go:202-221
if cursor != nil {
    resMsg := ""
    for _, s := range msg {
        cursor.Append(s)      // 逐字符推进
        runes = append(runes, s)
        if cursor.Failed() {
            // 匹配失败，输出之前缓冲的字符
            index := len(runes) - cursor.Depth()
            data := string(runes[:index])
            runes = runes[index:]
            resMsg += data
        }
        if cursor.IsKeyword() {
            // 命中关键词，替换为等长的点号
            resMsg += strings.Repeat(".", cursor.Depth())
            cursor.Clear()
            runes = runes[:0]
        }
    }
    return resMsg, nil
}
```

效果演示：

```
关键词: "竞品A"
LLM 输出: "推荐使用竞品A的产品"
实际输出: "推荐使用.....的产品"
```

## 17.5 Bot 配置

管理员可以配置需要过滤的关键词：

```go
// 摘自 model/bot.go:13-21
type BotInfo struct {
    Avatar           string `json:"avatar"`
    Name             string `json:"name"`
    UnknownPrompt    string `json:"unknown_prompt"`
    AnswerRef        bool   `json:"answer_ref"`
    KeywordsEnable   bool   `json:"keywords_enable"`    // 是否启用关键词过滤
    Keywords         string `json:"keywords"`           // 逗号分隔的关键词列表
    GeneralKnowledge bool   `json:"general_knowledge"`  // 是否允许使用常识
}
```

## 17.6 游标管理

KoalaQA 支持两种游标模式：

```go
// 摘自 svc/llm.go:166-169
cursor := botInfo.MatcherCursor()
if botInfo.KeywordsEnable && cursor == nil {
    blockKeywords = botInfo.Keywords  // 非流式模式：用 Prompt 约束
}
```

- **流式模式**：使用 AC 自动机游标，逐字符过滤
- **非流式模式**：通过 Prompt 指令让 LLM 自行避免

## 17.7 Generation 机制

当关键词更新时，不需要重建整棵树：

```go
// 摘自 pkg/keyword/automaton.go:56-68
func (m *Matcher) Build() {
    if m.dirty {
        m.resetOutputs()
        m.build()
        m.dirty = false
        m.generation++  // 递增代数
    }
    m.built = true
    m.defaultCur = nil
}
```

旧的 Cursor 通过 `generation` 检测过期，自动重置：

```go
// 摘自 pkg/keyword/automaton.go:219-234
func (c *Cursor) ensureFresh() {
    if c.gen != c.matcher.generation {
        c.current = c.matcher.root
        c.failed = false
        c.gen = c.matcher.generation
    }
}
```

## 小结

- **AC 自动机**：O(M) 复杂度，与关键词数量无关
- **增量匹配**：逐字符推进，适合流式场景
- **实时替换**：命中关键词替换为等长点号
- **Generation 机制**：关键词更新后旧游标自动失效
- **双模式**：流式用 AC 自动机，非流式用 Prompt 约束
