export type Difficulty = "easy" | "medium" | "hard";
export type GameState = "hall" | "mission_active" | "mission_result";
export type Rating = "S" | "A" | "B" | "C";
export type RiskLevel = "low" | "mid" | "high" | "extreme";

export type CompletedScp = {
  scp_id: string;
  weakness: string; // 收容措施（即弱点说明）
  // 任务记录（可选，兼容旧存档）
  difficulty?: Difficulty;
  rating?: Rating | null;
  final_reward?: number;
  completed_at?: string; // ISO 时间戳
};

export type Mission = {
  id: string;
  difficulty: Difficulty;
  title: string;
  description: string;
  reward: number;
};

export type ItemGrade = "D" | "C" | "B" | "A" | "S" | "SS";

export type Item = {
  id: string;
  grade: ItemGrade;
  category: string;
  name: string;
  description: string;
  cost: number;
};

export type Objective = {
  id: number;
  description: string;
  completed: boolean;
};

export type AIContextTurn = {
  role: "system" | "player" | "assistant";
  content: string;
  ts: string;
};

export type MissionResult = {
  mission_id: string;
  success: boolean;
  rating: Rating | null;
  rating_reason: string | null;
  base_reward: number;
  reward_coefficient: number;
  final_reward: number;
  summary: string;
};

export type SaveMeta = {
  save_id: string;
  player_id: string;
  save_name: string;
  created_at: string;
  updated_at: string;
};

export type SaveState = {
  schema_version: number;
  save_id: string;
  player_id: string;
  game_state: GameState;
  missions_board: Mission[];
  items_shop: Item[];
  selected_mission_id: string | null;
  selected_items: string[];
  world_context: string | null;
  mission_rules: string | null;
  objectives: Objective[];
  round_index: number;
  risk_level: RiskLevel;
  death_probability: number;
  is_dead: boolean;
  credits: number;
  ai_context: AIContextTurn[];
  mission_result: MissionResult | null;
  completed_scps: CompletedScp[]; // 已完成的 SCP 图鉴列表
  updated_at: string;
};

export type RoundResult = {
  round_index: number;
  narrative: string;
  event_result: string;
  risk_level: RiskLevel;
  death_probability: number;
  is_dead: boolean;
  objective_updates: Objective[];
  available_actions: string[];
};

export type AIRatingResult = {
  rating: Rating;
  rating_reason: string;
  summary: string;
};

export type MissionInitPayload = {
  mission_id: string;
  mission_title: string;
  mission_description: string;
  world_context: string;
  mission_rules: string;
  objectives: Objective[];
};
