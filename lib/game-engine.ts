import {
  AI_CONTEXT_MAX_TURNS,
  DIFFICULTY_POOL,
  ITEM_SHOP_SIZE,
  MAX_SELECTED_ITEMS,
  MISSION_BOARD_SIZE,
  MISSION_OBJECTIVE_COUNT,
  RATING_COEFFICIENT,
  SAVE_SCHEMA_VERSION,
} from "@/lib/constants";
import { AIRatingResult, CompletedScp, Difficulty, Item, ItemGrade, Mission, MissionInitPayload, MissionResult, Objective, Rating, RoundResult, SaveState } from "@/lib/types";
import scpListRaw from "@/data/scp-list.json";
import equipmentRaw from "@/data/scp-equipment.json";

type ScpEntry = { scp_id: string; project_class: string; special_containment: string };
const scpList = scpListRaw as ScpEntry[];

const CLASS_TO_DIFFICULTY: Record<string, Difficulty> = {
  "简单": "easy",
  "中等": "medium",
  "困难": "hard",
};

const DIFFICULTY_REWARD: Record<Difficulty, number> = {
  easy: 130,
  medium: 240,
  hard: 450,
};

const scpByDifficulty: Record<Difficulty, ScpEntry[]> = { easy: [], medium: [], hard: [] };
for (const entry of scpList) {
  const diff = CLASS_TO_DIFFICULTY[entry.project_class];
  if (diff) scpByDifficulty[diff].push(entry);
}

/** 从图鉴列表提取 scp_id 数组（兼容旧存档的 string[] 格式） */
function extractScpIds(completed: (CompletedScp | string)[]): string[] {
  return completed.map((item) => typeof item === "string" ? item : item.scp_id);
}

