"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Objective } from "@/lib/types";

type SaveMeta = {
  save_id: string;
  save_name: string;
  updated_at: string;
};

type Mission = {
  id: string;
  difficulty: "easy" | "medium" | "hard";
  title: string;
  description: string;
  reward: number;
};

type Item = {
  id: string;
  grade: string;
  category: string;
  name: string;
  description: string;
  cost: number;
};

type SaveState = {
  game_state: "hall" | "mission_active" | "mission_result";
  missions_board: Mission[];
  items_shop: Item[];
  selected_mission_id: string | null;
  selected_items: string[];
  objectives: Objective[];
  round_index: number;
  risk_level: "low" | "mid" | "high" | "extreme";
  credits: number;
  mission_result: {
    success: boolean;
    rating: string | null;
    rating_reason: string | null;
    final_reward: number;
    summary: string;
  } | null;
  ai_context: { role: string; content: string }[];
  completed_scps?: { scp_id: string; weakness: string }[];
};

type ChatMessage = {
  role: "player" | "ai" | "system";
  text: string;
  actions?: string[];
};

type ApiResponse<T> = { data?: T; error?: { code: string; message: string } };

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  const json = (await res.json()) as ApiResponse<T>;
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || "请求失败");
  }
  if (!json.data) {
    throw new Error("响应缺少 data");
  }
  return json.data;
}

const DIFFICULTY_LABEL: Record<string, string> = {
  easy: "简单",
  medium: "中等",
  hard: "困难",
};

const RISK_LABEL: Record<string, string> = {
  low: "安全",
  mid: "警戒",
  high: "危险",
  extreme: "致命",
};

const CATEGORY_LABEL: Record<string, string> = {
  "\u9632\u62A4": "\u9632\u62A4",
  "\u6536\u5BB9": "\u6536\u5BB9",
  "\u4FA6\u6D4B": "\u4FA6\u6D4B",
  "\u6218\u672F": "\u6218\u672F",
  "\u533B\u7597": "\u533B\u7597",
  "\u4FE1\u606F": "\u4FE1\u606F",
};

function DifficultyBadge({ d }: { d: string }) {
  const cls =
    d === "easy"
      ? "badge badge-easy"
      : d === "medium"
        ? "badge badge-medium"
        : "badge badge-hard";
  return <span className={cls}>{DIFFICULTY_LABEL[d] || d}</span>;
}

function GradeBadge({ g }: { g: string }) {
  const cls = `badge badge-grade-${g}`;
  return <span className={cls}>{g}</span>;
}

function Spinner({ text }: { text?: string }) {
  return (
    <div className="loading-spinner">
      <div className="spinner" />
      <div className="loading-text">{text || "加载中"}</div>
    </div>
  );
}

/** 叙事段落：按说话人拆分后的单个片段 */
type NarrativeSegment = {
  speaker: "narrator" | "wang" | "li";
  text: string;
};

/** 说话人中文标签 */
const SPEAKER_LABEL: Record<NarrativeSegment["speaker"], string> = {
  narrator: "旁白",
  wang: "小王",
  li: "小李",
};

/**
 * 把 AI 叙事文本按说话人标记拆成多个段落。
 *
 * AI 输出可能整段在一行里，说话人标记嵌在文本中间，例如：
 *   "旁白\n你们三人...。小王：老大...！小李：冲！旁白：门开了..."
 *
 * 处理方式：
 *   1. 先把「旁白」独占一行的格式统一成「旁白：」
 *   2. 用正则在文本任意位置找所有「旁白：/小王：/小李：」标记
 *   3. 按标记位置切分成独立段落
 */
function parseNarrativeSegments(text: string): NarrativeSegment[] {
  // 统一格式：「旁白/小王/小李」独占一行 → 加冒号，这样后续只需匹配冒号格式
  const normalized = text.replace(/(^|\n)\s*(旁白|小王|小李)\s*\n/g, "$1$2：");

  // 在文本任意位置匹配说话人标记（旁白：/ 小王：/ 小李：）
  const markerRe = /(?:旁白|小王|小李)[：:]/g;
  const markers: { index: number; end: number; speaker: NarrativeSegment["speaker"] }[] = [];

  let m;
  while ((m = markerRe.exec(normalized)) !== null) {
    const s = m[0];
    let speaker: NarrativeSegment["speaker"] = "narrator";
    if (s.startsWith("小王")) speaker = "wang";
    else if (s.startsWith("小李")) speaker = "li";
    markers.push({ index: m.index, end: m.index + s.length, speaker });
  }

  // 没有任何标记，整段当旁白
  if (markers.length === 0) {
    return [{ speaker: "narrator", text: normalized.trim() }];
  }

  const segments: NarrativeSegment[] = [];

  // 第一个标记前的内容归旁白
  const before = normalized.slice(0, markers[0].index).trim();
  if (before) {
    segments.push({ speaker: "narrator", text: before });
  }

  // 每个标记到下一个标记之间的内容
  for (let i = 0; i < markers.length; i++) {
    const contentEnd = i + 1 < markers.length ? markers[i + 1].index : normalized.length;
    const content = normalized.slice(markers[i].end, contentEnd).trim();
    if (content) {
      segments.push({ speaker: markers[i].speaker, text: content });
    }
  }

  // 兜底
  if (segments.length === 0) {
    return [{ speaker: "narrator", text }];
  }

  return segments;
}

