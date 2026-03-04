# 架构文档

## 状态机

游戏核心是一个三态状态机：

```
hall ──(选任务+装备)──→ mission_active ──(目标全完成/死亡)──→ mission_result ──(确认)──→ hall
```

- **hall**：任务大厅，选任务和装备
- **mission_active**：任务进行中，回合制推进
- **mission_result**：任务结算，展示评级和奖励

状态转换由 `game-engine.ts` 中的纯函数驱动，每次转换后立即持久化到文件。

## AI 调用链路

```
callRoundAIWithRetry / callIntroAIWithRetry（最多 2 次尝试）
  ├─ 无 API key → buildMockRound / buildMockIntro（本地 mock）
  └─ 有 API key
      ├─ 先尝试 Responses API（structured output，json_schema 模式）
      └─ 失败降级 Chat Completions API（json_object 模式）
          → extractJson() 提取 JSON
          → aiRoundResultSchema.parse() Zod 校验
```

**Prompt 结构**：
- 开场（intro）：生成第 0 回合叙事，介绍任务背景，给出 3 个初始行动选项
- 回合（round）：包含核心规则、难度约束、死亡判定规则、装备影响、叙事质量要求

**AI 输出格式**（RoundResult）：
```typescript
{
  round_index: number;      // 当前回合
  narrative: string;        // 叙事内容
  event_result: string;     // 事件结果
  risk_level: "low" | "mid" | "high" | "extreme";
  death_probability: number; // 0-1
  is_dead: boolean;
  objective_updates: Objective[]; // 全量目标快照
  available_actions: string[];    // 3 个建议行动
}
```

## 游戏常量（constants.ts）

| 常量 | 值 | 说明 |
|------|-----|------|
| `MISSION_BOARD_SIZE` | 6 | 任务板固定数量 |
| `ITEM_SHOP_SIZE` | 20 | 装备商店数量 |
| `MAX_SELECTED_ITEMS` | 3 | 每次任务最多选装备数 |
| `AI_CONTEXT_MAX_TURNS` | 24 | AI 对话上下文保留轮数 |
| `SAVE_SCHEMA_VERSION` | 1 | 存档 schema 版本号 |

**难度 → 目标数**：easy=3, medium=6, hard=9

**难度 → 基础奖励**（game-engine.ts）：easy=130, medium=240, hard=450

**难度分布**（初始化）：`[easy, easy, medium, medium, hard, hard]`

## 评级算法

评级完全基于回合数（`game-engine.ts: ratingByRound`）：

| 回合数 | 评级 | 系数 | 说明 |
|--------|------|------|------|
| ≤ 4 | S | 1.5 | 高效完成 |
| 5-8 | A | 1.2 | 较高效率 |
| 9-12 | B | 1.0 | 正常完成 |
| > 12 | C | 0.8 | 耗时较长 |

最终奖励 = `base_reward × rating_coefficient`，向下取整。

失败（死亡）：不评级，`final_reward = 0`。

奖励在调用 `POST /api/game/result/confirm` 时发放（`ackMissionResult` 把 `final_reward` 加到 `credits`）。

## 积分与装备经济

- 初始积分：0
- 装备有价格（`cost` 字段），选择装备时扣除积分
- 装备为按次租赁，任务结束后清空 `selected_items`
- 积分不足时无法选择该装备（前端有判断，后端有 `INSUFFICIENT_CREDITS` 校验）

## 任务生成

任务从 `data/scp-list.json` 生成：
1. 每条记录有 `scp_id`、`project_class`（简单/中等/困难）、`special_containment`
2. `project_class` 映射为 difficulty：简单→easy，中等→medium，困难→hard
3. 任务标题 = `scp_id`，描述 = `special_containment` 截取前 120 字

装备从 `data/scp-equipment.json` 生成：
1. 每条记录有 `id`、`分类`、`等级`（D/C/B/A/S/SS）、`描述`、`价格`
2. 随机打乱后取前 20 条作为商店

## 目标合并规则

`mergeObjectives` 函数确保：
- 目标只能 `false → true`，不能回退
- AI 返回的 `objective_updates` 是全量快照，与已有目标合并
- 描述可被 AI 更新（用于替换初始占位符文本）

## 存档系统

```
data/saves/
  {player_id}/
    {save_id}/
      meta.json   → SaveMeta（save_id, player_id, save_name, created_at, updated_at）
      state.json  → SaveState（完整游戏状态，约 30 个字段）
```

- 路径安全：`assertSafeId` 校验 ID 只含 `[a-zA-Z0-9_-]`
- 每次状态变更后立即写入
- `meta.json` 的 `updated_at` 随 state 一起更新
- 存档列表按 `updated_at` 倒序

## 认证流程

1. `POST /api/auth/login` → 校验凭证 → `issueAuthToken`（JWT，HS256，7天过期）→ 设置 HttpOnly cookie `scp_token`
2. 后续请求 → `requirePlayerId` → 从 cookie 读 token → `jwtVerify` → 提取 `player_id`
3. `POST /api/auth/logout` → 清除 cookie

## 前端架构

`app/console/page.tsx` 是唯一的游戏页面（Client Component），包含：
- **存档管理**：选择/新建/删除存档
- **大厅视图**：任务板 + 装备商店，radio 选任务，checkbox 选装备
- **任务视图**：聊天式交互界面，顶部目标进度条，支持自由输入或点击建议行动
- **结算视图**：评级展示 + 奖励 + 确认返回

状态管理：纯 `useState` + `useCallback`，无状态管理库。
AI 对话记录从 `state.ai_context` 恢复（`buildChatFromContext`），刷新后不丢失。
