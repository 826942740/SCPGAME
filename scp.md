AI 文字游戏任务系统设计（重构版）
以SCP基金会为背景设计的收容特殊物品文字游戏
一、整体流程概览

任务系统共分为 5 个阶段：

任务大厅初始化

任务大厅交互（接任务 + 选装备）

任务目标初始化

任务进行中

任务结算与评级

二、阶段 1：任务大厅初始化
目标

根据玩家当前等级 {player_level_description}，生成可供选择的任务和装备列表。

规则

任务板固定显示 6 个任务。

初始化时系统生成 6 个任务，难度建议分布为：

简单 2 个

中等 2 个

困难 2 个

任务板刷新规则：

当玩家完成一个任务后，仅替换该已完成任务，补充 1 个新任务到任务板。

未完成任务会一直保留在任务板中，不会被自动替换。

同时生成装备商店列表（共 20 个物品）

标准输出格式
1）任务列表 Missions
{
  "missions": [
    {
      "id": "mission_1",
      "difficulty": "easy",
      "title": "任务名称",
      "description": "任务描述",
      "reward": 100
    },
    {
      "id": "mission_2",
      "difficulty": "medium",
      "title": "任务名称",
      "description": "任务描述",
      "reward": 200
    },
    {
      "id": "mission_3",
      "difficulty": "hard",
      "title": "任务名称",
      "description": "任务描述",
      "reward": 400
    }
  ]
}
（示例仅展示 3 条任务结构，实际返回必须为 6 条。）
2）物品列表 Items
{
  "items": [
    {
      "id": "item_1",
      "rarity": "common",
      "name": "物品名称",
      "description": "物品描述",
      "cost": 50
    },
    {
      "id": "item_2",
      "rarity": "rare",
      "name": "物品名称",
      "description": "物品描述",
      "cost": 120
    }
  ]
}

实际运行中，missions 需要保持 6 个，items 需要生成 20 个。

三、阶段 2：任务大厅交互（接任务 + 选装备）
目标

引导玩家在任务大厅中：

选择并接受一个任务

选择 3 个装备

模型职责

根据玩家输入判断是否已经：

接受任务

选满 3 个装备

只有当两项条件都满足时，才进入任务初始化阶段

推理结果（状态输出）
{
  "hall_decision": {
    "selected_mission_id": "mission_2",
    "selected_items": ["item_3", "item_7", "item_12"]
  }
}
状态判断规则

`selected_mission_id` 非空：表示玩家已接受任务。

selected_items 必须满足：数量恰好为 3，且 3 件物品 ID 不可重复。

装备为任务内租赁物品：仅本次任务生效，任务结束后自动清空，不保留到下次任务。

当且仅当以下条件同时成立时，进入下一阶段：

{
  "selected_mission_id": "非空",
  "selected_items_count": 3
}
四、阶段 3：任务目标初始化
目标

根据已选任务的 description，自动拆解生成任务目标列表（Objective List）。

规则

根据任务难度生成不同数量的目标：

简单任务（easy）：3 个目标

中等任务（medium）：6 个目标

困难任务（hard）：9 个目标

输出内容

世界观设定（World Context）

任务规则（Mission Rules）

任务目标列表（Objectives）

标准输出格式
{
  "mission_init": {
    "mission_id": "mission_2",
    "mission_title": "任务名称",
    "mission_description": "任务描述",
    "world_context": "世界观描述",
    "mission_rules": "任务规则说明",
    "objectives": [
      {
        "id": 1,
        "description": "目标描述 1",
        "completed": false
      },
      {
        "id": 2,
        "description": "目标描述 2",
        "completed": false
      },
      {
        "id": 3,
        "description": "目标描述 3",
        "completed": false
      }
    ]
  }
}
前端同步要求

前端需要同步展示：

当前任务名称

当前任务描述

世界观信息

目标列表

每个目标的完成状态

五、阶段 4：任务开始与任务进行
4.1 任务开始（首次场景生成）
目标

根据任务目标列表 + 当前任务描述，生成任务开始时的首个场景。

输入信息

mission_description

objectives

player_profile

teammates

输出内容

当前场景描述

玩家可执行行为

当前目标状态（初始通常全为 false）

