import OpenAI from "openai";
import { z } from "zod";
import { AIRatingResult, Item, Mission, RoundResult, SaveState } from "@/lib/types";
import { aiRoundResultSchema, aiRatingResultSchema2 } from "@/lib/schemas";
import { GRADE_WEIGHT } from "@/lib/constants";

const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
const baseURL = process.env.OPENAI_BASE_URL?.trim() || undefined;

const roundJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "round_index",
    "narrative",
    "event_result",
    "risk_level",
    "death_probability",
    "is_dead",
    "objective_updates",
    "available_actions",
  ],
  properties: {
    round_index: { type: "integer", minimum: 0 },
    narrative: { type: "string", minLength: 1 },
    event_result: { type: "string", minLength: 1 },
    risk_level: { type: "string", enum: ["low", "mid", "high", "extreme"] },
    death_probability: { type: "number", minimum: 0, maximum: 1 },
    is_dead: { type: "boolean" },
    objective_updates: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "description", "completed"],
        properties: {
          id: { type: "integer", minimum: 1 },
          description: { type: "string", minLength: 1 },
          completed: { type: "boolean" },
        },
      },
    },
    available_actions: { type: "array", minItems: 1, items: { type: "string", minLength: 1 } },
  },
} as const;

function extractJson(raw: string) {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < 0 || end <= start) {
    throw new Error("INVALID_JSON_RESPONSE");
  }
  return raw.slice(start, end + 1);
}

function toRiskLevel(probability: number): RoundResult["risk_level"] {
  if (probability < 0.2) return "low";
  if (probability < 0.4) return "mid";
  if (probability < 0.7) return "high";
  return "extreme";
}

function resolveEquipment(state: SaveState): Item[] {
  const itemMap = new Map(state.items_shop.map((i) => [i.id, i]));
  return state.selected_items.map((id) => itemMap.get(id)).filter(Boolean) as Item[];
}

/** 计算装备总权重（0 ~ 1.2），用于量化装备对任务难度的影响 */
export function calcEquipmentBonus(state: SaveState): number {
  const items = resolveEquipment(state);
  return items.reduce((sum, item) => sum + (GRADE_WEIGHT[item.grade] ?? 0), 0);
}

function formatEquipmentForPrompt(items: Item[]): string {
  if (items.length === 0) return "【无装备】";
  return items.map((i) => `- ${i.name}(${i.grade}级/${i.category}): ${i.description}`).join("\n");
}

function getCurrentDifficulty(state: SaveState): string {
  const mission = state.missions_board.find((m) => m.id === state.selected_mission_id);
  return mission?.difficulty ?? "medium";
}

function buildMockIntro(state: SaveState): RoundResult {
  const equipment = resolveEquipment(state);
  const equipBonus = calcEquipmentBonus(state);
  const equipNote =
    equipment.length > 0
      ? `你检查了携带的装备：${equipment.map((e) => e.name).join("、")}。`
      : "你意识到自己没有携带任何装备，必须格外谨慎。";

  // 无装备时初始风险更高
  const initDeathProb = equipBonus > 0 ? 0 : 0.05;

  return {
    round_index: 0,
    narrative: `旁白：你和队友抵达了任务区域。收容设施的走廊灯光忽明忽暗，空气中弥漫着消毒水和铁锈的混合气味。${equipNote}\n小王：这、这地方的电磁读数不太正常……建议我们先摸清楚周围环境再行动。\n小李：别磨叽了，任务目标就在前面，咱们赶紧搞定回去交差。\n旁白：通讯器传来指挥部的声音：「特工，你的任务目标已传输到终端。请谨慎行动，保持通讯畅通。」`,
    event_result: "任务开始，等待特工行动。",
    risk_level: initDeathProb > 0 ? "mid" : "low",
    death_probability: initDeathProb,
    is_dead: false,
    objective_updates: state.objectives.map((o) => ({ ...o })),
    available_actions: ["检查周围环境", "查阅任务档案", "与队友确认装备"],
  };
}

