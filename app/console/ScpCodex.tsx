"use client";

import { useState, useEffect, useCallback } from "react";

/* ---------- 类型 ---------- */

type CompletedScpEntry = {
  scp_id: string;
  weakness: string;
  difficulty?: "easy" | "medium" | "hard";
  rating?: string | null;
  final_reward?: number;
  completed_at?: string;
};

type ScpCodexProps = {
  completedScps: (CompletedScpEntry | string)[];
  open: boolean;
  onClose: () => void;
};

/* ---------- 常量 ---------- */

const CARDS_PER_PAGE = 8;

const DIFFICULTY_LABEL: Record<string, string> = {
  easy: "简单",
  medium: "中等",
  hard: "困难",
};

/* ---------- 辅助函数 ---------- */

/** 从 scp_id 提取编号前缀用于图片路径 */
function scpImagePath(scpId: string): string {
  const match = scpId.match(/^(SCP-\d+)/);
  return match ? `/scp-images/${match[1]}.png` : "";
}

/** 从 scp_id 提取编号（如 SCP-002） */
function scpNumber(scpId: string): string {
  return scpId.match(/^(SCP-\d+)/)?.[1] ?? scpId;
}

/** 归一化旧存档数据 */
function normalize(scps: (CompletedScpEntry | string)[]): CompletedScpEntry[] {
  return scps.map((scp) =>
    typeof scp === "string" ? { scp_id: scp, weakness: "暂无收容记录。" } : scp
  );
}

/** 格式化日期 */
function formatDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* ---------- 小组件 ---------- */

function DifficultyBadge({ d }: { d: string }) {
  const cls =
    d === "easy"
      ? "badge badge-easy"
      : d === "medium"
        ? "badge badge-medium"
        : "badge badge-hard";
  return <span className={cls}>{DIFFICULTY_LABEL[d] || d}</span>;
}

/* ---------- 主组件 ---------- */

export default function ScpCodex({ completedScps, open, onClose }: ScpCodexProps) {
  const [page, setPage] = useState(0);
  const [selectedScp, setSelectedScp] = useState<CompletedScpEntry | null>(null);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(new Set());

  const scps = normalize(completedScps);
  const totalPages = Math.max(1, Math.ceil(scps.length / CARDS_PER_PAGE));
  const pageItems = scps.slice(page * CARDS_PER_PAGE, (page + 1) * CARDS_PER_PAGE);

  // 页码越界修正
  useEffect(() => {
    if (page >= totalPages) setPage(Math.max(0, totalPages - 1));
  }, [page, totalPages]);

  // Escape 键分层处理
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedScp) setSelectedScp(null);
        else onClose();
      }
    },
    [selectedScp, onClose]
  );

  useEffect(() => {
    if (!open) return;
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, handleKeyDown]);

  const handleImageError = useCallback((scpId: string) => {
    setBrokenImages((prev) => new Set(prev).add(scpId));
  }, []);

  if (!open) return null;

  /* ---------- 渲染图片或占位符 ---------- */

  function renderImage(scp: CompletedScpEntry, large?: boolean) {
    const id = scp.scp_id;
    const num = scpNumber(id);
    if (brokenImages.has(id) || !scpImagePath(id)) {
      return (
        <div className={large ? "codex-detail-placeholder" : "codex-card-placeholder"}>
          <div className={large ? "codex-detail-placeholder-number" : "codex-card-placeholder-number"}>{num}</div>
          <span className="codex-card-placeholder-label">[机密]</span>
        </div>
      );
    }
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        className={large ? "codex-detail-image" : "codex-card-image"}
        src={scpImagePath(id)}
        alt={id}
        loading="lazy"
        onError={() => handleImageError(id)}
      />
    );
  }

  /* ---------- 详情面板 ---------- */

  function renderDetail(scp: CompletedScpEntry) {
    return (
      <div className="codex-detail">
        <button className="codex-back-btn" onClick={() => setSelectedScp(null)}>
          ← 返回图鉴
        </button>

        {renderImage(scp, true)}

        <div className="codex-detail-title">{scp.scp_id}</div>

        <div className="codex-detail-meta">
          {scp.difficulty && (
            <span className="codex-detail-meta-item">
              <DifficultyBadge d={scp.difficulty} />
            </span>
          )}
          <span className="codex-detail-meta-item">
            评级：
            {scp.rating ? (
              <span className={`rating-${scp.rating}`} style={{ fontWeight: 700, fontSize: 16 }}>
                {scp.rating}
              </span>
            ) : (
              <span style={{ color: "var(--text-dim)" }}>暂无</span>
            )}
          </span>
          {scp.final_reward != null && scp.final_reward > 0 && (
            <span className="codex-detail-meta-item" style={{ color: "var(--accent)" }}>
              +{scp.final_reward} 积分
            </span>
          )}
          {scp.completed_at && (
            <span className="codex-detail-meta-item">{formatDate(scp.completed_at)}</span>
          )}
        </div>

        <div className="codex-detail-weakness">
          <div className="codex-detail-weakness-label">收容措施 / 弱点</div>
          {scp.weakness}
        </div>
      </div>
    );
  }

  /* ---------- 卡片网格 ---------- */

  function renderGrid() {
    return (
      <>
        <div className="codex-grid">
          {pageItems.map((scp) => (
            <div
              key={scp.scp_id}
              className="codex-card"
              onClick={() => setSelectedScp(scp)}
            >
              {renderImage(scp)}
              <div className="codex-card-info">
                <div className="codex-card-title">{scpNumber(scp.scp_id)}</div>
                <div className="codex-card-meta">
                  {scp.difficulty && <DifficultyBadge d={scp.difficulty} />}
                  {scp.rating && (
                    <span className={`codex-card-rating rating-${scp.rating}`}>{scp.rating}</span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </>
    );
  }

  /* ---------- 主渲染 ---------- */

  return (
    <div className="codex-overlay" onClick={onClose}>
      <div className="codex-modal" onClick={(e) => e.stopPropagation()}>
        {/* 标题栏 */}
        <div className="codex-header">
          <div>
            <span className="codex-header-title">SCP 图鉴</span>
            <span className="codex-header-count">已收录 {scps.length} 个</span>
          </div>
          <button className="codex-close-btn" onClick={onClose}>✕</button>
        </div>

        {/* 内容区 */}
        <div className="codex-body">
          {selectedScp ? renderDetail(selectedScp) : renderGrid()}
        </div>

        {/* 翻页栏（仅网格视图 + 多于1页时显示） */}
        {!selectedScp && totalPages > 1 && (
          <div className="codex-pagination">
            <button disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
              ◀ 上一页
            </button>
            <span className="codex-page-indicator">
              第 {page + 1}/{totalPages} 页
            </span>
            <button disabled={page >= totalPages - 1} onClick={() => setPage((p) => p + 1)}>
              下一页 ▶
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
