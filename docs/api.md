# API 文档

所有接口返回统一格式：
- 成功：`{ "data": { ... } }`
- 失败：`{ "error": { "code": "ERROR_CODE", "message": "中文描述" } }`

除 `POST /api/auth/login` 外，所有接口需要认证（HttpOnly cookie `scp_token`）。

---

## 认证

### POST /api/auth/login

登录并设置认证 cookie。

**请求体**：
```json
{ "username": "demo", "password": "demo123" }
```

**成功响应**（200）：
```json
{ "data": { "player_id": "player_demo_001", "display_name": "Demo Agent" } }
```

**错误码**：
- `INVALID_PARAMS`（400）— 用户名或密码为空
- `INVALID_CREDENTIALS`（401）— 用户名或密码错误

### GET /api/auth/me

获取当前登录用户信息。

**成功响应**（200）：
```json
{ "data": { "player_id": "player_demo_001", "display_name": "Demo Agent" } }
```

**错误码**：
- `UNAUTHORIZED`（401）— 未登录或 token 过期

### POST /api/auth/logout

登出，清除认证 cookie。

**成功响应**（200）：
```json
{ "data": { "ok": true } }
```

---

## 存档

### GET /api/saves

获取当前玩家的存档列表（按更新时间倒序）。

**成功响应**（200）：
```json
{
  "data": {
    "saves": [
      {
        "save_id": "save_1772516006114_07zljg",
        "player_id": "player_demo_001",
        "save_name": "存档-1",
        "created_at": "2025-03-01T10:00:00.000Z",
        "updated_at": "2025-03-01T12:00:00.000Z"
      }
    ]
  }
}
```

### POST /api/saves

新建存档。自动生成初始状态（空任务板、0 积分、hall 状态）。

**请求体**：
```json
{ "save_name": "我的存档" }
```

**成功响应**（201）：
```json
{ "data": { "meta": { ... }, "state": { ... } } }
```

**错误码**：
- `INVALID_PARAMS`（400）— save_name 为空或超过 60 字符

### GET /api/saves/:save_id

读取指定存档的完整状态。

**成功响应**（200）：
```json
{ "data": { "meta": { ... }, "state": { ... } } }
```

**错误码**：
- `SAVE_NOT_FOUND`（404）— 存档不存在

### PUT /api/saves/:save_id

覆写存档状态（直接写入 state.json）。

**请求体**：
```json
{ "state": { ... } }
```

**成功响应**（200）：
```json
{ "data": { "state": { ... } } }
```

**错误码**：
- `INVALID_PARAMS`（400）— 缺少 state
- `SAVE_WRITE_FAILED`（500）— 写入失败

### DELETE /api/saves/:save_id

删除存档（删除整个存档文件夹，不可恢复）。

**成功响应**（200）：
```json
{ "data": { "deleted": "save_1772516006114_07zljg" } }
```

**错误码**：
- `SAVE_DELETE_FAILED`（500）— 删除失败

---

## 游戏

### POST /api/game/hall/init

初始化大厅：补齐任务板至 6 个、补齐装备商店至 20 个。

**请求体**：
```json
{ "save_id": "save_xxx" }
```

**成功响应**（200）：
```json
{
  "data": {
    "game_state": "hall",
    "missions": [ ... ],
    "items": [ ... ],
    "selected_mission_id": null,
    "selected_items": []
  }
}
```

### POST /api/game/hall/select

选择任务和装备，进入任务。会调用 AI 生成开场叙事。

**请求体**：
```json
{
  "save_id": "save_xxx",
  "mission_id": "mission_xxx",
  "item_ids": ["装备A", "装备B", "装备C"]
}
```

**成功响应**（200）：
```json
{
  "data": {
    "game_state": "mission_active",
    "mission_init": {
      "mission_id": "mission_xxx",
      "mission_title": "SCP-173",
      "mission_description": "...",
      "world_context": "...",
      "mission_rules": "...",
      "objectives": [
        { "id": 1, "description": "执行阶段目标 1", "completed": false }
      ]
    },
    "selected_items": ["装备A", "装备B", "装备C"]
  }
}
```

**错误码**：
- `INVALID_GAME_STATE`（409）— 不在大厅状态
- `MISSION_NOT_FOUND`（404）— 任务 ID 不存在
- `INVALID_ITEM_SELECTION`（400）— 装备超过 3 件或有重复
- `ITEM_NOT_FOUND`（400）— 存在非法装备 ID
- `INSUFFICIENT_CREDITS`（400）— 积分不足

### POST /api/game/round/advance

提交玩家行动，推进回合。调用 AI 生成叙事和目标判定。

**请求体**：
```json
{
  "save_id": "save_xxx",
  "player_input": "检查周围环境"
}
```

`player_input` 最大 800 字符。

**成功响应**（200）：
```json
{
  "data": {
    "round_result": {
      "round_index": 1,
      "narrative": "叙事内容...",
      "event_result": "事件结果...",
      "risk_level": "mid",
      "death_probability": 0.15,
      "is_dead": false,
      "objective_updates": [
        { "id": 1, "description": "...", "completed": true }
      ],
      "available_actions": ["行动A", "行动B", "行动C"]
    },
    "game_state": "mission_active",
    "mission_result": null,
    "objectives": [ ... ],
    "round_index": 1
  }
}
```

当任务结束时 `game_state` 变为 `"mission_result"`，`mission_result` 非空。

**错误码**：
- `INVALID_GAME_STATE`（409）— 不在任务进行中
- `AI_SCHEMA_INVALID`（502）— AI 输出格式错误（重试后仍失败）
- `ROUND_ADVANCE_FAILED`（500）— 回合推进失败

### POST /api/game/result/confirm

确认结算，奖励积分发放，返回大厅。成功任务会替换任务板上对应任务。

**请求体**：
```json
{ "save_id": "save_xxx" }
```

**成功响应**（200）：
```json
{
  "data": {
    "mission_result": {
      "mission_id": "mission_xxx",
      "success": true,
      "rating": "A",
      "rating_reason": "较高效率完成任务，过程稳定。",
      "base_reward": 240,
      "reward_coefficient": 1.2,
      "final_reward": 288,
      "summary": "任务顺利完成，已完成收容目标。"
    },
    "game_state": "hall",
    "missions": [ ... ]
  }
}
```

**错误码**：
- `INVALID_GAME_STATE`（409）— 不在结算状态

---

## 通用错误码

| 错误码 | HTTP 状态 | 说明 |
|--------|----------|------|
| `UNAUTHORIZED` | 401 | 未登录或 token 过期 |
| `INVALID_PARAMS` | 400 | 请求参数校验失败 |
| `INVALID_GAME_STATE` | 409 | 当前游戏状态不允许此操作 |