function buildMockRound(state: SaveState, playerInput: string): RoundResult {
  const nextRound = state.round_index + 1;
  const objectiveUpdates = state.objectives.map((objective) => ({ ...objective }));
  const difficulty = getCurrentDifficulty(state);
  const equipBonus = calcEquipmentBonus(state);

  // 基础难度配置
  const diffConfig: Record<string, { completionChance: number; deathMin: number; deathMax: number }> = {
    easy: { completionChance: 0.6, deathMin: 0.02, deathMax: 0.15 },
    medium: { completionChance: 0.4, deathMin: 0.05, deathMax: 0.35 },
    hard: { completionChance: 0.25, deathMin: 0.10, deathMax: 0.50 },
  };
  const baseCfg = diffConfig[difficulty] ?? diffConfig.medium;

  // 装备影响：有装备提升完成率、降低死亡率；无装备受惩罚
  const cfg = {
    completionChance: equipBonus > 0
      ? baseCfg.completionChance + equipBonus * 0.15  // 好装备提升完成率
      : baseCfg.completionChance * 0.7,               // 无装备降低完成率
    deathMin: equipBonus > 0
      ? baseCfg.deathMin * (1 - equipBonus * 0.3)     // 好装备降低最低死亡率
      : baseCfg.deathMin * 1.5,                       // 无装备提高最低死亡率
    deathMax: equipBonus > 0
      ? baseCfg.deathMax * (1 - equipBonus * 0.2)     // 好装备降低最高死亡率
      : baseCfg.deathMax * 1.3,                       // 无装备提高最高死亡率
  };

  const firstUnfinished = objectiveUpdates.find((o) => !o.completed);
  if (firstUnfinished && Math.random() < cfg.completionChance) {
    firstUnfinished.completed = true;
  }

  const deathProbability = Math.max(cfg.deathMin, Math.min(cfg.deathMax, cfg.deathMin + nextRound * 0.03 + Math.random() * (cfg.deathMax - cfg.deathMin) * 0.5));
  const isDead = Math.random() < deathProbability;

  return {
    round_index: nextRound,
    narrative: "旁白：队伍根据「" + playerInput + "」推进任务。走廊深处传来低沉的震动声。\n小王：数据显示前方异常活动在增强，我们得小心……\n小李：" + (isDead ? "卧槽卧槽快跑！这玩意不讲武德！" : "嘿嘿，小意思啦~ 跟姐走，前面有好戏看。"),
    event_result: isDead ? "关键收容失败，玩家死亡。" : "行动完成，局势继续推进。",
    risk_level: toRiskLevel(deathProbability),
    death_probability: deathProbability,
    is_dead: isDead,
    objective_updates: objectiveUpdates,
    available_actions: ["沿走廊墙壁缓慢推进，保持距离观察", "进入侧翼通道搜索可用的信息终端", "直接穿越异常区域前往目标位置"],
  };
}

