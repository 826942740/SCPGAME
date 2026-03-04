# SCP 基金会 · 任务控制台

SCP 基金会背景的 AI 驱动文字冒险游戏 MVP。

## 快速启动

```bash
npm install
cp .env.example .env.local   # 编辑填入 API key
npm run dev
```

访问 `http://localhost:3000`，测试账号：`demo` / `demo123`

## 技术栈

- **框架**：Next.js 14 + React 18 + TypeScript（前后端一体）
- **AI**：OpenAI SDK（兼容 x.ai 等 OpenAI 接口的服务），默认模型 `gpt-4.1-mini`
- **认证**：JWT（jose，HS256，HttpOnly cookie，7 天过期）
- **持久化**：文件系统（无数据库）
- **校验**：Zod

## 核心玩法

1. **任务大厅** — 6 个 SCP 收容任务（简单/中等/困难各 2），选 1 任务 + 最多 3 件装备出发
2. **任务执行** — AI 生成叙事场景，玩家选择行动推进回合，完成目标或死亡结束
3. **任务结算** — 按回合数评级（S/A/B/C），计算积分奖励，返回大厅

### 关键规则

- 初始积分为 0，装备需花积分租赁，任务结束自动清空
- 目标数按难度：简单=3，中等=6，困难=9
- 无最大回合限制，任务结束条件：目标全完成（成功）或 AI 判定死亡（失败）
- 评级：≤4 回合=S(×1.5)，≤8=A(×1.2)，≤12=B(×1.0)，>12=C(×0.8)；失败=0 奖励
- 完成 1 个任务后任务板补充 1 个同难度新任务
- 刷新页面始终从后端存档恢复状态

## 存档系统

```
data/saves/{player_id}/{save_id}/meta.json   # 存档元信息
data/saves/{player_id}/{save_id}/state.json  # 完整游戏状态
```

## API 概览

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/auth/login` | 登录 |
| GET | `/api/auth/me` | 获取当前用户 |
| POST | `/api/auth/logout` | 登出 |
| GET | `/api/saves` | 存档列表 |
| POST | `/api/saves` | 新建存档 |
| GET | `/api/saves/:save_id` | 读取存档 |
| PUT | `/api/saves/:save_id` | 覆写存档 |
| DELETE | `/api/saves/:save_id` | 删除存档 |
| POST | `/api/game/hall/init` | 初始化大厅（补齐任务板和装备） |
| POST | `/api/game/hall/select` | 选任务+装备，进入任务 |
| POST | `/api/game/round/advance` | 提交行动，推进回合 |
| POST | `/api/game/result/confirm` | 确认结算，返回大厅 |

除 login 外所有接口需要认证。详细文档见 `docs/api.md`。

## AI 说明

- 配置 `OPENAI_API_KEY` 后使用 LLM 驱动叙事
- 未配置时使用内置 mock 逻辑（可本地开发）
- 调用链路：Responses API → Chat Completions 降级 → mock 降级
- AI 输出经 Zod schema 校验，失败自动重试 1 次
- AI 上下文窗口保留最近 24 轮对话

## 目录结构

```
app/
├── console/page.tsx          # 游戏主界面（单页）
├── login/page.tsx            # 登录页
├── api/auth/                 # 认证 API
├── api/game/                 # 游戏 API（大厅/回合/结算）
└── api/saves/                # 存档 CRUD API
lib/
├── game-engine.ts            # 核心状态机
├── ai-client.ts              # LLM 调用封装
├── save-store.ts             # 文件存档读写
├── user-store.ts             # 用户数据读取
├── types.ts                  # TypeScript 类型
├── schemas.ts                # Zod 校验 schema
├── constants.ts              # 游戏常量
├── auth.ts / route-auth.ts   # JWT 认证
└── http.ts                   # 统一 API 响应
data/
├── scp-list.json             # SCP 对象数据（任务来源）
├── scp-equipment.json        # 装备数据
├── users/users.json          # 用户账号
└── saves/                    # 存档目录
```
