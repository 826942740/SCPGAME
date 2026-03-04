import { NextRequest, NextResponse } from "next/server";
import { requirePlayerId } from "@/lib/route-auth";
import { fail } from "@/lib/http";
import { synthesizeSpeech, Speaker } from "@/lib/tts-client";

const VALID_SPEAKERS = new Set<Speaker>(["narrator", "wang", "li"]);
const MAX_TEXT_LENGTH = 2000;

export async function POST(req: NextRequest) {
  // 认证
  try {
    await requirePlayerId(req);
  } catch {
    return fail("UNAUTHORIZED", "未登录或 token 过期", 401);
  }

  // 参数校验
  let body: { text?: string; speaker?: string };
  try {
    body = await req.json();
  } catch {
    return fail("INVALID_PARAMS", "请求体格式错误", 400);
  }

  const { text, speaker } = body;

  if (!text || typeof text !== "string" || text.length === 0) {
    return fail("INVALID_PARAMS", "text 不能为空", 400);
  }
  if (text.length > MAX_TEXT_LENGTH) {
    return fail("INVALID_PARAMS", `text 不能超过 ${MAX_TEXT_LENGTH} 字`, 400);
  }
  if (!speaker || !VALID_SPEAKERS.has(speaker as Speaker)) {
    return fail("INVALID_PARAMS", "speaker 必须是 narrator/wang/li", 400);
  }

  // 调用 TTS
  try {
    console.log("[TTS API] 调用 synthesizeSpeech, key存在:", !!process.env.MINIMAX_TTS_KEY, "speaker:", speaker, "text长度:", text.length);
    const audioBuffer = await synthesizeSpeech(text, speaker as Speaker);
    console.log("[TTS API] 合成结果:", audioBuffer.length, "bytes");

    // 无 API key 或合成失败返回空 Buffer
    if (audioBuffer.length === 0) {
      return new NextResponse(null, { status: 204 });
    }

    // Buffer → Uint8Array 以满足 BodyInit 类型要求
    return new NextResponse(new Uint8Array(audioBuffer), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Length": String(audioBuffer.length),
        "Cache-Control": "no-store",
      },
    });
  } catch {
    // TTS 失败不阻塞游戏，返回 204 No Content
    return new NextResponse(null, { status: 204 });
  }
}
