/**
 * 批量调用 PixelLab Pixflux API 为 SCP 收容物生成像素风图片
 *
 * 流程：中文 SCP 数据 → LLM 提取视觉外观描述 → PixelLab 生成像素画
 *
 * 用法：
 *   npx tsx scripts/generate-scp-images.ts [--size 400] [--delay 1500] [--concurrency 4] [--dry-run]
 *
 * 环境变量（从 .env.local 自动加载）：
 *   PIXELLAB_API_KEY — PixelLab API 密钥
 *   OPENAI_API_KEY / OPENAI_BASE_URL / OPENAI_MODEL — LLM 配置（用于生成英文视觉 prompt）
 */

import * as fs from "fs";
import * as path from "path";

// --------------- 配置 ---------------

const PIXELLAB_BASE = "https://api.pixellab.ai/v1";
const SCP_LIST_PATH = path.resolve(__dirname, "../data/scp-list.json");
const PROMPT_CACHE_PATH = path.resolve(__dirname, "../data/scp-prompts.json");
const OUTPUT_DIR = path.resolve(__dirname, "../public/scp-images");

interface ScpEntry {
  scp_id: string;
  project_class: string;
  special_containment: string;
}

interface CliArgs {
  size: number;
  delay: number;
  concurrency: number;
  dryRun: boolean;
}

/** SCP 编号 → 英文视觉 prompt 的缓存 */
type PromptCache = Record<string, string>;

// --------------- 工具函数 ---------------

/** 从 scp_id（如 "SCP-002 生活室"）提取编号（如 "SCP-002"） */
function extractScpNumber(scpId: string): string | null {
  const m = scpId.match(/^(SCP-\d+)/);
  return m ? m[1] : null;
}

/** 解析命令行参数 */
function parseArgs(): CliArgs {
  const args = process.argv.slice(2);
  let size = 400;
  let delay = 1500;
  let concurrency = 4;
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--size" && args[i + 1]) {
      size = parseInt(args[i + 1], 10);
      i++;
    } else if (args[i] === "--delay" && args[i + 1]) {
      delay = parseInt(args[i + 1], 10);
      i++;
    } else if (args[i] === "--concurrency" && args[i + 1]) {
      concurrency = Math.max(1, parseInt(args[i + 1], 10));
      i++;
    } else if (args[i] === "--dry-run") {
      dryRun = true;
    }
  }

  return { size, delay, concurrency, dryRun };
}

/** 加载 .env.local 中的环境变量 */
function loadEnvLocal() {
  const envPath = path.resolve(__dirname, "../.env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf-8").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

// --------------- Prompt 缓存 ---------------

function loadPromptCache(): PromptCache {
  if (fs.existsSync(PROMPT_CACHE_PATH)) {
    return JSON.parse(fs.readFileSync(PROMPT_CACHE_PATH, "utf-8"));
  }
  return {};
}

function savePromptCache(cache: PromptCache) {
  fs.writeFileSync(PROMPT_CACHE_PATH, JSON.stringify(cache, null, 2), "utf-8");
}

// --------------- LLM：中文 → 英文视觉描述 ---------------

const VISUAL_PROMPT_SYSTEM = `You are an expert at describing SCP Foundation anomalous objects for pixel art illustration.

Given a Chinese SCP entry (name + containment procedures), extract and output a concise English visual description of the object/entity itself — what it LOOKS LIKE, not how to contain it.

Rules:
- Focus on: shape, size, color, material, texture, notable visual features, any aura/glow/effect
- Keep it under 120 words
- Write as a pixel art prompt: describe the subject as an icon/sprite
- End with mood/atmosphere keywords
- If the containment text doesn't describe appearance, infer from context (e.g. "zombie virus" → a glowing vial of green liquid)
- Output ONLY the English description, no explanation`;

async function callLLM(userMessage: string): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  const baseUrl = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";

  if (!apiKey) {
    throw new Error("缺少 OPENAI_API_KEY，无法调用 LLM 生成视觉描述");
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: VISUAL_PROMPT_SYSTEM },
        { role: "user", content: userMessage },
      ],
      max_tokens: 200,
      temperature: 0.7,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`LLM API 错误 ${res.status}: ${text}`);
  }

  const data = (await res.json()) as {
    choices: { message: { content: string } }[];
  };
  return data.choices[0].message.content.trim();
}

/** 获取某个 SCP 的英文视觉 prompt（优先从缓存读，没有则调 LLM） */
async function getVisualPrompt(
  entry: ScpEntry,
  scpNumber: string,
  cache: PromptCache
): Promise<string> {
  if (cache[scpNumber]) {
    return cache[scpNumber];
  }

  const namePart = entry.scp_id.replace(/^SCP-\d+\s*/, "").trim();
  const desc = entry.special_containment.replace(/\s+/g, " ").trim().slice(0, 500);

  const userMsg = [
    `SCP编号: ${scpNumber}`,
    namePart ? `名称: ${namePart}` : "",
    `收容描述: ${desc}`,
  ]
    .filter(Boolean)
    .join("\n");

  const visualDesc = await callLLM(userMsg);

  // 写入缓存
  cache[scpNumber] = visualDesc;
  savePromptCache(cache);

  return visualDesc;
}

// --------------- PixelLab API ---------------

async function checkBalance(apiKey: string): Promise<number> {
  const res = await fetch(`${PIXELLAB_BASE}/balance`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) {
    throw new Error(`余额查询失败: ${res.status} ${res.statusText}`);
  }
  const data = (await res.json()) as { usd: number };
  return data.usd;
}

