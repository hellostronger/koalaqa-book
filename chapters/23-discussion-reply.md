# 第 23 章 · 论坛智能回帖

> KoalaQA 可以自动回复论坛帖子，像一个智能版主一样参与讨论。

## 23.1 评论树构建

```go
// 摘自 pkg/llm/discussion.go:200-247
func (t *DiscussionPromptTemplate) buildCommentTree() []*CommentNode {
    commentMap := make(map[uint]*CommentNode)
    var rootNodes []*CommentNode

    for _, comment := range t.AllComments {
        comment.Content = util.CleanContentForLLM(comment.Content, 1000)
        node := &CommentNode{
            Comment: comment,
            IsNew:   t.NewComment != nil && comment.ID == t.NewComment.ID,
            IsBot:   comment.Bot,
            Level:   0,
        }
        commentMap[comment.ID] = node
    }

    // 建立父子关系
    for _, comment := range t.AllComments {
        node := commentMap[comment.ID]
        if comment.ParentID == 0 {
            rootNodes = append(rootNodes, node)
        } else {
            if parentNode, exists := commentMap[comment.ParentID]; exists {
                parentNode.Children = append(parentNode.Children, node)
                node.Level = parentNode.Level + 1
            }
        }
    }

    // 按时间排序
    sort.Slice(rootNodes, func(i, j int) bool {
        return rootNodes[i].Comment.CreatedAt < rootNodes[j].Comment.CreatedAt
    })

    return rootNodes
}
```

## 23.2 评论渲染

树形结构渲染为文本，供 LLM 理解：

```
楼层1 [ID: 101] - 张三 (UserID: 1) (2025-01-15 10:00:00)
内容：请问这个问题怎么解决？
├── 回复1.1 [ID: 102] - 李四 (UserID: 2) (2025-01-15 10:30:00) 【BOT回复】
│   内容：您可以尝试以下步骤...
│   └── 回复2.1 [ID: 103] - 张三 (UserID: 1) (2025-01-15 11:00:00) 【NEW】
│       内容：谢谢，已经解决了！
└── 回复1.2 [ID: 104] - 王五 (UserID: 3) (2025-01-15 12:00:00) 【已采纳】
    内容：最佳解决方案是...
```

## 23.3 避免重复回复

Prompt 中明确要求避免重复：

```
### 避免重复
- 查看评论区中标记为 [BOT] 的内容，这些是你之前的回复
- 如果你已经回复过类似的内容，不要重复相同的回答
- 每次回复都应该提供新的价值
```

## 23.4 标签识别

评论树中的标签帮助 LLM 理解上下文：

```go
// 摘自 pkg/llm/util.go:56-69
var tags []string
if node.IsBot {
    tags = append(tags, "BOT回复")
}
if node.IsNew {
    tags = append(tags, "NEW")
}
if node.Comment.Accepted {
    tags = append(tags, "已采纳")
}
```

## 23.5 内容清洗

```go
// 摘自 pkg/llm/discussion.go:136-140
t.Discussion.Content = util.CleanContentForLLM(t.Discussion.Content, 8000)
if t.NewComment != nil {
    t.NewComment.Content = util.CleanContentForLLM(t.NewComment.Content, 1000)
}
```

帖子正文限制 8000 字符，评论限制 1000 字符。

## 小结

- **评论树**：递归构建层级结构
- **树形渲染**：用缩进和连接线展示评论关系
- **标签系统**：BOT回复/NEW/已采纳 标识
- **避免重复**：Prompt 约束不重复已有回答
- **内容清洗**：截断过长内容，移除无效信息
