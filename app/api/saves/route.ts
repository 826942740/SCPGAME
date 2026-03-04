import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/http";
import { createSaveSchema } from "@/lib/schemas";
import { requirePlayerId } from "@/lib/route-auth";
import { buildSaveId, createSave, listSaves } from "@/lib/save-store";
import { createInitialState } from "@/lib/game-engine";

export async function GET(req: NextRequest) {
  try {
    const playerId = await requirePlayerId(req);
    const saves = await listSaves(playerId);
    return ok({ saves });
  } catch (err) {
    if (err instanceof Error && err.message === "UNAUTHORIZED") {
      return fail("UNAUTHORIZED", "未登录", 401);
    }
    return fail("LIST_SAVES_FAILED", "读取存档列表失败", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const playerId = await requirePlayerId(req);
    const body = await req.json();
    const parsed = createSaveSchema.safeParse(body);
    if (!parsed.success) {
      return fail("INVALID_PARAMS", "存档名称格式错误", 400);
    }

    const saveId = buildSaveId();
    const state = createInitialState(playerId, saveId);
    const meta = await createSave(playerId, parsed.data.save_name, state);
    return ok({ meta, state }, 201);
  } catch (err) {
    if (err instanceof Error && err.message === "UNAUTHORIZED") {
      return fail("UNAUTHORIZED", "未登录", 401);
    }
    return fail("CREATE_SAVE_FAILED", "创建存档失败", 500);
  }
}
