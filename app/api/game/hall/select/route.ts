import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/http";
import { requirePlayerId } from "@/lib/route-auth";
import { hallSelectSchema } from "@/lib/schemas";
import { readSaveState, writeSaveState } from "@/lib/save-store";
import { selectMissionAndItems, applyIntroResult } from "@/lib/game-engine";
import { callIntroAIWithRetry } from "@/lib/ai-client";

export async function POST(req: NextRequest) {
  try {
    const playerId = await requirePlayerId(req);
    const body = await req.json();
    const parsed = hallSelectSchema.safeParse(body);
    if (!parsed.success) {
      return fail("INVALID_PARAMS", "参数错误", 400);
    }

    const current = await readSaveState(playerId, parsed.data.save_id);
    let next = selectMissionAndItems(current, parsed.data.mission_id, parsed.data.item_ids);

    // Generate AI intro for the mission
    const introResult = await callIntroAIWithRetry(next);
    next = applyIntroResult(next, introResult);

    const persisted = await writeSaveState(playerId, parsed.data.save_id, next);

    const mission = persisted.missions_board.find((m) => m.id === persisted.selected_mission_id);
    if (!mission) {
      return fail("MISSION_NOT_FOUND", "任务不存在", 404);
    }

    return ok({
      game_state: persisted.game_state,
      mission_init: {
        mission_id: mission.id,
        mission_title: mission.title,
        mission_description: mission.description,
        world_context: persisted.world_context,
        mission_rules: persisted.mission_rules,
        objectives: persisted.objectives,
      },
      selected_items: persisted.selected_items,
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === "UNAUTHORIZED") return fail("UNAUTHORIZED", "未登录", 401);
      if (err.message === "INVALID_GAME_STATE") return fail("INVALID_GAME_STATE", "当前不在大厅状态", 409);
      if (err.message === "MISSION_NOT_FOUND") return fail("MISSION_NOT_FOUND", "任务不存在", 404);
      if (err.message === "INVALID_ITEM_SELECTION") return fail("INVALID_ITEM_SELECTION", "最多选择3件不重复装备", 400);
      if (err.message === "ITEM_NOT_FOUND") return fail("ITEM_NOT_FOUND", "存在非法装备ID", 400);
      if (err.message === "INSUFFICIENT_CREDITS") return fail("INSUFFICIENT_CREDITS", "积分不足，无法购买所选装备", 400);
    }
    return fail("HALL_SELECT_FAILED", "任务选择失败", 500);
  }
}