function buildIntroPrompt(state: SaveState) {
  const equipment = resolveEquipment(state);
  const equipBonus = calcEquipmentBonus(state);
  const equipText = equipment.length > 0
    ? "携带装备:\n" + formatEquipmentForPrompt(equipment)
    : "【无装备 — 特工未携带任何装备】";

  const lines = [
    "你是SCP文字游戏引擎，只能输出JSON。",
    "这是任务开始（第0回合）。你需要：",
    "1. 生成开场叙事(narrative)，场景设定：该SCP收容物因某种原因（设施故障/人为破坏/异常演化等，你来具体设计）突破收容或出现在异常地点。玩家作为机动特遣队收容特工抵达现场，发现收容失效的痕迹，感知异常活动，初步判断SCP当前状态和威胁程度。场景要有起承转合，像小说的开篇章节。不要堆砌形容词，每句话都要推动情节或揭示信息。",
    "2. 明确交代SCP失控的原因和现状（它逃到哪了？造成了什么破坏？目前在做什么？），引导玩家理解：你的任务是重新收容它。叙事中介绍两位队友：小王和小李。",
    "3. 给出恰好3个建议行动(available_actions)供玩家选择，行动应围绕收容任务的第一步展开（如追踪、侦察、收集情报等）。选项不要标注风险等级，让玩家通过行动描述自行判断风险。",
    "   【物品约束】行动中涉及使用物品/工具时，只能使用：① 玩家携带的装备（见下方装备列表）② 当前场景中明确存在的环境物品。绝对不可凭空出现玩家没有的道具。",
    "",
    "## 队友系统",
    "玩家有两名队友，他们会在叙事中说话和互动：",
    "- 小王：胆小但聪明，擅长分析和发现细节。遇到危险倾向退缩，但关键时刻能给出精准判断。说话紧张时会结巴。",
    "- 小李：队里唯一的女生，胆大心细又嘴欠，喜欢用玩笑缓解紧张气氛。遇到危险反而兴奋，经常怼小王胆小，但关键时刻很靠谱。说话俏皮搞笑。",
    "narrative格式要求：用「旁白：」描述环境和事件，用「小王：」「小李：」标注队友对话。",
    "",
    "## 叙事风格",
    "旁白要简短克制，只交代关键场景变化（1-2句）。故事主要通过队友的多轮对话推进——让小王和小李用对话展现情况、暴露信息、表达分歧。",
    "像电影剧本一样：少描写，多对白。玩家通过「听」队友说话来了解局势。",
    "示例：",
    "旁白：走廊尽头传来金属刮擦声。\\n小王：等、等一下……你们听到了吗？那个频率不对。\\n小李：哟，这音效不错啊，比上次那个哭着跑的好多了~\\n小王：你能不能严肃点！这些划痕是新的，它就在附近！\\n小李：好好好，我严肃，我超严肃的。老大你说怎么办？\\n旁白：小李嘴上开着玩笑，手已经悄悄握紧了装备。",
    "4. round_index设为0，is_dead设为false",
    "5. 【关键】objective_updates必须重写每个目标的description，使其与该SCP的异常特性直接相关：",
    "   - 分析该SCP的特殊收容措施和异常性质，设计出针对性的收容步骤作为目标。",
    "   - 目标应是收容该SCP所需的具体操作，而非通用的「调查环境」「收集情报」。",
    "   - 示例（SCP-173）：① 确保所有通道部署持续观察 ② 在视线不间断的情况下接近SCP-173 ③ 将其引导回收容间并锁定",
    "   - 示例（SCP-682）：① 定位SCP-682当前位置和活动范围 ② 用强酸/高温削弱其再生能力 ③ 将其驱赶回高强度收容池",
    "   - 所有目标初始completed=false，保持原有数量不变。",
  ];

  // 装备加成量化指导
  if (equipBonus > 0) {
    lines.push(`装备加成值: ${equipBonus.toFixed(2)}（范围0~1.2，越高装备越好）`);
    lines.push("death_probability设为0，risk_level设为low");
  } else {
    lines.push("装备加成值: 0（无装备）");
    lines.push("death_probability设为0.05，risk_level设为mid。无装备出发风险更高，叙事应体现特工装备匮乏的紧张感。");
  }

  if (state.world_context) {
    lines.push("世界背景: " + state.world_context);
  }
  if (state.mission_rules) {
    lines.push("任务规则: " + state.mission_rules);
  }
  lines.push("当前目标: " + JSON.stringify(state.objectives));
  lines.push("");
  lines.push(equipText);
  lines.push("叙事中应提及特工携带的装备（或装备匮乏的困境）。");
  return lines.join("\n");
}

