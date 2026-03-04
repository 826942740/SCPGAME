import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/http";
import { requirePlayerId } from "@/lib/route-auth";
import { saveIdSchema } from "@/lib/schemas";
import { ackMissionResult } from "@/lib/game-engine";
import { readSaveState, writeSaveState } from "@/lib/save-store";

export async function POST(req: NextRequest) {
  try {
    const playerId = await requirePlayerId(req);
    const body = await req.json();
    const parsed = saveIdSchema.safeParse(body);
    if (!parsed.success) {
      return fail("INVALID_PARAMS", "缺少 save_id", 400);
    }

    const current = await readSaveState(playerId, parsed.data.save_id);
    if (current.game_state !== "mission_result") {
      return fail("INVALID_GAME_STATE", "当前不在结算状态", 409);
    }

    const lastResult = current.mission_result;
    const next = ackMissionResult(current);
    const persisted = await writeSaveState(playerId, parsed.data.save_id, next);

    return ok({
      mission_result: lastResult,
      game_state: persisted.game_state,
      missions: persisted.missions_board,
    });
  } catch (err) {
    if (err instanceof Error && err.message === "UNAUTHORIZED") {
      return fail("UNAUTHORIZED", "未登录", 401);
    }
    return fail("RESULT_CONFIRM_FAILED", "结算确认失败", 500);
  }
}