interface PixfluxResponse {
  image: { base64: string };
  usage: { usd: number };
}

async function generateImage(
  apiKey: string,
  description: string,
  size: number
): Promise<PixfluxResponse> {
  const body = {
    description,
    negative_description: "blurry, text, watermark, logo, low quality",
    image_size: { width: size, height: size },
    text_guidance_scale: 8,
    outline: "single color black outline",
    shading: "detailed shading",
    detail: "highly detailed",
    view: "side",
    no_background: true,
  };

  const res = await fetch(`${PIXELLAB_BASE}/generate-image-pixflux`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`PixelLab API 错误 ${res.status}: ${text}`);
  }

  return (await res.json()) as PixfluxResponse;
}

// --------------- 主流程 ---------------

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

interface ImageTask {
  index: number;
  scpNumber: string;
  visualPrompt: string;
  outPath: string;
}

async function main() {
  loadEnvLocal();

  const pixelLabKey = process.env.PIXELLAB_API_KEY;
  if (!pixelLabKey) {
    console.error("❌ 缺少 PIXELLAB_API_KEY 环境变量（可写在 .env.local）");
    process.exit(1);
  }

  const { size, delay, concurrency, dryRun } = parseArgs();

  // 检查 PixelLab 余额
  console.log("💰 检查 PixelLab 余额...");
  const balance = await checkBalance(pixelLabKey);
  console.log(`   余额: $${balance.toFixed(4)}`);

  // 读取 SCP 列表
  const scpList: ScpEntry[] = JSON.parse(
    fs.readFileSync(SCP_LIST_PATH, "utf-8")
  );
  console.log(`📋 共 ${scpList.length} 个 SCP 条目`);
  console.log(`🎨 图片尺寸: ${size}x${size}，并发: ${concurrency}，请求间隔: ${delay}ms`);
  if (dryRun) console.log("🔍 DRY RUN 模式 — 不会实际调用 PixelLab\n");

  // 确保输出目录存在
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  // 加载 prompt 缓存
  const promptCache = loadPromptCache();
  const cachedCount = Object.keys(promptCache).length;
  if (cachedCount > 0) {
    console.log(`📝 已缓存 ${cachedCount} 条视觉 prompt`);
  }

  // 先串行生成所有缺失的 LLM prompt（便于缓存写入，且 LLM 调用很快）
  const tasks: ImageTask[] = [];
  for (let i = 0; i < scpList.length; i++) {
    const entry = scpList[i];
    const scpNumber = extractScpNumber(entry.scp_id);
    if (!scpNumber) {
      console.log(`[${i + 1}/${scpList.length}] ⚠️  无法解析编号: ${entry.scp_id}，跳过`);
      continue;
    }

    const outPath = path.join(OUTPUT_DIR, `${scpNumber}.png`);
    if (fs.existsSync(outPath)) {
      console.log(`[${i + 1}/${scpList.length}] ⏭️  ${scpNumber} 已存在，跳过`);
      continue;
    }

    const hadCache = !!promptCache[scpNumber];
    const visualPrompt = await getVisualPrompt(entry, scpNumber, promptCache);
    const src = hadCache ? "缓存" : "LLM";
    console.log(`[${i + 1}/${scpList.length}] 📝 ${scpNumber} prompt (${src}): ${visualPrompt.slice(0, 80)}...`);

    if (dryRun) {
      console.log(`   完整 prompt: ${visualPrompt}`);
      continue;
    }

    tasks.push({ index: i, scpNumber, visualPrompt, outPath });
  }

  if (dryRun) return;

  const skipped = scpList.length - tasks.length;
  const failed: { scpId: string; error: string }[] = [];
  let generated = 0;
  let totalCost = 0;

  console.log(`\n🚀 开始并发生成 ${tasks.length} 张图片（并发 ${concurrency}）...\n`);

  // 并发池
  let cursor = 0;
  async function worker() {
    while (cursor < tasks.length) {
      const idx = cursor++;
      const task = tasks[idx];
      try {
        console.log(`[${idx + 1}/${tasks.length}] 🎨 生成 ${task.scpNumber}...`);
        const result = await generateImage(pixelLabKey!, task.visualPrompt, size);

        const buf = Buffer.from(result.image.base64, "base64");
        fs.writeFileSync(task.outPath, buf);

        totalCost += result.usage.usd;
        generated++;
        console.log(
          `[${idx + 1}/${tasks.length}] ✅ ${task.scpNumber} ($${result.usage.usd.toFixed(4)})`
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        failed.push({ scpId: task.scpNumber, error: msg });
        console.log(`[${idx + 1}/${tasks.length}] ❌ ${task.scpNumber}: ${msg}`);
      }

      // 请求间隔，避免触发限流
      if (cursor < tasks.length) {
        await sleep(delay);
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker());
  await Promise.all(workers);

  // 汇总
  console.log("\n========== 完成 ==========");
  console.log(`✅ 生成: ${generated}`);
  console.log(`⏭️  跳过: ${skipped}`);
  console.log(`❌ 失败: ${failed.length}`);
  console.log(`💰 本次花费: $${totalCost.toFixed(4)}`);

  if (failed.length > 0) {
    console.log("\n失败列表:");
    for (const f of failed) {
      console.log(`  - ${f.scpId}: ${f.error}`);
    }
  }
}

main().catch((err) => {
  console.error("脚本异常:", err);
  process.exit(1);
});