function buildRoundPrompt(state: SaveState, playerInput: string) {
  const difficulty = getCurrentDifficulty(state);
  const equipment = resolveEquipment(state);
  const equipText = equipment.length > 0
    ? "携带装备:\n" + formatEquipmentForPrompt(equipment)
    : "【无装备 — 特工未携带任何装备，叙事应体现装备匮乏带来的困难】";
  const prevDeathProb = state.death_probability;

  const lines = [
    "你是SCP文字游戏引擎，只能输出JSON。",
    "",
    "## 核心规则",
    "- 目标completed只能从false变true，不可回退",
    "- 大部分回合不会完成目标，只有当玩家行动确实直接推进了某个目标时才标记完成",
    "- 每回合最多完成1个目标，保守/犹豫的行动通常不推进目标",
    "- objective_updates必须包含所有目标的完整快照（含未完成的），不能只返回变动的",
    "- death_probability必须基于当前局势合理给出",
    "- 三个available_actions必须有明确的风险差异：一个安全保守、一个中等风险中等收益、一个高风险高收益",
    "- 【物品约束】行动选项中涉及使用物品/工具时，只能使用：① 玩家携带的装备（见下方装备列表）② 叙事中已出现的环境物品。绝对禁止凭空出现玩家没有的道具或装备。",
    "",
    "## 难度约束 — " + difficulty,
    "easy: 风险通常较低，但错误决策仍会升级风险。death_probability建议范围0-0.3",
    "medium: 中等风险，异常事件频发。death_probability建议范围0.1-0.6",
    "hard: 高压环境，失误容错极低。death_probability建议范围0.2-0.9",
    "",
    "## 死亡判定规则（极其重要！）",
    "你是唯一的死亡裁判。当玩家应当死亡时，你必须设置is_dead=true并在narrative中详细描述死亡经过。",
    "- 当death_probability >= 0.5且玩家选择高风险行动 → 大概率应判定死亡",
    "- 当death_probability >= 0.7 → 除非玩家选择了最保守的行动，否则应判定死亡",
    "- 当death_probability >= 0.9 → 几乎必定死亡，只有极其出色的决策才能幸存",
    "- 错误的行动、鲁莽的决策、忽视危险信号都应显著提高死亡概率",
    "- 死亡时narrative必须具体描述死因（如被SCP异常杀死、收容失败导致的事故等），不能莫名其妙地死",
    "- 上一回合death_probability: " + prevDeathProb + "（不能无理由大幅降低，只能通过玩家的安全行动降低）",
    "",
    "## 装备影响",
    "装备加成值: " + calcEquipmentBonus(state).toFixed(2) + "（范围0~1.2，0=无装备，越高装备越好）",
    equipText,
    "装备加成对 death_probability 的量化影响：",
    "- 加成>0.5: death_probability 应比基准降低 20-30%",
    "- 加成0.2-0.5: death_probability 应比基准降低 10-15%",
    "- 加成=0（无装备）: death_probability 应比基准提高 30-50%，叙事体现装备匮乏困境",
    "装备还影响可选行动：有侦测装备可发现更多线索，防护装备降低风险行动的死亡率。",
    "",
    "## 行动差异化",
    "三个选项本质上有风险梯度差异（保守/中等/激进），但选项文本中绝对不能直接标注风险等级！",
    "不要写「（安全）」「（中等风险）」「（高风险）」这样的括号提示。",
    "玩家应通过行动描述本身来感知风险，例如「绕道从通风管道撤离」vs「正面穿过异常区域」。",
    "玩家选择高风险行动时，death_probability应明显升高。",
    "玩家选择保守行动时，目标推进可能较慢或不推进。",
    "",
    "## 队友系统",
    "玩家有两名队友，他们会在叙事中说话和互动：",
    "- 小王：胆小但聪明，擅长分析和发现细节。遇到危险倾向退缩，但关键时刻能给出精准判断。说话紧张时会结巴。",
    "- 小李：队里唯一的女生，胆大心细又嘴欠，喜欢用玩笑缓解紧张气氛。遇到危险反而兴奋，经常怼小王胆小，但关键时刻很靠谱。说话俏皮搞笑。",
    "narrative格式：用「旁白：」描述环境和事件，用「小王：」「小李：」标注队友对话。",
    "队友对玩家的行动会有不同反应——小王倾向分析风险，小李倾向用玩笑催促行动。",
    "高危时小王会紧张警告，小李反而兴奋想冲；安全时小王会放松分析，小李会吐槽无聊。",
    "",
    "## 叙事风格",
    "旁白要简短克制，只交代关键场景变化（1-2句）。故事主要通过队友的多轮对话推进——让小王和小李用对话展现情况、暴露信息、表达分歧。",
    "像电影剧本一样：少描写，多对白。玩家通过「听」队友说话来了解局势。",
    "",
    "## 叙事质量要求",
    "- 衔接上一回合的情节，形成连贯故事线",
    "- 用具体细节而非笼统描述（不要写「异常活动增强」，要写具体发生了什么异常）",
    "- 核心剧情线：SCP已失控/逃脱，玩家的任务是重新收容它。所有叙事和目标推进都应围绕追踪、接近、理解、重新收容这条主线展开。",
    "- SCP的异常特性应在叙事中具体体现，成为收容行动的阻碍和挑战（而非抽象的「异常活动」）。",
  ];
  if (state.world_context) {
    lines.push("", "世界背景: " + state.world_context);
  }
  if (state.mission_rules) {
    lines.push("任务规则: " + state.mission_rules);
  }
  lines.push(
    "",
    "当前回合(服务端): " + state.round_index,
    "当前目标: " + JSON.stringify(state.objectives),
    "玩家输入: " + playerInput,
  );
  return lines.join("\n");
}

