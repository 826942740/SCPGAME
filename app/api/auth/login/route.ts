import { NextRequest } from "next/server";
import { loginRequestSchema } from "@/lib/schemas";
import { fail, ok } from "@/lib/http";
import { getUserByCredentials } from "@/lib/user-store";
import { setAuthCookie } from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = loginRequestSchema.safeParse(body);
    if (!parsed.success) {
      return fail("INVALID_PARAMS", "用户名或密码格式错误", 400);
    }

    const user = await getUserByCredentials(parsed.data.username, parsed.data.password);
    if (!user) {
      return fail("INVALID_CREDENTIALS", "用户名或密码错误", 401);
    }

    await setAuthCookie(user.player_id);
    return ok({
      player_id: user.player_id,
      display_name: user.display_name,
    });
  } catch {
    return fail("LOGIN_FAILED", "登录失败", 500);
  }
}
