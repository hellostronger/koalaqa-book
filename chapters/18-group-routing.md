# 第 18 章 · 智能分组路由

> 当用户没有手动选择分组时，KoalaQA 使用 LLM 自动判断问题属于哪个分组，缩小检索范围。

## 18.1 路由流程

```
[用户提问] "如何配置 React 路由？"
    |
    v
[detectAskGroups]
    |
    +---> [buildAskGroupRouteOptions] 获取用户可用的所有分组标签
    |         |
    |         +---> 用户分组 -> 分组项列表 -> 路由选项
    |
    +---> [LLM.RouteGroups] LLM 选择 2-3 个最相关标签
    |         |
    |         +---> SystemGroupRoutePrompt + 用户问题
    |
    v
[返回选中的分组] -> 用于 Metadata 过滤
```

## 18.2 路由 Prompt

```
<!-- 摘自 pkg/llm/prompt.go:232-266 -->
你是一个智能标签路由助手，需要根据给定的标签清单和用户问题挑选合适的标签。

## 标签清单
<knowledge_base>
{{- range $opt := .GroupOptions}}
<group name="{{$opt.GroupName}}">
<items id="{{$opt.ID}}" name="{{$opt.Name}}"></items>
</group>
{{- end}}
</knowledge_base>

## 任务
1. 仔细阅读用户问题与标签清单。
2. 选择最相关的 2~3 个标签 ID；若没有匹配，返回空数组。
3. 优先匹配语义最接近的标签，必要时可根据分组信息辅助判断。

## 输出格式
严格输出单行合法 JSON：{"item_ids":[ID1,ID2]}
```

## 18.3 路由实现

```go
// 摘自 svc/llm.go:103-133
func (l *LLM) RouteGroups(ctx context.Context, question string, options []GroupRouteOption) ([]int64, error) {
    question = strings.TrimSpace(question)
    if question == "" || len(options) == 0 {
        return nil, nil
    }

    res, err := l.Chat(ctx, llm.SystemGroupRoutePrompt, question, map[string]any{
        "GroupOptions": options,
    })
    if err != nil {
        return nil, err
    }

    var parsed struct {
        ItemIDs []int64 ` + "`" + `json:"item_ids"` + "`" + `
    }
    if err := json.Unmarshal([]byte(res), &parsed); err != nil {
        return nil, err
    }

    ids := parsed.ItemIDs
    if len(ids) > 3 {
        ids = ids[:3]  // 最多选 3 个
    }

    return ids, nil
}
```

## 18.4 分组选项构建

```go
// 摘自 svc/discussion.go:2468-2518
func (d *Discussion) buildAskGroupRouteOptions(ctx context.Context, uid uint) ([]GroupRouteOption, map[uint]model.GroupItemInfo, error) {
    // 1. 获取用户所属的分组
    groupIDs, err := d.in.UserRepo.UserGroupIDs(ctx, uid)
    
    // 2. 获取分组项
    var groupItems []model.GroupItem
    err = d.in.GroupItemRepo.List(ctx, &groupItems,
        repo.QueryWithEqual("group_id", groupIDs, repo.EqualOPEqAny),
        repo.QueryWithOrderBy("group_id ASC, \"index\" ASC"),
    )
    
    // 3. 获取分组元数据
    var groupsMeta []model.Group
    err = d.in.GroupRepo.List(ctx, &groupsMeta, ...)
    
    // 4. 构建路由选项
    options := make([]GroupRouteOption, 0, len(groupItems))
    for _, item := range groupItems {
        infoMap[item.ID] = model.GroupItemInfo{...}
        options = append(options, GroupRouteOption{
            ID:        item.ID,
            GroupID:   item.GroupID,
            Name:      item.Name,
            GroupName: groupNameMap[item.GroupID],
        })
    }

    return options, infoMap, nil
}
```

## 18.5 UI 反馈

路由过程中，前端会显示状态动画：

```go
// 摘自 svc/discussion.go:2260-2282
// 第一步：thinking（LLM 正在分析分组）
wrapSteam.RecvOne(llm.AskSessionStreamItem{
    Type:    "thinking",
    Content: "thinking",
}, false)
autoGroups, err := d.detectAskGroups(ctx, uid, req.Question)

// 第二步：searching（开始检索知识库）
wrapSteam.RecvOne(llm.AskSessionStreamItem{
    Type:    "searching",
    Content: "searching",
}, false)
```

## 小结

- **LLM 路由**：用 LLM 判断问题属于哪个分组
- **最多 3 个**：限制返回的分组数量
- **权限隔离**：只路由到用户有权限的分组
- **UI 反馈**：thinking -> searching 状态动画
