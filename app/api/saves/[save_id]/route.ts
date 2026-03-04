import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/http";
import { requirePlayerId } from "@/lib/route-auth";
import { deleteSave, readSaveMeta, readSaveState, writeSaveState } from "@/lib/save-store";
import { SaveState } from "@/lib/types";

export async function GET(req: NextRequest, { params }: { params: { save_id: string } }) {
  try {
    const playerId = await requirePlayerId(req);
    const saveId = params.save_id;

    const [meta, state] = await Promise.all([readSaveMeta(playerId, saveId), readSaveState(playerId, saveId)]);
    return ok({ meta, state });
  } catch (err) {
    if (err instanceof Error && err.message === "UNAUTHORIZED") {
      return fail("UNAUTHORIZED", "未登录", 401);
    }
    return fail("SAVE_NOT_FOUND", "存档不存在", 404);
  }
}

export async function PUT(req: NextRequest, { params }: { params: { save_id: string } }) {
  try {
    const playerId = await requirePlayerId(req);
    const saveId = params.save_id;
    const body = (await req.json()) as { state?: SaveState };
    if (!body.state) {
      return fail("INVALID_PARAMS", "缺少 state", 400);
    }

    const next = await writeSaveState(playerId, saveId, body.state);
    return ok({ state: next });
  } catch (err) {
    if (err instanceof Error && err.message === "UNAUTHORIZED") {
      return fail("UNAUTHORIZED", "未登录", 401);
    }
    return fail("SAVE_WRITE_FAILED", "存档写入失败", 500);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { save_id: string } }) {
  try {
    const playerId = await requirePlayerId(req);
    const saveId = params.save_id;

    await deleteSave(playerId, saveId);
    return ok({ deleted: saveId });
  } catch (err) {
    if (err instanceof Error && err.message === "UNAUTHORIZED") {
      return fail("UNAUTHORIZED", "未登录", 401);
    }
    return fail("SAVE_DELETE_FAILED", "存档删除失败", 500);
  }
}
