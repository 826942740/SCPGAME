export const SAVE_SCHEMA_VERSION = 1;

export const MISSION_BOARD_SIZE = 6;
export const ITEM_SHOP_SIZE = 20;
export const MAX_SELECTED_ITEMS = 3;
export const AI_CONTEXT_MAX_TURNS = 24;

export const MISSION_OBJECTIVE_COUNT: Record<"easy" | "medium" | "hard", number> = {
  easy: 3,
  medium: 6,
  hard: 9,
};

export const RATING_COEFFICIENT: Record<"S" | "A" | "B" | "C", number> = {
  S: 1.5,
  A: 1.2,
  B: 1.0,
  C: 0.8,
};

// 装备等级权重：等级越高对任务影响越大
export const GRADE_WEIGHT: Record<string, number> = {
  D: 0.05,
  C: 0.10,
  B: 0.15,
  A: 0.25,
  S: 0.35,
  SS: 0.40,
};

export const DIFFICULTY_POOL: Array<"easy" | "medium" | "hard"> = [
  "easy",
  "easy",
  "medium",
  "medium",
  "hard",
  "hard",
];
