import { z } from "zod";

export const difficultySchema = z.enum(["easy", "medium", "hard"]);

export const missionSchema = z.object({
  id: z.string().min(1),
  difficulty: difficultySchema,
  title: z.string().min(1),
  description: z.string().min(1),
  reward: z.number().int().nonnegative(),
});

export const itemSchema = z.object({
  id: z.string().min(1),
  grade: z.enum(["D", "C", "B", "A", "S", "SS"]),
  category: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  cost: z.number().int().nonnegative(),
});

export const objectiveSchema = z.object({
  id: z.number().int().positive(),
  description: z.string().min(1),
  completed: z.boolean(),
});

export const aiRoundResultSchema = z.object({
  round_index: z.number().int().nonnegative(),
  narrative: z.string().min(1),
  event_result: z.string().min(1),
  risk_level: z.enum(["low", "mid", "high", "extreme"]),
  death_probability: z.number().min(0).max(1),
  is_dead: z.boolean(),
  objective_updates: z.array(objectiveSchema).min(1),
  available_actions: z.array(z.string().min(1)).min(1),
});

export const aiRatingResultSchema2 = z.object({
  rating: z.enum(["S", "A", "B", "C"]),
  rating_reason: z.string().min(1),
  summary: z.string().min(1),
});

export const loginRequestSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export const createSaveSchema = z.object({
  save_name: z.string().min(1).max(60),
});

export const hallSelectSchema = z.object({
  save_id: z.string().min(1),
  mission_id: z.string().min(1),
  item_ids: z.array(z.string().min(1)),
});

export const saveIdSchema = z.object({
  save_id: z.string().min(1),
});

export const roundAdvanceSchema = z.object({
  save_id: z.string().min(1),
  player_input: z.string().min(1).max(800),
});