标准输出格式
{
  "scene": {
    "stage": "mission_start",
    "location": "当前场景地点",
    "description": "根据任务描述与目标生成的开场剧情",
    "player_profile": "玩家资料",
    "teammates": ["队友A", "队友B"],
    "available_actions": [
      "前往目标区域",
      "与NPC交谈",
      "检查周围环境"
    ]
  },
  "objectives": [
    {
      "id": 1,
      "description": "目标描述 1",
      "completed": false
    },
    {
      "id": 2,
      "description": "目标描述 2",
      "completed": false
    }
  ]
}
4.2 任务进行（循环推进）
目标

根据以下信息持续推进剧情：

世界观

上一轮交互内容

当前目标完成状态

玩家输入

系统每轮都要完成两件事：

生成新的叙事内容

判断是否有目标被完成

核心规则

目标状态只允许从 false 变为 true

不允许 从 true 回退为 false

系统必须维护当前任务轮次（round_index），并在每轮递增。

轮次越高，任务危险性越高，死亡概率越大。

任务存在最大轮次限制（max_rounds），当 round_index > max_rounds 时，判定玩家死亡并任务失败。

任务中不提供主动退出能力（无任务退出按钮）。

说明：`objective_updates` 输出为当前轮结束后的目标状态全量快照（字段名保持不变）。

每轮输出格式
{
  "round_result": {
    "round_index": 1,
    "max_rounds": 12,
    "narrative": "基于世界观、上一轮交互和玩家输入生成的新剧情内容",
    "event_result": "本轮事件结果说明",
    "risk_level": "low",
    "death_probability": 0.05,
    "is_dead": false,
    "objective_updates": [
      {
        "id": 1,
        "description": "目标描述 1",
        "completed": true
      },
      {
        "id": 2,
        "description": "目标描述 2",
        "completed": false
      }
    ],
    "available_actions": [
      "继续前进",
      "调查线索",
      "与队友讨论"
    ]
  }
}
通关判定

当 objectives 中所有目标都满足：

{
  "completed": true
}

则任务完成，进入结算阶段。

失败判定

当发生以下任一条件时，任务失败：

超过最大轮次限制（超时）

玩家死亡（包含超时导致死亡）

失败后进入结算阶段，但不进行评级。

六、阶段 5：任务结算与评级
目标

根据任务过程中的交互历史，对玩家任务表现进行评级（仅任务成功时）并计算最终奖励。

评级等级

S

A

B

C

评级依据（可扩展）

可以基于以下维度综合评分：

完成效率（轮数是否较少）

决策质量（是否选择合理行动）

资源利用（装备选择是否匹配任务）

剧情表现（是否触发关键事件）

队友协作（是否与队友有效互动）

奖励计算

最终奖励建议使用：

final_reward = reward × rating_coefficient

示例系数：

S = 1.5

A = 1.2

B = 1.0

C = 0.8

结算输出格式
{
  "mission_result": {
    "mission_id": "mission_2",
    "success": true,
    "rating": "A",
    "rating_reason": "玩家在较少轮次内完成主要目标，并做出了较合理的资源选择。",
    "base_reward": 200,
    "reward_coefficient": 1.2,
    "final_reward": 240,
    "summary": "任务顺利完成，队伍成功达成目标。"
  },
  "next_state": {
    "return_to_hall": true
  }
}
其中：`return_to_hall = true` 表示下一状态回到 `game_state = hall`。
失败也使用同一格式：

`success = false`，`rating = null`，`reward_coefficient = 0`，`final_reward = 0`，`summary` 说明失败原因（如“超时死亡”）。

任务结束清理规则（成功/失败均适用）：

清空本次任务 selected_items（租赁装备归还）
七、推荐的统一状态机设计（精简）

为了方便后端控制流程，建议增加一个统一状态字段：

{
  "game_state": "hall"
}

状态：

hall：任务大厅中

mission_active：任务进行中

mission_result：任务结算完成

流转：`hall -> mission_active -> mission_result -> hall`

八、存档系统（后端持久化，多存档）

存档只保存在后端文件系统，不依赖浏览器缓存。

每个玩家支持多存档槽位。

存档组织方式：一个存档一个文件夹。

建议结构：

`/data/saves/{player_id}/{save_id}/meta.json`

`/data/saves/{player_id}/{save_id}/state.json`

基础接口：

`POST /api/saves`：新建存档

`GET /api/saves`：获取存档列表

`GET /api/saves/:save_id`：读取完整存档

`PUT /api/saves/:save_id`：保存完整存档（覆盖 state.json）

刷新规则：

每次刷新页面都必须先调用 `GET /api/saves/:save_id`，并用返回的完整状态覆盖前端显示。

所有任务推进后立即写入 `state.json`；若前后端状态冲突，以后端最新文件内容为准。