async function callOpenAIRound(state: SaveState, playerInput: string): Promise<RoundResult> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return buildMockRound(state, playerInput);
  }

  const client = new OpenAI({ apiKey, baseURL });
  const prompt = buildRoundPrompt(state, playerInput);

  try {
    const response = await client.responses.create({
      model,
      input: [
        {
          role: "user",
          content: [{ type: "input_text", text: prompt }],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "round_result",
          strict: true,
          schema: roundJsonSchema,
        },
      },
    } as never);

    const outputText = (response as { output_text?: string }).output_text;
    if (!outputText) {
      throw new Error("EMPTY_AI_RESPONSE");
    }

    const json = JSON.parse(extractJson(outputText));
    return aiRoundResultSchema.parse(json);
  } catch {
    // Fallback for OpenAI-compatible providers that do not fully support Responses API.
    const completion = await client.chat.completions.create({
      model,
      messages: [
        {
          role: "system",
          content: "\u4F60\u662FSCP\u6587\u5B57\u6E38\u620F\u5F15\u64CE\u3002\u5FC5\u987B\u53EA\u8F93\u51FA\u5408\u6CD5JSON\uFF0C\u4E0D\u8981\u8F93\u51FAMarkdown\u3002",
        },
        {
          role: "user",
          content: prompt,
        },
      ],
      response_format: { type: "json_object" },
      temperature: 0.7,
    } as never);

    const content = completion.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("EMPTY_AI_RESPONSE");
    }

    const json = JSON.parse(extractJson(content));
    return aiRoundResultSchema.parse(json);
  }
}

async function callOpenAIIntro(state: SaveState): Promise<RoundResult> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return buildMockIntro(state);
  }

  const client = new OpenAI({ apiKey, baseURL });
  const prompt = buildIntroPrompt(state);

  try {
    const response = await client.responses.create({
      model,
      input: [
        {
          role: "user",
          content: [{ type: "input_text", text: prompt }],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "round_result",
          strict: true,
          schema: roundJsonSchema,
        },
      },
    } as never);

    const outputText = (response as { output_text?: string }).output_text;
    if (!outputText) {
      throw new Error("EMPTY_AI_RESPONSE");
    }

    const json = JSON.parse(extractJson(outputText));
    return aiRoundResultSchema.parse(json);
  } catch {
    const completion = await client.chat.completions.create({
      model,
      messages: [
        {
          role: "system",
          content: "\u4F60\u662FSCP\u6587\u5B57\u6E38\u620F\u5F15\u64CE\u3002\u5FC5\u987B\u53EA\u8F93\u51FA\u5408\u6CD5JSON\uFF0C\u4E0D\u8981\u8F93\u51FAMarkdown\u3002",
        },
        {
          role: "user",
          content: prompt,
        },
      ],
      response_format: { type: "json_object" },
      temperature: 0.7,
    } as never);

    const content = completion.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("EMPTY_AI_RESPONSE");
    }

    const json = JSON.parse(extractJson(content));
    return aiRoundResultSchema.parse(json);
  }
}

function validateRound(data: unknown): RoundResult {
  return aiRoundResultSchema.parse(data);
}

export async function callIntroAIWithRetry(state: SaveState): Promise<RoundResult> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const round = await callOpenAIIntro(state);
      return validateRound(round);
    } catch (err) {
      lastError = err;
    }
  }

  if (lastError instanceof z.ZodError) {
    throw new Error("AI_SCHEMA_INVALID: " + lastError.message);
  }

  if (lastError instanceof Error) {
    throw lastError;
  }

  throw new Error("AI_CALL_FAILED");
}

export async function callRoundAIWithRetry(state: SaveState, playerInput: string): Promise<RoundResult> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const round = await callOpenAIRound(state, playerInput);
      return validateRound(round);
    } catch (err) {
      lastError = err;
    }
  }

  if (lastError instanceof z.ZodError) {
    throw new Error("AI_SCHEMA_INVALID: " + lastError.message);
  }

  if (lastError instanceof Error) {
    throw lastError;
  }

  throw new Error("AI_CALL_FAILED");
}

