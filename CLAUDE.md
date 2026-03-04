# CLAUDE.md

SCP 基金会文字任务游戏（中文 UI）。Next.js 14 + TypeScript 全栈 MVP，文件存档，AI 驱动叙事。

## 命令

```bash
npm run dev          # 启动开发服务器 localhost:3000（监听 0.0.0.0）
npm run build        # 生产构建
npm run lint         # ESLint（next/core-web-vitals）
npm run typecheck    # TypeScript 严格检查（tsc --noEmit）
```

无测试框架，无 Prettier。

## 环境变量

复制 `.env.example` 为 `.env.local`：
- `OPENAI_API_KEY` — LLM 密钥（空则使用内置 mock）
- `OPENAI_BASE_URL` — 兼容 OpenAI 的端点（默认 x.ai）
- `OPENAI_MODEL` — 模型名（默认 `gpt-4.1-mini`）
- `AUTH_SECRET` — JWT 签名密钥
- `SAVES_ROOT` — 存档目录（默认 `data/saves`）

测试账号：`demo` / `demo123`（`data/users/users.json`）

## 架构

**状态机**：`hall → mission_active → mission_result → hall`

**核心模块**（`lib/`）：
- `game-engine.ts` — 状态机：大厅初始化、任务选择、回合推进、结算确认
- `ai-client.ts` — LLM 调用：Responses API → Chat Completions 降级 → mock 降级，Zod 校验，失败重试 1 次（共 2 次尝试）
- `save-store.ts` — 文件存档：`data/saves/{player_id}/{save_id}/`（meta.json + state.json），路径消毒
- `user-store.ts` — 用户读取：从 `data/users/users.json` 按凭证/ID 查找用户
- `types.ts` — 全部 TypeScript 类型
- `schemas.ts` — Zod 校验 schema（API 入参 + AI 输出）
- `constants.ts` — 游戏规则常量（详见 @docs/architecture.md）
- `auth.ts` / `route-auth.ts` — JWT 认证（jose，HS256，7天过期，HttpOnly cookie）
- `http.ts` — 统一响应：`{ data }` 或 `{ error: { code, message } }`

**API 路由**（`app/api/`）：薄适配层，校验 → 引擎 → 持久化 → 响应。详见 @docs/api.md

**前端**（`app/console/page.tsx`）：单页游戏控制台，Client Component + React hooks。

## 约定

- API 字段 `snake_case`；TS 变量 `camelCase`
- ID 格式：`{prefix}_{timestamp}_{random}`
- 错误码 `UPPER_SNAKE_CASE`
- UI 文本全中文
- 后端状态权威，前端刷新从后端恢复
- 目标只能 `false → true`，不可回退
- 装备按次租赁：花积分购买，任务结束自动清空

## 关键游戏参数

- 任务板 6 个（简单/中等/困难各 2），完成 1 个补 1 个同难度
- 装备商店 20 件，每次任务选最多 3 件（花积分）
- 目标数：简单=3，中等=6，困难=9
- 无最大回合数，结束条件：目标全完成（成功）或 AI 判定死亡（失败）
- 评级按回合数：≤4=S, ≤8=A, ≤12=B, >12=C；系数 1.5/1.2/1.0/0.8；失败=0 奖励
- AI 上下文窗口：最近 24 轮对话
- 初始积分：0，奖励在确认结算时发放

详细设计见 `scp.md`，API 文档见 @docs/api.md，架构详情见 @docs/architecture.md
