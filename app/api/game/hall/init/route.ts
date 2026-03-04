import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/http";
import { requirePlayerId } from "@/lib/route-auth";
import { saveIdSchema } from "@/lib/schemas";
import { ensureHallState } from "@/lib/game-engine";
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
    const next = ensureHallState(current);
    const persisted = await writeSaveState(playerId, parsed.data.save_id, next);

    return ok({
      game_state: persisted.game_state,
      missions: persisted.missions_board,
      items: persisted.items_shop,
      selected_mission_id: persisted.selected_mission_id,
      selected_items: persisted.selected_items,
    });
  } catch (err) {
    if (err instanceof Error && err.message === "UNAUTHORIZED") {
      return fail("UNAUTHORIZED", "未登录", 401);
    }
    return fail("HALL_INIT_FAILED", "任务大厅初始化失败", 500);
  }
}