/** Extract narrative from an assistant message content string */
function extractNarrative(content: string): string {
  try {
    const parsed = JSON.parse(content);
    if (parsed.narrative) return parsed.narrative;
  } catch {
    // not JSON
  }
  return content;
}

/** Extract available_actions from an assistant message content string */
function extractActions(content: string): string[] {
  try {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed.available_actions)) return parsed.available_actions;
  } catch {
    // not JSON
  }
  return [];
}

/** Build chat messages from ai_context history */
function buildChatFromContext(aiContext: { role: string; content: string }[]): ChatMessage[] {
  const msgs: ChatMessage[] = [];
  for (const turn of aiContext) {
    if (turn.role === "player") {
      msgs.push({ role: "player", text: turn.content });
    } else if (turn.role === "assistant") {
      msgs.push({
        role: "ai",
        text: extractNarrative(turn.content),
        actions: extractActions(turn.content),
      });
    }
    // skip system messages from ai_context
  }
  return msgs;
}

export default function ConsolePage() {
  const [displayName, setDisplayName] = useState<string>("");
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [saveId, setSaveId] = useState<string>("");
  const [state, setState] = useState<SaveState | null>(null);
  const [selectedMissionId, setSelectedMissionId] = useState<string>("");
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [playerInput, setPlayerInput] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 大厅三阶段：选任务 → 简报 → 选装备
  const [hallPhase, setHallPhase] = useState<"missions" | "briefing" | "equip">("missions");
  const [briefingText, setBriefingText] = useState<string>("");

  // Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [objectivesExpanded, setObjectivesExpanded] = useState(false);
  const [codexExpanded, setCodexExpanded] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
  // Track previous game_state to detect transitions into mission_active
  const prevGameState = useRef<string | null>(null);

  // TTS 语音状态
  const [ttsEnabled, setTtsEnabled] = useState(false);
  // 当前正在播放的消息索引和段落索引（-1 表示未播放）
  const [playingMsgIdx, setPlayingMsgIdx] = useState(-1);
  const [playingSegIdx, setPlayingSegIdx] = useState(-1);
  // 渐进揭示：TTS 播放时段落逐个出现（null=正常显示所有）
  const [ttsReveal, setTtsReveal] = useState<{ target: number; count: number } | null>(null);
  // 用 ref 追踪当前 Audio 实例和中止控制器，方便随时停止
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const ttsEnabledRef = useRef(false);
  // 待播放的 TTS 信息，由 sync effect 写入、由 chatMessages effect 消费
  const pendingTtsRef = useRef<{ segments: { speaker: "narrator" | "wang" | "li"; text: string }[]; narrative: string } | null>(null);

  // 从 localStorage 恢复 TTS 开关状态
  useEffect(() => {
    const saved = localStorage.getItem("scp_tts_enabled");
    if (saved === "true") {
      setTtsEnabled(true);
      ttsEnabledRef.current = true;
    }
  }, []);

  // 停止当前 TTS 播放
  const stopTts = useCallback(() => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current = null;
    }
    setPlayingMsgIdx(-1);
    setPlayingSegIdx(-1);
    setTtsReveal(null);
  }, []);

  // 切换 TTS 开关
  const toggleTts = useCallback(() => {
    setTtsEnabled((prev) => {
      const next = !prev;
      localStorage.setItem("scp_tts_enabled", String(next));
      ttsEnabledRef.current = next;
      if (!next) stopTts();
      return next;
    });
  }, [stopTts]);

  /**
   * 对一条 AI 消息的所有段落：并行 fetch 音频，顺序播放。
   * msgIdx 用于标记当前播放的是哪条消息。
   */
  const playTtsForMessage = useCallback(
    async (segments: { speaker: "narrator" | "wang" | "li"; text: string }[], msgIdx: number) => {
      // 中止之前的播放
      stopTts();

      if (!ttsEnabledRef.current || segments.length === 0) return;

      // 开启渐进揭示：隐藏所有段落，显示"准备语音中..."
      setTtsReveal({ target: msgIdx, count: 0 });

      const controller = new AbortController();
      ttsAbortRef.current = controller;

      // 并行 fetch 所有段落的音频
      console.log("[TTS] 开始 fetch 音频, 段落数:", segments.length);
      const audioPromises = segments.map(async (seg, idx) => {
        try {
          const res = await fetch("/api/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: seg.text, speaker: seg.speaker }),
            signal: controller.signal,
          });
          console.log(`[TTS] 段落${idx} fetch 结果: status=${res.status}, speaker=${seg.speaker}`);
          // 204 = 无音频（无 key 或失败）
          if (res.status === 204 || !res.ok) return null;
          const blob = await res.blob();
          console.log(`[TTS] 段落${idx} blob 大小: ${blob.size} bytes`);
          if (blob.size === 0) return null;
          return URL.createObjectURL(blob);
        } catch (e) {
          console.error(`[TTS] 段落${idx} fetch 失败:`, e);
          return null;
        }
      });

      const audioUrls = await Promise.all(audioPromises);
      console.log("[TTS] 全部 fetch 完成, 有效音频数:", audioUrls.filter(Boolean).length);

      // 被中止了就不播放，恢复显示所有内容
      if (controller.signal.aborted) {
        audioUrls.forEach((u) => u && URL.revokeObjectURL(u));
        setTtsReveal(null);
        return;
      }

      // 顺序播放每段音频
      for (let i = 0; i < audioUrls.length; i++) {
        if (controller.signal.aborted || !ttsEnabledRef.current) break;

        // 揭示当前段落文字（不管有没有音频都显示）
        setTtsReveal({ target: msgIdx, count: i + 1 });

        const url = audioUrls[i];
        if (!url) continue; // 该段获取失败，跳过播放（文字已显示）

        setPlayingMsgIdx(msgIdx);
        setPlayingSegIdx(i);

        console.log(`[TTS] 播放段落 ${i}, url:`, url);
        await new Promise<void>((resolve) => {
          const audio = new Audio(url);
          ttsAudioRef.current = audio;
          audio.onended = () => {
            console.log(`[TTS] 段落 ${i} 播放完毕`);
            URL.revokeObjectURL(url);
            resolve();
          };
          audio.onerror = (e) => {
            console.error(`[TTS] 段落 ${i} 播放错误:`, e);
            URL.revokeObjectURL(url);
            resolve();
          };
          audio.play().catch((e) => {
            console.error(`[TTS] 段落 ${i} play() 被拒绝:`, e);
            URL.revokeObjectURL(url);
            resolve();
          });
        });
      }

      // 播完：显示所有段落，清除高亮
      setTtsReveal(null);
      if (!controller.signal.aborted) {
        setPlayingMsgIdx(-1);
        setPlayingSegIdx(-1);
      }

      // 清理剩余未播放的 URL
      audioUrls.forEach((u) => u && URL.revokeObjectURL(u));
    },
    [stopTts],
  );

  const selectedMission = useMemo(
    () => state?.missions_board.find((m) => m.id === selectedMissionId) ?? null,
    [state?.missions_board, selectedMissionId],
  );

  const loadMe = useCallback(async () => {
    const data = await api<{ display_name: string }>("/api/auth/me");
    setDisplayName(data.display_name);
  }, []);

  const loadSaves = useCallback(async () => {
    const data = await api<{ saves: SaveMeta[] }>("/api/saves");
    setSaves(data.saves);
    setSaveId((prev) => prev || data.saves[0]?.save_id || "");
  }, []);

  const loadSave = useCallback(async (id: string) => {
    const data = await api<{ state: SaveState }>(`/api/saves/${id}`);
    setState(data.state);
    setSelectedMissionId(data.state.selected_mission_id ?? "");
    setSelectedItems(data.state.selected_items ?? []);
    // 切换存档或刷新时重置大厅阶段
    setHallPhase("missions");
    setBriefingText("");
  }, []);

  const refreshCurrentSave = useCallback(async () => {
    if (!saveId) return;
    await loadSave(saveId);
  }, [loadSave, saveId]);

  // Initialize chat when entering mission_active
  useEffect(() => {
    if (state?.game_state === "mission_active" && prevGameState.current !== "mission_active") {
      setChatMessages(buildChatFromContext(state.ai_context));
      // 同步记录当前 ai_context 长度，防止 sync effect 重复触发
      prevAiCtxLen.current = state.ai_context.length;

      // 从大厅进入任务（不是页面刷新恢复）时，触发开场叙事 TTS
      if (prevGameState.current === "hall" && ttsEnabledRef.current && state.ai_context.length > 0) {
        for (let i = state.ai_context.length - 1; i >= 0; i--) {
          if (state.ai_context[i].role === "assistant") {
            const narrative = extractNarrative(state.ai_context[i].content);
            if (narrative) {
              pendingTtsRef.current = { segments: parseNarrativeSegments(narrative), narrative };
            }
            break;
          }
        }
      }
    }
    prevGameState.current = state?.game_state ?? null;
  }, [state?.game_state, state?.ai_context]);

  // TTS 渐进揭示时自动滚动：段落出现时、TTS 结束时都要滚到底部
  const prevTtsRevealRef = useRef<typeof ttsReveal>(null);
  useEffect(() => {
    // 只在 TTS 进行中或刚结束时滚动（排除初始渲染的 null→null）
    if (ttsReveal !== null || prevTtsRevealRef.current !== null) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
    prevTtsRevealRef.current = ttsReveal;
  }, [ttsReveal]);

  // Auto-scroll chat to bottom + 触发待播放 TTS
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });

    // 消费 pendingTtsRef：chatMessages 已更新，用最后一条 AI 消息的 index 触发播放
    const pending = pendingTtsRef.current;
    if (pending && chatMessages.length > 0) {
      const lastIdx = chatMessages.length - 1;
      const lastMsg = chatMessages[lastIdx];
      // 确认最后一条是 AI 消息，且内容匹配
      if (lastMsg.role === "ai") {
        pendingTtsRef.current = null;
        console.log("[TTS] 触发播放, msgIdx:", lastIdx, "段落数:", pending.segments.length);
        playTtsForMessage(pending.segments, lastIdx);
      }
    }
  }, [chatMessages, playTtsForMessage]);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        await loadMe();
        await loadSaves();
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, [loadMe, loadSaves]);

  useEffect(() => {
    if (!saveId) return;
    (async () => {
      try {
        setLoading(true);
        await loadSave(saveId);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, [loadSave, saveId]);

  async function createSave() {
    const saveName = window.prompt("输入存档名称", `存档-${new Date().toLocaleTimeString()}`);
    if (!saveName) return;
    try {
      setLoading(true);
      await api("/api/saves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ save_name: saveName }),
      });
      await loadSaves();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteSave() {
    if (!saveId) return;
    if (!window.confirm("确定要删除此存档吗？此操作不可撤销。")) return;
    try {
      setLoading(true);
      await api(`/api/saves/${saveId}`, { method: "DELETE" });
      setSaveId("");
      setState(null);
      await loadSaves();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function initHall() {
    if (!saveId) return;
    try {
      setLoading(true);
      await api("/api/game/hall/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ save_id: saveId }),
      });
      await refreshCurrentSave();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  function toggleItem(itemId: string) {
    setSelectedItems((prev) => {
      if (prev.includes(itemId)) return prev.filter((id) => id !== itemId);
      if (prev.length >= 3) return prev;
      // Check if player can afford it
      const item = state?.items_shop.find((i) => i.id === itemId);
      if (!item) return prev;
      const currentCost = prev.reduce((sum, id) => {
        const it = state?.items_shop.find((i) => i.id === id);
        return sum + (it?.cost ?? 0);
      }, 0);
      if (currentCost + item.cost > (state?.credits ?? 0)) return prev;
      return [...prev, itemId];
    });
  }

  // 请求任务简报（选完任务后调用）
  async function fetchBriefing() {
    if (!saveId || !selectedMissionId) return;
    try {
      setLoading(true);
      const data = await api<{ briefing: string }>("/api/game/hall/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ save_id: saveId, mission_id: selectedMissionId }),
      });
      setBriefingText(data.briefing);
      setHallPhase("briefing");
      // 简报到达时触发 TTS（用 -2 作为特殊 msgIdx 标记简报）
      if (ttsEnabledRef.current) {
        const segments = parseNarrativeSegments(data.briefing);
        playTtsForMessage(segments, -2);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function startMission() {
    if (!saveId || !selectedMissionId) return;
    try {
      setLoading(true);
      await api("/api/game/hall/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          save_id: saveId,
          mission_id: selectedMissionId,
          item_ids: selectedItems,
        }),
      });
      await refreshCurrentSave();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function advanceRound() {
    if (!saveId || !playerInput.trim() || sending) return;
    sendAction(playerInput);
  }

  // When state updates during mission_active (after advanceRound), sync latest AI message
  // 用 ref 记录上次 ai_context 长度，只在新消息到达时触发 TTS
  const prevAiCtxLen = useRef(0);

  useEffect(() => {
    // 任务进行中 + 结算状态都需要同步聊天消息（结算时显示终章叙事）
    if (state?.game_state !== "mission_active" && state?.game_state !== "mission_result") return;
    if (!state.ai_context.length) return;

    // Find last assistant message
    let lastContent: string | null = null;
    for (let i = state.ai_context.length - 1; i >= 0; i--) {
      if (state.ai_context[i].role === "assistant") {
        lastContent = state.ai_context[i].content;
        break;
      }
    }
    if (!lastContent) return;

    const lastNarrative = extractNarrative(lastContent);
    const lastActions = extractActions(lastContent);

    // 用 ai_context 长度变化判断是否有新消息（不依赖 setChatMessages 的异步 updater）
    const hasNewAiMessage = state.ai_context.length > prevAiCtxLen.current;
    prevAiCtxLen.current = state.ai_context.length;

    setChatMessages((prev) => {
      // Remove thinking placeholder if present
      const filtered = prev.filter((m) => !(m.role === "system" && m.text === "..."));
      // Only add if last message isn't already this narrative
      const last = filtered[filtered.length - 1];
      if (last && last.role === "ai" && last.text === lastNarrative) return filtered;
      return [...filtered, { role: "ai", text: lastNarrative, actions: lastActions }];
    });

    // 新 AI 消息到达 + TTS 开启时播放语音
    if (hasNewAiMessage && ttsEnabledRef.current) {
      const segments = parseNarrativeSegments(lastNarrative);
      // 把待播放信息存入 ref，由专门的 effect 处理播放
      pendingTtsRef.current = { segments, narrative: lastNarrative };
    }
  }, [state?.ai_context, state?.game_state]);

  async function confirmResult() {
    if (!saveId) return;
    // 确认结算时停止 TTS
    stopTts();
    try {
      setLoading(true);
      await api("/api/game/result/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ save_id: saveId }),
      });
      await refreshCurrentSave();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  function handleChatKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      advanceRound();
    }
  }

  function handleActionClick(action: string) {
    if (sending) return;
    setPlayerInput(action);
    // Use a microtask so playerInput state is set before advanceRound reads it
    setTimeout(() => {
      // Directly send via the same flow
      sendAction(action);
    }, 0);
  }

  async function sendAction(text: string) {
    if (!saveId || !text.trim() || sending) return;
    // 发送新行动时停止当前 TTS
    stopTts();
    const input = text.trim();
    setPlayerInput("");

    setChatMessages((prev) => [
      ...prev,
      { role: "player", text: input },
      { role: "system", text: "..." },
    ]);
    setSending(true);

    try {
      await api("/api/game/round/advance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ save_id: saveId, player_input: input }),
      });
      await refreshCurrentSave();
    } catch (err) {
      setError((err as Error).message);
      setChatMessages((prev) => prev.filter((m) => !(m.role === "system" && m.text === "...")));
      setSending(false);
      return;
    }

    setSending(false);
  }

  const completedObjectives = state?.objectives.filter((o) => o.completed).length ?? 0;
  const totalObjectives = state?.objectives.length ?? 0;

  const selectedCost = selectedItems.reduce((sum, id) => {
    const item = state?.items_shop.find((i) => i.id === id);
    return sum + (item?.cost ?? 0);
  }, 0);
  const availableCredits = state?.credits ?? 0;

  // ===== Render =====

  if (loading && !state && !displayName) {
    return <Spinner text="连接基金会网络" />;
  }

  return (
    <div className="console-shell">
      {/* ===== Header ===== */}
      <div className="header">
        <div className="header-row">
          <div>
            <div className="header-title">SCP 基金会 · 任务控制台</div>
            <div className="header-subtitle">
              特工：{displayName || "---"}
              {state != null && <span className="text-amber"> · {state.credits ?? 0} 积分</span>}
            </div>
          </div>
          <div className="header-actions">
            <div className="tts-toggle" onClick={toggleTts}>
              <div className={`tts-toggle-track${ttsEnabled ? " active" : ""}`}>
                <div className="tts-toggle-thumb" />
              </div>
              <span>{ttsEnabled ? "语音" : "静音"}</span>
            </div>
            <select value={saveId} onChange={(e) => { stopTts(); setSaveId(e.target.value); }}>
              <option value="">存档</option>
              {saves.map((s) => (
                <option key={s.save_id} value={s.save_id}>
                  {s.save_name}
                </option>
              ))}
            </select>
            <button className="btn-secondary" onClick={createSave} disabled={loading}>
              新建
            </button>
            <button className="btn-danger btn-small" style={{ width: "auto", minHeight: 30, padding: "4px 10px", fontSize: 11 }} onClick={handleDeleteSave} disabled={!saveId || loading}>
              删除
            </button>
            <button className="btn-secondary" onClick={logout} disabled={loading}>
              退出
            </button>
          </div>
        </div>
      </div>

      {/* ===== Error Banner ===== */}
      {error && (
        <div className="error-banner" style={{ margin: "0 16px", marginTop: 8 }} onClick={() => setError(null)}>
          {error}
        </div>
      )}

      {/* ===== Mission Active: Compact Objectives Bar ===== */}
      {state?.game_state === "mission_active" && (
        <div className="objectives-compact" onClick={() => setObjectivesExpanded((v) => !v)}>
          <div className="objectives-compact-row">
            <span className="round-tag">回合 {state.round_index}</span>
            <span className={`risk-badge risk-${state.risk_level}`}>
              {RISK_LABEL[state.risk_level] || state.risk_level}
            </span>
            <div className="progress-mini">
              <div
                className="progress-mini-fill"
                style={{
                  width: totalObjectives > 0 ? `${(completedObjectives / totalObjectives) * 100}%` : "0%",
                }}
              />
            </div>
            <span className="progress-text">
              {completedObjectives}/{totalObjectives}
            </span>
            <span style={{ fontSize: 10 }}>{objectivesExpanded ? "▲" : "▼"}</span>
          </div>
          {objectivesExpanded && (
            <div className="objectives-detail">
              {state.objectives.map((o) => (
                <div key={o.id} className="objective-item">
                  <div className={`objective-dot${o.completed ? " completed" : ""}`} />
                  <div className={`objective-text${o.completed ? " completed" : ""}`}>
                    {o.completed ? o.description : "???"}
                  </div>
                </div>
              ))}
              {state.selected_items.length > 0 && (
                <div className="equipped-items">
                  <div className="equipped-label">携带装备</div>
                  {state.selected_items.map((itemId) => {
                    const item = state.items_shop.find((i) => i.id === itemId);
                    return item ? <span className="equipped-tag" key={itemId}>{item.name}</span> : null;
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===== Content Area ===== */}
      <div className="content-scroll">
        {/* Loading overlay for actions */}
        {loading && state && <Spinner text="处理中" />}

        {state && !loading && (
          <>
            {/* ===== HALL ===== */}
            {state.game_state === "hall" && (
              <>
                {state.missions_board.length === 0 ? (
                  <div className="card" style={{ textAlign: "center", padding: 24 }}>
                    <p className="muted" style={{ marginBottom: 14 }}>
                      任务板为空，需要初始化大厅
                    </p>
                    <button className="btn-primary" onClick={initHall} disabled={loading}>
                      初始化大厅
                    </button>
                  </div>
                ) : (
                  <>
                    {/* SCP 图鉴 */}
                    {(state.completed_scps ?? []).length > 0 && (
                      <div className="card" style={{ marginBottom: 10 }}>
                        <div
                          className="section-label"
                          style={{ cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center" }}
                          onClick={() => setCodexExpanded((v) => !v)}
                        >
                          <span>SCP 图鉴（已收录 {(state.completed_scps ?? []).length} 个）</span>
                          <span style={{ fontSize: 10 }}>{codexExpanded ? "▲" : "▼"}</span>
                        </div>
                        {codexExpanded && (
                          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                            {(state.completed_scps ?? []).map((scp) => {
                              const scpId = typeof scp === "string" ? scp : scp.scp_id;
                              const weakness = typeof scp === "string" ? null : scp.weakness;
                              return (
                                <div key={scpId} style={{ borderBottom: "1px solid rgba(255,255,255,0.06)", paddingBottom: 8 }}>
                                  <div style={{ fontWeight: 700, fontSize: 13, color: "var(--amber)" }}>{scpId}</div>
                                  {weakness && (
                                    <div className="muted" style={{ fontSize: 12, marginTop: 4, lineHeight: 1.5 }}>
                                      <span style={{ color: "var(--danger)", fontWeight: 600 }}>弱点/收容措施：</span>
                                      {weakness.length > 150 ? weakness.slice(0, 150) + "…" : weakness}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* ===== 阶段一：任务板 ===== */}
                    {hallPhase === "missions" && (
                      <div className="grid" style={{ gap: 10 }}>
                        <div className="section-label">任务板</div>
                        {state.missions_board.map((m) => (
                          <label
                            key={m.id}
                            className={`selectable-card${selectedMissionId === m.id ? " selected" : ""}`}
                            onClick={() => setSelectedMissionId(m.id)}
                          >
                            <input
                              type="radio"
                              name="mission"
                              checked={selectedMissionId === m.id}
                              onChange={() => setSelectedMissionId(m.id)}
                            />
                            <div className="selectable-card-title">{m.title}</div>
                            <div className="selectable-card-desc">{m.description}</div>
                            <div className="selectable-card-meta">
                              <DifficultyBadge d={m.difficulty} />
                              <span className="text-amber" style={{ fontSize: 12, fontWeight: 700 }}>
                                +{m.reward} 积分
                              </span>
                            </div>
                          </label>
                        ))}
                      </div>
                    )}

                    {/* ===== 阶段二：任务简报（旁白+队友对话） ===== */}
                    {hallPhase === "briefing" && briefingText && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <div className="section-label" style={{ borderBottom: "none", paddingBottom: 0 }}>
                            任务简报 — {selectedMission?.title}
                          </div>
                          <button
                            className="btn-secondary btn-small"
                            style={{ width: "auto" }}
                            onClick={() => { stopTts(); setHallPhase("missions"); setBriefingText(""); }}
                          >
                            返回任务板
                          </button>
                        </div>
                        {/* 用和任务中相同的气泡样式渲染简报 */}
                        <div className="chat-area">
                          {parseNarrativeSegments(briefingText).map((seg, si) => {
                            // TTS 渐进揭示：隐藏还没轮到的段落
                            if (ttsReveal && ttsReveal.target === -2 && si >= ttsReveal.count) return null;
                            const isPlaying = playingMsgIdx === -2 && playingSegIdx === si;
                            return (
                              <div key={si} className={`chat-bubble chat-bubble-${seg.speaker}${isPlaying ? " tts-playing" : ""}`}>
                                {seg.speaker !== "narrator" && (
                                  <div className={`speaker-label speaker-label-${seg.speaker}`}>
                                    {SPEAKER_LABEL[seg.speaker]}
                                  </div>
                                )}
                                {seg.text}
                              </div>
                            );
                          })}
                          {ttsReveal && ttsReveal.target === -2 && ttsReveal.count === 0 && (
                            <div className="chat-thinking">准备语音中...</div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* ===== 阶段三：装备选择 ===== */}
                    {hallPhase === "equip" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <div className="section-label" style={{ borderBottom: "none", paddingBottom: 0 }}>
                            装备选择 — {selectedMission?.title}
                          </div>
                          <button
                            className="btn-secondary btn-small"
                            style={{ width: "auto" }}
                            onClick={() => setHallPhase("briefing")}
                          >
                            返回简报
                          </button>
                        </div>

                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                          <span>已选：{selectedItems.length}/3</span>
                          <span>
                            费用：<span className={selectedCost > availableCredits ? "text-danger" : "text-amber"}>{selectedCost}</span>
                            {" / "}{availableCredits} 积分
                          </span>
                        </div>

                        {state.items_shop.map((item) => {
                          const isSelected = selectedItems.includes(item.id);
                          const canAfford = !isSelected && (selectedCost + item.cost) > availableCredits && selectedItems.length < 3;
                          return (
                            <label
                              key={item.id}
                              className={`selectable-card${isSelected ? " selected" : ""}`}
                              style={canAfford ? { opacity: 0.4 } : undefined}
                              onClick={() => toggleItem(item.id)}
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleItem(item.id)}
                              />
                              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                                <span className="selectable-card-title" style={{ marginBottom: 0 }}>{item.name}</span>
                                <GradeBadge g={item.grade} />
                                <span className="muted">{CATEGORY_LABEL[item.category] || item.category}</span>
                              </div>
                              <div className="selectable-card-desc">
                                {item.description}
                              </div>
                              <div className="selectable-card-meta">
                                <span className="text-amber" style={{ fontSize: 12, fontWeight: 700 }}>{item.cost} 积分</span>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}

                  </>
                )}
              </>
            )}

            {/* ===== MISSION ACTIVE / RESULT — Chat ===== */}
            {(state.game_state === "mission_active" || state.game_state === "mission_result") && (
              <div className="chat-area">
                {chatMessages.map((msg, i) => {
                  const isLast = i === chatMessages.length - 1;
                  if (msg.role === "system" && msg.text === "...") {
                    return <div key={i} className="chat-thinking">思考中...</div>;
                  }
                  if (msg.role === "system") {
                    return <div key={i} className="chat-bubble chat-bubble-system">{msg.text}</div>;
                  }
                  if (msg.role === "player") {
                    return <div key={i} className="chat-bubble chat-bubble-player">{msg.text}</div>;
                  }
                  // 按说话人拆分叙事为多个气泡
                  const segments = parseNarrativeSegments(msg.text);
                  return (
                    <div key={i} style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
                      {segments.map((seg, si) => {
                        // TTS 渐进揭示：隐藏还没轮到的段落
                        if (ttsReveal && ttsReveal.target === i && si >= ttsReveal.count) return null;
                        const isPlaying = playingMsgIdx === i && playingSegIdx === si;
                        return (
                        <div
                          key={si}
                          className={`chat-bubble chat-bubble-${seg.speaker}${isPlaying ? " tts-playing" : ""}`}
                        >
                          {seg.speaker !== "narrator" && (
                            <div className={`speaker-label speaker-label-${seg.speaker}`}>
                              {SPEAKER_LABEL[seg.speaker]}
                            </div>
                          )}
                          {seg.text}
                        </div>
                        );
                      })}
                      {ttsReveal && ttsReveal.target === i && ttsReveal.count === 0 && (
                        <div className="chat-thinking">准备语音中...</div>
                      )}
                      {isLast && msg.actions && msg.actions.length > 0 && !sending && state.game_state === "mission_active" && (
                        <div className="chat-actions">
                          {msg.actions.map((action, j) => (
                            <button
                              key={j}
                              className="chat-action-btn"
                              onClick={() => handleActionClick(action)}
                              disabled={sending}
                            >
                              {action}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* ===== MISSION RESULT ===== */}
            {state.game_state === "mission_result" && state.mission_result && (
              <>
                <div className="result-card">
                  <div className={`result-status ${state.mission_result.success ? "success" : "failure"}`}>
                    {state.mission_result.success ? "任务成功" : "任务失败"}
                  </div>

                  {state.mission_result.rating && (
                    <div className={`result-rating rating-${state.mission_result.rating}`}>
                      {state.mission_result.rating}
                    </div>
                  )}

                  {state.mission_result.rating_reason && (
                    <div className="muted" style={{ fontSize: 13, textAlign: "center", marginTop: 4, marginBottom: 8 }}>
                      {state.mission_result.rating_reason}
                    </div>
                  )}

                  <div className="result-detail">
                    <div className="result-detail-item">
                      <div className="result-detail-label">奖励积分</div>
                      <div className="result-detail-value text-amber">
                        {state.mission_result.final_reward}
                      </div>
                    </div>
                    <div className="result-detail-item">
                      <div className="result-detail-label">评级</div>
                      <div className="result-detail-value">
                        {state.mission_result.rating || "-"}
                      </div>
                    </div>
                  </div>
                </div>

                {state.mission_result.summary && (
                  <div>
                    <div className="narrative-label">任务总结</div>
                    <div className="narrative">{state.mission_result.summary}</div>
                  </div>
                )}
              </>
            )}
          </>
        )}
        {/* 滚动锚点：放在所有内容最底部（聊天+结算卡之后），确保自动滚动能露出全部内容 */}
        <div ref={chatEndRef} />
      </div>

      {/* ===== Bottom Bars ===== */}

      {/* Hall: 根据阶段显示不同按钮 */}
      {state && !loading && state.game_state === "hall" && state.missions_board.length > 0 && (
        <div className="bottom-action-bar">
          {/* 阶段一：查看任务简报 */}
          {hallPhase === "missions" && (
            <button
              className="btn-primary"
              disabled={!selectedMission || loading}
              onClick={fetchBriefing}
            >
              查看任务简报
            </button>
          )}
          {/* 阶段二：进入装备选择 */}
          {hallPhase === "briefing" && (
            <button
              className="btn-primary"
              onClick={() => { stopTts(); setHallPhase("equip"); }}
            >
              选择装备
            </button>
          )}
          {/* 阶段三：出发执行任务 */}
          {hallPhase === "equip" && (
            <button
              className="btn-primary"
              disabled={selectedCost > availableCredits || loading}
              onClick={startMission}
            >
              出发执行任务
            </button>
          )}
        </div>
      )}

      {/* Mission Active: chat input */}
      {state?.game_state === "mission_active" && (
        <div className="chat-input-bar">
          <input
            ref={chatInputRef}
            type="text"
            value={playerInput}
            onChange={(e) => setPlayerInput(e.target.value)}
            onKeyDown={handleChatKeyDown}
            placeholder="输入行动指令..."
            disabled={sending}
          />
          <button
            className="btn-primary"
            onClick={advanceRound}
            disabled={sending || !playerInput.trim()}
          >
            发送
          </button>
        </div>
      )}

      {/* Mission Result: confirm button */}
      {state && !loading && state.game_state === "mission_result" && (
        <div className="bottom-action-bar">
          <button className="btn-primary" onClick={confirmResult} disabled={loading}>
            确认并返回大厅
          </button>
        </div>
      )}
    </div>
  );
}
