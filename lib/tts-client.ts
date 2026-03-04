// 说话人类型
export type Speaker = "narrator" | "wang" | "li";

// 每个角色对应的 MiniMax voice_id 和 emotion
const VOICE_MAP: Record<Speaker, { voiceId: string; emotion: string }> = {
  narrator: { voiceId: "Chinese (Mandarin)_Reliable_Executive", emotion: "calm" },
  wang: { voiceId: "Chinese (Mandarin)_Gentle_Youth", emotion: "fearful" },
  li: { voiceId: "Chinese (Mandarin)_Laid_BackGirl", emotion: "happy" },
};

const TTS_HTTP_URL = "https://api.minimax.io/v1/t2a_v2";
const TTS_MODEL = "speech-2.8-hd";
const TIMEOUT_MS = 15_000;

/**
 * 调用 MiniMax HTTP TTS API 合成语音。
 *
 * 流程：POST JSON → 返回 hex 编码音频 → 解码为 Buffer
 * 无 API key 时返回空 Buffer（静默跳过）。
 */
export async function synthesizeSpeech(
  text: string,
  speaker: Speaker,
): Promise<Buffer> {
  const apiKey = process.env.MINIMAX_TTS_KEY;
  if (!apiKey) return Buffer.alloc(0);

  const voice = VOICE_MAP[speaker] ?? VOICE_MAP.narrator;

  try {
    const res = await fetch(TTS_HTTP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: TTS_MODEL,
        text,
        stream: false,
        output_format: "hex",
        voice_setting: {
          voice_id: voice.voiceId,
          speed: 1,
          vol: 1,
          pitch: 0,
          emotion: voice.emotion,
        },
        audio_setting: {
          sample_rate: 32000,
          bitrate: 128000,
          format: "mp3",
          channel: 1,
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!res.ok) {
      console.error("[TTS] HTTP 请求失败:", res.status, await res.text().catch(() => ""));
      return Buffer.alloc(0);
    }

    const json = await res.json();

    // 检查 API 返回状态
    if (json.base_resp?.status_code !== 0) {
      console.error("[TTS] API 返回错误:", json.base_resp);
      return Buffer.alloc(0);
    }

    // hex 编码的音频数据 → Buffer
    const hexAudio = json.data?.audio;
    if (!hexAudio || typeof hexAudio !== "string") {
      return Buffer.alloc(0);
    }

    return Buffer.from(hexAudio, "hex");
  } catch (err) {
    // 超时或网络错误，静默返回空
    console.error("[TTS] 合成异常:", err);
    return Buffer.alloc(0);
  }
}