function nowIso() {
  return new Date().toISOString();
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

type EquipmentEntry = { id: string; "\u5206\u7C7B": string; "\u7B49\u7EA7": string; "\u63CF\u8FF0": string; "\u4EF7\u683C": number };
const equipmentList = equipmentRaw as EquipmentEntry[];

const GRADE_VALID: Set<string> = new Set(["D", "C", "B", "A", "S", "SS"]);

export function createMission(difficulty: Difficulty, excludeScps: string[] = []): Mission {
  const fullPool = scpByDifficulty[difficulty];
  // 过滤已完成的 SCP，池空时 fallback 允许重复
  const filtered = fullPool.filter((e) => !excludeScps.includes(e.scp_id));
  const pool = filtered.length > 0 ? filtered : fullPool;
  const scp = pick(pool);
  return {
    id: randomId("mission"),
    difficulty,
    title: scp.scp_id,
    description: scp.special_containment.slice(0, 120) + (scp.special_containment.length > 120 ? "…" : ""),
    reward: DIFFICULTY_REWARD[difficulty],
  };
}

export function createItemShop(): Item[] {
  // Shuffle and pick ITEM_SHOP_SIZE items from the full equipment list
  const shuffled = [...equipmentList].sort(() => Math.random() - 0.5);
  const selected = shuffled.slice(0, ITEM_SHOP_SIZE);
  return selected.map((eq) => ({
    id: eq.id,
    grade: (GRADE_VALID.has(eq["\u7B49\u7EA7"]) ? eq["\u7B49\u7EA7"] : "D") as ItemGrade,
    category: eq["\u5206\u7C7B"],
    name: eq.id,
    description: eq["\u63CF\u8FF0"],
    cost: eq["\u4EF7\u683C"],
  }));
}

export function fillMissionBoard(current: Mission[], excludeScps: string[] = []): Mission[] {
  const board = [...current];
  let index = board.length;
  while (board.length < MISSION_BOARD_SIZE) {
    const difficulty = DIFFICULTY_POOL[index % DIFFICULTY_POOL.length];
    // 排除已完成 SCP + 当前面板已有 SCP，防止重复
    const boardScps = board.map((m) => m.title);
    const allExclude = [...excludeScps, ...boardScps];
    board.push(createMission(difficulty, allExclude));
    index += 1;
  }
  return board.slice(0, MISSION_BOARD_SIZE);
}

export function createInitialState(playerId: string, saveId: string): SaveState {
  return {
    schema_version: SAVE_SCHEMA_VERSION,
    save_id: saveId,
    player_id: playerId,
    game_state: "hall",
    missions_board: fillMissionBoard([]),
    items_shop: createItemShop(),
    selected_mission_id: null,
    selected_items: [],
    world_context: null,
    mission_rules: null,
    objectives: [],
    round_index: 0,
    risk_level: "low",
    death_probability: 0,
    is_dead: false,
    credits: 0,
    ai_context: [],
    mission_result: null,
    completed_scps: [],
    updated_at: nowIso(),
  };
}

export function ensureHallState(state: SaveState): SaveState {
  const completedIds = extractScpIds(state.completed_scps ?? []);
  return {
    ...state,
    missions_board: fillMissionBoard(state.missions_board ?? [], completedIds),
    items_shop: state.items_shop?.length === ITEM_SHOP_SIZE ? state.items_shop : createItemShop(),
  };
}

function objectiveCountByDifficulty(difficulty: Difficulty) {
  return MISSION_OBJECTIVE_COUNT[difficulty];
}

function findScpEntry(title: string): ScpEntry | undefined {
  return scpList.find((e) => e.scp_id === title);
}

function buildMissionInit(selectedMission: Mission): MissionInitPayload {
  const count = objectiveCountByDifficulty(selectedMission.difficulty);
  const objectives: Objective[] = Array.from({ length: count }, (_, idx) => ({
    id: idx + 1,
    description: `执行阶段目标 ${idx + 1}`,
    completed: false,
  }));

  const scp = findScpEntry(selectedMission.title);
  const containmentInfo = scp
    ? `\n【${scp.scp_id}】项目等级：${scp.project_class}\n特殊收容措施：${scp.special_containment}`
    : "";

  return {
    mission_id: selectedMission.id,
    mission_title: selectedMission.title,
    mission_description: selectedMission.description,
    world_context: [
      `任务背景：${scp?.scp_id ?? selectedMission.title} 因突发事件突破收容，当前处于失控状态。`,
      `可能的失控原因：收容设施故障、人为破坏、异常自身演化、或与其他SCP异常交互。`,
      `玩家身份：SCP基金会外勤收容特工，隶属机动特遣队，接到紧急任务前往现场执行重新收容。`,
      `核心目标：在目标SCP造成更大破坏之前，完成追踪、接触、重新收容的全过程。`,
      containmentInfo,
    ].filter(Boolean).join("\n"),
    mission_rules: [
      "1. 剧情核心：该SCP收容物已失控/逃脱/出现在异常地点，玩家的任务是重新收容它。",
      "2. 【重要】阶段目标必须根据该SCP的异常特性量身定制，而非通用步骤。",
      "   - 分析该SCP的特殊收容措施，反推出收容它需要的关键步骤。",
      "   - 例：SCP-173（不被观察时移动）→ 目标应涉及维持视线、布置监控、在持续观察下移送。",
      "   - 例：SCP-096（被看脸就暴走）→ 目标应涉及避免直视、用间接手段追踪、给它套上遮罩。",
      "   - 例：SCP-008（丧尸病毒）→ 目标应涉及生化防护、隔离感染区、中和/密封病原体。",
      "3. 目标状态只能前进不能回退。",
      "4. 叙事中SCP的异常特性必须成为收容行动的核心挑战——玩家需要理解并利用/规避这些特性才能完成收容。",
    ].join("\n"),
    objectives,
  };
}

export function selectMissionAndItems(state: SaveState, missionId: string, itemIds: string[]): SaveState {
  if (state.game_state !== "hall") {
    throw new Error("INVALID_GAME_STATE");
  }

  const mission = state.missions_board.find((m) => m.id === missionId);
  if (!mission) {
    throw new Error("MISSION_NOT_FOUND");
  }

  const unique = [...new Set(itemIds)];
  if (unique.length > MAX_SELECTED_ITEMS) {
    throw new Error("INVALID_ITEM_SELECTION");
  }

  const itemMap = new Map(state.items_shop.map((i) => [i.id, i]));
  let totalCost = 0;
  for (const id of unique) {
    const item = itemMap.get(id);
    if (!item) throw new Error("ITEM_NOT_FOUND");
    totalCost += item.cost;
  }

  const currentCredits = state.credits ?? 0;
  if (totalCost > currentCredits) {
    throw new Error("INSUFFICIENT_CREDITS");
  }

  const missionInit = buildMissionInit(mission);

  return {
    ...state,
    game_state: "mission_active",
    selected_mission_id: mission.id,
    selected_items: unique,
    credits: currentCredits - totalCost,
    world_context: missionInit.world_context,
    mission_rules: missionInit.mission_rules,
    objectives: missionInit.objectives,
    round_index: 0,
    risk_level: "low",
    death_probability: 0,
    is_dead: false,
    mission_result: null,
    ai_context: [], // 新任务开始时清空上下文，双保险
  };
}

export function clampProbability(value: number) {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function mergeObjectives(oldObjectives: Objective[], updates: Objective[]): Objective[] {
  const updateMap = new Map(updates.map((o) => [o.id, o]));

  return oldObjectives.map((oldObj) => {
    const next = updateMap.get(oldObj.id);
    if (!next) return oldObj;

    return {
      ...oldObj,
      description: next.description || oldObj.description,
      completed: oldObj.completed ? true : next.completed,
    };
  });
}

function trimContext<T>(arr: T[], maxLen: number): T[] {
  if (arr.length <= maxLen) return arr;
  return arr.slice(arr.length - maxLen);
}

function ratingByRound(roundIndex: number): { rating: Rating; reason: string } {
  if (roundIndex <= 4) {
    return { rating: "S", reason: "高效完成任务，关键决策表现优秀。" };
  }
  if (roundIndex <= 8) {
    return { rating: "A", reason: "较高效率完成任务，过程稳定。" };
  }
  if (roundIndex <= 12) {
    return { rating: "B", reason: "完成任务但耗时较长。" };
  }
  return { rating: "C", reason: "完成任务但风险控制较弱。" };
}

function buildSuccessResult(state: SaveState, mission: Mission, aiRating?: AIRatingResult): MissionResult {
  // 优先使用 AI 评级，回退到基于回合数的机械评级
  const rating: Rating = aiRating?.rating ?? ratingByRound(state.round_index).rating;
  const reason = aiRating?.rating_reason ?? ratingByRound(state.round_index).reason;
  const summary = aiRating?.summary ?? "任务顺利完成，已完成收容目标。";
  const coef = RATING_COEFFICIENT[rating];

  return {
    mission_id: mission.id,
    success: true,
    rating,
    rating_reason: reason,
    base_reward: mission.reward,
    reward_coefficient: coef,
    final_reward: Math.round(mission.reward * coef),
    summary,
  };
}

function buildFailureResult(mission: Mission, reason: string): MissionResult {
  return {
    mission_id: mission.id,
    success: false,
    rating: null,
    rating_reason: null,
    base_reward: mission.reward,
    reward_coefficient: 0,
    final_reward: 0,
    summary: reason,
  };
}

function replaceCompletedMission(board: Mission[], completedMission: Mission, excludeScps: string[] = []): Mission[] {
  // 排除面板内其他 SCP + 已完成列表
  const boardScps = board.filter((m) => m.id !== completedMission.id).map((m) => m.title);
  const allExclude = [...excludeScps, ...boardScps];
  return board.map((mission) => {
    if (mission.id !== completedMission.id) return mission;
    return createMission(completedMission.difficulty, allExclude);
  });
}

function clearMissionRuntime(state: SaveState): SaveState {
  return {
    ...state,
    selected_mission_id: null,
    selected_items: [],
    world_context: null,
    mission_rules: null,
    objectives: [],
    round_index: 0,
    risk_level: "low",
    death_probability: 0,
    is_dead: false,
    // ai_context 保留到 ackMissionResult 时才清空，让前端能展示终章叙事
  };
}

/** 预判任务是否成功：合并目标更新后检查是否全部完成 */
export function checkMissionSuccess(currentObjectives: Objective[], updates: Objective[]): boolean {
  const updateMap = new Map(updates.map((o) => [o.id, o]));
  return currentObjectives.length > 0 && currentObjectives.every((obj) => {
    const next = updateMap.get(obj.id);
    return obj.completed || (next?.completed ?? false);
  });
}

export function applyIntroResult(state: SaveState, introResult: RoundResult): SaveState {
  if (state.game_state !== "mission_active") {
    throw new Error("INVALID_GAME_STATE");
  }

  const assistantPayload = JSON.stringify({
    narrative: introResult.narrative,
    available_actions: introResult.available_actions,
  });

  const mergedObjectives = mergeObjectives(state.objectives, introResult.objective_updates);

  return {
    ...state,
    objectives: mergedObjectives,
    ai_context: [
      ...state.ai_context,
      { role: "assistant" as const, content: assistantPayload, ts: nowIso() },
    ],
  };
}

export function applyRoundResult(state: SaveState, playerInput: string, roundResult: RoundResult, aiRating?: AIRatingResult): SaveState {
  if (state.game_state !== "mission_active") {
    throw new Error("INVALID_GAME_STATE");
  }

  const mission = state.missions_board.find((m) => m.id === state.selected_mission_id);
  if (!mission) {
    throw new Error("MISSION_NOT_FOUND");
  }

  const mergedObjectives = mergeObjectives(state.objectives, roundResult.objective_updates);
  const nextRound = state.round_index + 1;

  const assistantPayload = JSON.stringify({
    narrative: roundResult.narrative,
    available_actions: roundResult.available_actions,
  });

  const aiContext = trimContext(
    [
      ...state.ai_context,
      { role: "player" as const, content: playerInput, ts: nowIso() },
      { role: "assistant" as const, content: assistantPayload, ts: nowIso() },
    ],
    AI_CONTEXT_MAX_TURNS,
  );

  let nextState: SaveState = {
    ...state,
    round_index: nextRound,
    objectives: mergedObjectives,
    risk_level: roundResult.risk_level,
    death_probability: clampProbability(roundResult.death_probability),
    is_dead: roundResult.is_dead,
    ai_context: aiContext,
  };

  const success = mergedObjectives.length > 0 && mergedObjectives.every((o) => o.completed);
  const fail = roundResult.is_dead;

  if (success) {
    // 先计算结算结果（纯函数，安全提前调用）
    const missionResult = buildSuccessResult(nextState, mission, aiRating);
    // 成功时将该 SCP 加入图鉴（含弱点/收容措施 + 任务记录）
    const prevCompleted = nextState.completed_scps ?? [];
    const prevIds = extractScpIds(prevCompleted);
    let updatedCompleted = prevCompleted;
    if (!prevIds.includes(mission.title)) {
      const scpEntry = findScpEntry(mission.title);
      const weakness = scpEntry?.special_containment ?? "暂无收容记录。";
      updatedCompleted = [...prevCompleted, {
        scp_id: mission.title,
        weakness,
        difficulty: mission.difficulty,
        rating: missionResult.rating,
        final_reward: missionResult.final_reward,
        completed_at: new Date().toISOString(),
      }];
    }
    const updatedIds = extractScpIds(updatedCompleted);
    nextState = {
      ...clearMissionRuntime(nextState),
      game_state: "mission_result",
      completed_scps: updatedCompleted as CompletedScp[],
      missions_board: replaceCompletedMission(nextState.missions_board, mission, updatedIds),
      mission_result: missionResult,
    };
  } else if (fail) {
    const missionResult = buildFailureResult(mission, roundResult.narrative);
    nextState = {
      ...clearMissionRuntime(nextState),
      game_state: "mission_result",
      mission_result: missionResult,
    };
  }

  return ensureHallState(nextState);
}

export function ackMissionResult(state: SaveState): SaveState {
  if (state.game_state !== "mission_result") {
    throw new Error("INVALID_GAME_STATE");
  }

  const earned = state.mission_result?.final_reward ?? 0;

  return ensureHallState({
    ...state,
    game_state: "hall",
    credits: (state.credits ?? 0) + earned,
    mission_result: null,
    ai_context: [], // 确认结算时才清空 AI 上下文，防止跨任务污染
  });
}
