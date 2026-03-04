import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/http";
import { requirePlayerId } from "@/lib/route-auth";
import { roundAdvanceSchema } from "@/lib/schemas";
import { readSaveState, writeSaveState } from "@/lib/save-store";
import { applyRoundResult, checkMissionSuccess } from "@/lib/game-engine";
import { callRoundAIWithRetry, callRatingAIWithRetry, callFinaleAIWithRetry } from "@/lib/ai-client";

export async function POST(req: NextRequest) {
  try {
    const playerId = await requirePlayerId(req);
    const body = await req.json();
    const parsed = roundAdvanceSchema.safeParse(body);
    if (!parsed.success) {
      return fail("INVALID_PARAMS", "参数错误", 400);
    }

    const current = await readSaveState(playerId, parsed.data.save_id);
    if (current.game_state !== "mission_active") {
      return fail("INVALID_GAME_STATE", "当前不在任务进行中", 409);
    }

    const aiRound = await callRoundAIWithRetry(current, parsed.data.player_input);

    // 预判任务是否成功，若成功则生成终章叙事 + AI 评级
    const willSucceed = checkMissionSuccess(current.objectives, aiRound.objective_updates);
    let aiRating;
    if (willSucceed) {
      // 终章：队友吹捧 + 旁白惊险回顾，追加到本轮叙事末尾
      const finale = await callFinaleAIWithRetry(current, aiRound.narrative);
      aiRound.narrative = aiRound.narrative + "\n" + finale;
      aiRating = await callRatingAIWithRetry(current);
    }

    const next = applyRoundResult(current, parsed.data.player_input, aiRound, aiRating);
    const persisted = await writeSaveState(playerId, parsed.data.save_id, next);

    return ok({
      round_result: aiRound,
      game_state: persisted.game_state,
      mission_result: persisted.mission_result,
      objectives: persisted.objectives,
      round_index: persisted.round_index,
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === "UNAUTHORIZED") return fail("UNAUTHORIZED", "未登录", 401);
      if (err.message.startsWith("AI_SCHEMA_INVALID")) return fail("AI_SCHEMA_INVALID", "AI输出格式错误", 502);
    }
    return fail("ROUND_ADVANCE_FAILED", "回合推进失败", 500);
  }
}
