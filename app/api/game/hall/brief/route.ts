import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/http";
import { requirePlayerId } from "@/lib/route-auth";
import { readSaveState } from "@/lib/save-store";
import { callBriefingAIWithRetry } from "@/lib/ai-client";

export async function POST(req: NextRequest) {
  try {
    const playerId = await requirePlayerId(req);
    const body = await req.json();

    const { save_id, mission_id } = body;
    if (!save_id || !mission_id) {
      return fail("INVALID_PARAMS", "缺少 save_id 或 mission_id", 400);
    }

    const state = await readSaveState(playerId, save_id);

    if (state.game_state !== "hall") {
      return fail("INVALID_GAME_STATE", "当前不在大厅状态", 409);
    }

    const mission = state.missions_board.find((m) => m.id === mission_id);
    if (!mission) {
      return fail("MISSION_NOT_FOUND", "任务不存在", 404);
    }

    // 调用 AI 生成简报（不修改游戏状态）
    const briefing = await callBriefingAIWithRetry(
      mission,
      state.items_shop,
      state.credits,
    );

    return ok({ briefing });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === "UNAUTHORIZED") return fail("UNAUTHORIZED", "未登录", 401);
      if (err.message === "SAVE_NOT_FOUND") return fail("SAVE_NOT_FOUND", "存档不存在", 404);
    }
    return fail("BRIEFING_FAILED", "简报生成失败", 500);
  }
}