// ====== AI 任务简报 ======

/** 无 API key 时的 mock 简报 */
function buildMockBriefing(mission: Mission, items: Item[]): string {
  const topItems = items.slice(0, 3);
  const itemNames = topItems.map((i) => i.name).join("、");
  return [
    `旁白：警报响起，指挥部紧急通报——${mission.title}的收容单元出现异常，收容协议可能已经失效，需要机动特遣队立即前往处置。`,
    `小王：我、我刚查了档案……这个项目等级是${mission.difficulty === "easy" ? "安全" : mission.difficulty === "medium" ? "欧几里得" : "Keter"}级别的，收容失效后果很严重。我建议带上${itemNames}，有备无患。`,
    `小李：哎呀，带那么多东西干嘛，显得咱多没自信似的~`,
    `小王：你上次轻装上阵差点没回来……`,
    `小李：那不是回来了嘛哈哈哈！老大，时间紧迫你来拍板吧~`,
  ].join("\n");
}

/** 构建简报 prompt：让 AI 以旁白+队友对话讨论任务和装备推荐 */
function buildBriefingPrompt(mission: Mission, items: Item[], credits: number): string {
  const equipList = items
    .map((i) => `- ${i.name}（${i.grade}级/${i.category}，${i.cost}积分）：${i.description}`)
    .join("\n");

  return [
    "你是SCP基金会任务简报系统。请用旁白+队友对话的形式，为即将出发的特工小队生成一段任务简报。",
    "",
    "## 输出格式",
    "直接输出纯文本对话，不要输出JSON。用「旁白：」「小王：」「小李：」标注说话人。",
    "",
    "## 队友性格",
    "- 小王：胆小但聪明，擅长分析，紧张时会结巴。会根据任务难度认真推荐装备。",
    "- 小李：队里的搞笑女生，觉得带太多装备是累赘，会用玩笑吐槽，但最后会尊重老大的决定。",
    "",
    "## 要求",
    "1. 旁白先交代紧急情况：该SCP因某种具体原因（设施故障/人为破坏/异常演化/收容协议失效等，你来设计）突破收容或出现异常活动，需要机动特遣队紧急出动。要具体说明发生了什么（比如「3小时前Site-19的电力系统异常，SCP-029的牢房气锁门全部解锁」），而非笼统的「任务目标是收容XXX」。",
    "2. 小王根据情况分析风险（这个SCP的异常特性会带来什么威胁），并根据装备商店列表推荐 1-3 件最适合应对这个SCP的装备（要说具体名字和原因）",
    "3. 小李用搞笑的方式发表不同意见（觉得不用带那么多/某件就够了/吐槽小王太谨慎）",
    "4. 如果玩家积分为0，小王应该提到没积分买装备，需要空手上",
    "5. 对话自然简短，总共 4-6 轮对话，像电影里接到紧急任务后出发前的准备场景",
    "",
    "## 任务信息",
    `任务：${mission.title}`,
    `难度：${mission.difficulty === "easy" ? "简单" : mission.difficulty === "medium" ? "中等" : "困难"}`,
    `描述：${mission.description}`,
    `基础奖励：${mission.reward} 积分`,
    "",
    `## 玩家当前积分：${credits}`,
    "",
    "## 装备商店（可选，最多带3件）",
    equipList,
  ].join("\n");
}

/** 调用 AI 生成任务简报（纯文本，非 JSON） */
async function callOpenAIBriefing(mission: Mission, items: Item[], credits: number): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return buildMockBriefing(mission, items);
  }

  const client = new OpenAI({ apiKey, baseURL });
  const prompt = buildBriefingPrompt(mission, items, credits);

  try {
    const completion = await client.chat.completions.create({
      model,
      messages: [
        { role: "system", content: "你是SCP基金会任务简报系统。只输出旁白和队友对话，不输出JSON或Markdown。" },
        { role: "user", content: prompt },
      ],
      temperature: 0.8,
    } as never);

    const content = completion.choices?.[0]?.message?.content;
    if (!content) throw new Error("EMPTY_AI_RESPONSE");
    return content.trim();
  } catch (err) {
    console.error("[AI] 简报生成失败，回退 mock:", err);
    return buildMockBriefing(mission, items);
  }
}

