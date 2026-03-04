# SCP 基金会文字任务游戏 — 测试部署指南

## 环境要求

- **Node.js** 18 或更高版本
- **npm**（随 Node.js 一起安装）

## 快速开始

### 1. 解压并进入目录

```bash
unzip SCPGAME.zip
cd SCPGAME
```

### 2. 安装依赖

```bash
npm install
```

### 3. 配置环境变量

复制示例配置文件：

```bash
cp .env.example .env.local
```

编辑 `.env.local`，填入你的 API 密钥：

```
AUTH_SECRET=随便写一个密钥字符串
OPENAI_API_KEY=你的LLM API密钥
OPENAI_BASE_URL=https://api.x.ai/v1
OPENAI_MODEL=grok-4-1-fast-non-reasoning
SAVES_ROOT=./data/saves
MINIMAX_TTS_KEY=你的MiniMax语音密钥（可选，留空则无语音）
```

**API 说明：**
- `OPENAI_API_KEY` + `OPENAI_BASE_URL`：任何兼容 OpenAI 接口的 LLM 都行（xAI Grok、OpenAI、DeepSeek 等）。留空则使用内置 mock 数据（可体验流程但叙事固定）。
- `MINIMAX_TTS_KEY`：MiniMax 语音合成密钥，在 [platform.minimax.io](https://platform.minimax.io) 申请。留空则无语音功能，不影响游戏。

### 4. 启动开发服务器

```bash
npm run dev
```

启动后访问 **http://localhost:3000**

如果需要局域网内其他设备访问（如手机测试），用你电脑的局域网 IP 替换 localhost，例如 `http://192.168.1.100:3000`

### 5. 登录

测试账号：
- 用户名：`demo`
- 密码：`demo123`

## 游戏流程

1. **登录** → 新建或选择存档
2. **大厅** → 选择任务 → 查看任务简报（队友会推荐装备）→ 选择装备 → 出发
3. **任务中** → 聊天式交互，输入行动或点击建议按钮，推进回合
4. **任务结束** → 目标全完成或死亡 → 查看评级和奖励 → 返回大厅

## 语音功能

页面右上角有语音开关（🔊/🔇），开启后：
- AI 叙事会自动朗读（旁白/小王/小李 各有不同声音）
- 文字随音频逐段出现

需要 `MINIMAX_TTS_KEY` 才能使用。

## 生产构建（可选）

```bash
npm run build
npm run start
```

生产模式运行在 http://localhost:3000

## 常见问题

**Q: npm install 报错权限问题？**
A: 尝试 `npm install --cache /tmp/npm-cache-scpgame`

**Q: 没有 API Key 能玩吗？**
A: 能。不填 Key 会使用内置 mock 数据，叙事内容固定但流程完整。

**Q: 手机怎么访问？**
A: 手机和电脑连同一 WiFi，用电脑 IP 地址访问（如 `http://192.168.x.x:3000`）。
