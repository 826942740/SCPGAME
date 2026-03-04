import { NextRequest } from "next/server";
import { fail, ok } from "@/lib/http";
import { getPlayerIdFromRequest } from "@/lib/auth";
import { getUserByPlayerId } from "@/lib/user-store";

export async function GET(req: NextRequest) {
  const playerId = await getPlayerIdFromRequest(req);
  if (!playerId) {
    return fail("UNAUTHORIZED", "未登录", 401);
  }

  const user = await getUserByPlayerId(playerId);
  if (!user) {
    return fail("USER_NOT_FOUND", "用户不存在", 404);
  }

  return ok({
    player_id: user.player_id,
    display_name: user.display_name,
    username: user.username,
  });
}