/** 调用 AI 生成任务简报（最多 2 次尝试） */
export async function callBriefingAIWithRetry(mission: Mission, items: Item[], credits: number): Promise<string> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await callOpenAIBriefing(mission, items, credits);
    } catch {
      // 重试
    }
  }
  return buildMockBriefing(mission, items);
}

// ====== AI 任务终章（成功时队友吹捧 + 旁白回顾） ======

/** 无 API key 时的 mock 终章 */
function buildMockFinale(state: SaveState): string {
  const mission = state.missions_board.find((m) => m.id === state.selected_mission_id);
  const title = mission?.title ?? "未知目标";
  return [
    `旁白：${title} 收容行动完成，小队安全撤离。`,
    `小王：老大你刚才那个判断太关键了！`,
    `小李：哈哈小王你刚才腿都在抖~ 不过老大确实牛！回去我请奶茶！`,
    `旁白：三人踏上了返回基地的路。又一次，他们活着回来了。`,
  ].join("\n");
}

/** 构建终章 prompt：队友吹捧 + 旁白惊险回顾 */
function buildFinalePrompt(state: SaveState, roundNarrative: string): string {
  const mission = state.missions_board.find((m) => m.id === state.selected_mission_id);
  const title = mission?.title ?? "未知目标";
  const description = mission?.description ?? "";
  const round = state.round_index;

  // 提取最近几轮对话作为上下文
  const recentContext = state.ai_context
    .slice(-8)
    .map((t) => `[${t.role}] ${t.content.slice(0, 300)}`)
    .join("\n");

  return [
    "你是SCP基金会任务叙事系统。任务刚刚成功完成，请生成一段精彩的终章叙事。",
    "",
    "## 输出格式",
    "直接输出纯文本对话，不要输出JSON。用「旁白：」「小王：」「小李：」标注说话人。",
    "",
    "## 队友性格",
    "- 小王：胆小但聪明，紧张时结巴。现在任务成功了会很激动，疯狂夸老大（玩家）。",
    "- 小李：队里的搞笑女生，嘴欠但靠谱。会用各种搞笑方式吹捧老大，同时不忘怼小王。",
    "",
    "## 要求（简短！总共不超过4-5句）",
    "1. 旁白一句话交代任务完成",
    "2. 小王夸老大一句（提一个关键决策）",
    "3. 小李搞笑附和一句（可以顺便怼小王）",
    "4. 旁白一句收尾（小队撤离的画面）",
    "5. 不要长篇大论，像电影结尾的几句轻松对话就够了",
    "",
    "## 任务信息",
    `任务：${title}`,
    `描述：${description}`,
    `总共用了 ${round} 个回合`,
    "",
    "## 刚才最后一轮发生了什么",
    roundNarrative,
    "",
    "## 最近对话记录",
    recentContext,
  ].join("\n");
}

/** 调用 AI 生成任务终章 */
async function callOpenAIFinale(state: SaveState, roundNarrative: string): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return buildMockFinale(state);
  }

  const client = new OpenAI({ apiKey, baseURL });
  const prompt = buildFinalePrompt(state, roundNarrative);

  try {
    const completion = await client.chat.completions.create({
      model,
      messages: [
        { role: "system", content: "你是SCP基金会任务叙事系统。只输出旁白和队友对话，不输出JSON或Markdown。语气轻松搞笑。" },
        { role: "user", content: prompt },
      ],
      temperature: 0.9,
    } as never);

    const content = completion.choices?.[0]?.message?.content;
    if (!content) throw new Error("EMPTY_AI_RESPONSE");
    return content.trim();
  } catch (err) {
    console.error("[AI] 终章生成失败，回退 mock:", err);
    return buildMockFinale(state);
  }
}

/** 调用 AI 生成终章（最多 2 次尝试） */
export async function callFinaleAIWithRetry(state: SaveState, roundNarrative: string): Promise<string> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await callOpenAIFinale(state, roundNarrative);
    } catch {
      // 重试
    }
  }
  return buildMockFinale(state);
}

// ====== AI 评级 ======

const ratingJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["rating", "rating_reason", "summary"],
  properties: {
    rating: { type: "string", enum: ["S", "A", "B", "C"] },
    rating_reason: { type: "string", minLength: 1 },
    summary: { type: "string", minLength: 1 },
  },
} as const;

/** 基于回合数的 mock 评级（兜底逻辑） */
function buildMockRating(state: SaveState): AIRatingResult {
  const round = state.round_index;
  if (round <= 4) {
    return { rating: "S", rating_reason: "高效完成任务，关键决策表现优秀。", summary: "特工以极高效率完成了收容任务，展现了卓越的判断力。" };
  }
  if (round <= 8) {
    return { rating: "A", rating_reason: "较高效率完成任务，过程稳定。", summary: "任务顺利完成，特工表现稳健，收容目标已达成。" };
  }
  if (round <= 12) {
    return { rating: "B", rating_reason: "完成任务但耗时较长。", summary: "任务完成，但过程中耗费了较多时间和资源。" };
  }
  return { rating: "C", rating_reason: "完成任务但风险控制较弱。", summary: "任务勉强完成，特工在多处决策中暴露了风险控制不足的问题。" };
}

/** 构建评级 prompt，把对话历史、难度、装备、回合数交给 AI 评审 */
function buildRatingPrompt(state: SaveState): string {
  const difficulty = getCurrentDifficulty(state);
  const equipBonus = calcEquipmentBonus(state);
  const round = state.round_index;

  // 提取对话摘要
  const contextSummary = state.ai_context
    .map((t) => `[${t.role}] ${t.content.slice(0, 200)}`)
    .join("\n");

  const lines = [
    "你是SCP基金会任务评审官，根据特工的任务表现给出评级。只能输出JSON。",
    "",
    "## 评级标准",
    "- S级：决策精准、高效完成、风险控制优秀",
    "- A级：整体表现良好、效率较高、偶有小失误",
    "- B级：任务完成但效率一般、有明显失误或犹豫",
    "- C级：勉强完成、多次冒险或低效行动",
    "",
    "## 评审维度",
    "1. 效率：总回合数 " + round + "（越少越好）",
    "2. 决策质量：是否做出了合理的风险权衡",
    "3. 装备利用：装备加成值 " + equipBonus.toFixed(2) + "（0=无装备）",
    "4. 难度：" + difficulty,
    "",
    "## 任务对话记录",
    contextSummary,
    "",
    "## 输出格式",
    "rating: S/A/B/C 之一",
    "rating_reason: 1-2句评语，说明为什么给这个评级",
    "summary: 2-3句任务总结，概括特工的关键行动和最终结果",
  ];
  return lines.join("\n");
}

async function callOpenAIRating(state: SaveState): Promise<AIRatingResult> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return buildMockRating(state);
  }

  const client = new OpenAI({ apiKey, baseURL });
  const prompt = buildRatingPrompt(state);

  try {
    const response = await client.responses.create({
      model,
      input: [
        {
          role: "user",
          content: [{ type: "input_text", text: prompt }],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "rating_result",
          strict: true,
          schema: ratingJsonSchema,
        },
      },
    } as never);

    const outputText = (response as { output_text?: string }).output_text;
    if (!outputText) {
      throw new Error("EMPTY_AI_RESPONSE");
    }

    const json = JSON.parse(extractJson(outputText));
    return aiRatingResultSchema2.parse(json);
  } catch {
    // 降级到 Chat Completions
    const completion = await client.chat.completions.create({
      model,
      messages: [
        { role: "system", content: "你是SCP基金会任务评审官。必须只输出合法JSON，不要输出Markdown。" },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_object" },
      temperature: 0.5,
    } as never);

    const content = completion.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("EMPTY_AI_RESPONSE");
    }

    const json = JSON.parse(extractJson(content));
    return aiRatingResultSchema2.parse(json);
  }
}

/** 调用 AI 评级（最多 2 次尝试），失败时回退 mock */
export async function callRatingAIWithRetry(state: SaveState): Promise<AIRatingResult> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await callOpenAIRating(state);
    } catch (err) {
      lastError = err;
    }
  }

  // 评级失败不应阻断流程，回退 mock
  console.error("AI 评级失败，回退 mock 评级:", lastError);
  return buildMockRating(state);
}
