# 供应商切换面板实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 WeChat Bot 管理面板增加 API 供应商配置和切换功能，每个会话可独立选择供应商

**Architecture:** 新增 `src/providers.js` 核心模块管理供应商配置（持久化到 `providers.json`），扩展 session 数据增加 `providerId` 字段，修改 `src/claude.js` 在 SDK env 中注入选中供应商的 API Key/Base URL，通过面板 API 和 WeChat 命令实现切换

**Tech Stack:** Node.js ESM, Express, React 19 + TypeScript + Vite + GSAP

## Global Constraints

- 供应商配置仅存储在 `providers.json`，不修改 `.env` 或 `CLAUDE.md`
- 供应商切换仅影响 WeChat Bot 进程内的 Claude SDK 调用，不影响 Claude Code CLI
- 所有输出无 emoji，保持专业风格
- 前端代码与现有页面风格一致（`useRef` + `useGSAP` + `gsap.fromTo` 入场动画）
- 每个供应商配置包含: id, name, apiKey, baseUrl, models[]
- session 数据扩展: `providerId` 字段引用全局供应商
- API 优先级: 会话供应商配置 > `process.env`

---

### Task 1: 添加 PROVIDERS_PATH 常量

**Files:**
- Modify: `src/paths.js`

- [ ] **Step 1: 添加 PROVIDERS_PATH**

在 `src/paths.js` 中 `MEDIA_INCOMING_DIR` 之后添加:

```js
export const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
export const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');
export const QR_IMAGE_PATH = path.join(DATA_DIR, 'qrcode.png');
export const DOTENV_PATH = path.join(DATA_DIR, '.env');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const MEDIA_INCOMING_DIR = path.join(MEDIA_DIR, 'incoming');
// +++ 新增:
export const PROVIDERS_PATH = path.join(DATA_DIR, 'providers.json');
// +++
```

- [ ] **Step 2: 提交**

```bash
git add src/paths.js
git commit -m "feat: add PROVIDERS_PATH constant"
```

---

### Task 2: 创建 `src/providers.js` 核心模块

**Files:**
- Create: `src/providers.js`

**Interfaces:**
- Consumes: `PROVIDERS_PATH` from `./paths.js`, `getOrCreateSession`/`saveSession` from `./session.js`
- Produces: `{ loadProviders, getProvider, addProvider, updateProvider, deleteProvider, getSessionProviderConfig, setSessionProvider, fetchModelsFromProvider, testProviderConnection }`

- [ ] **Step 1: 创建 providers.js**

```js
/**
 * 供应商配置管理
 *
 * 管理多个 API 供应商（DeepSeek、SiliconFlow、Anthropic 等），
 * 每个 WeChat 会话可独立选择使用哪个供应商。
 * 配置存储在 PROVIDERS_PATH (providers.json)。
 */
import fs from 'node:fs';
import { PROVIDERS_PATH } from './paths.js';
import { getOrCreateSession, saveSession } from './session.js';

/**
 * @typedef {Object} ProviderConfig
 * @property {string} id
 * @property {string} name
 * @property {string} apiKey
 * @property {string} baseUrl
 * @property {string[]} models
 * @property {number} createdAt
 * @property {number} updatedAt
 */

// ── 文件 I/O ──

function readStore() {
  try {
    const raw = fs.readFileSync(PROVIDERS_PATH, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return { providers: [], updatedAt: 0 };
  }
}

function writeStore(store) {
  store.updatedAt = Date.now();
  fs.writeFileSync(PROVIDERS_PATH, JSON.stringify(store, null, 2));
}

function generateId() {
  return 'prov_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

// ── CRUD ──

export function loadProviders() {
  return readStore().providers;
}

export function getProvider(id) {
  return readStore().providers.find(p => p.id === id) || null;
}

export function addProvider({ name, apiKey, baseUrl, models = [] }) {
  if (!name || !apiKey || !baseUrl) {
    throw new Error('name, apiKey, baseUrl are required');
  }
  const store = readStore();
  const provider = {
    id: generateId(),
    name,
    apiKey,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    models,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  store.providers.push(provider);
  writeStore(store);
  return provider;
}

export function updateProvider(id, data) {
  const store = readStore();
  const idx = store.providers.findIndex(p => p.id === id);
  if (idx === -1) throw new Error(`Provider ${id} not found`);

  const p = store.providers[idx];
  if (data.name !== undefined) p.name = data.name;
  if (data.apiKey !== undefined) p.apiKey = data.apiKey;
  if (data.baseUrl !== undefined) p.baseUrl = data.baseUrl.replace(/\/+$/, '');
  if (data.models !== undefined) p.models = data.models;
  p.updatedAt = Date.now();

  writeStore(store);
  return p;
}

export function deleteProvider(id) {
  const store = readStore();
  const idx = store.providers.findIndex(p => p.id === id);
  if (idx === -1) throw new Error(`Provider ${id} not found`);

  // 检查是否有会话在使用
  store.providers.splice(idx, 1);
  writeStore(store);
  return true;
}

// ── 会话关联 ──

export function getSessionProviderConfig(userId, botId) {
  if (!userId || !botId) return null;
  const session = getOrCreateSession(userId, botId);
  if (!session.providerId) return null;
  const provider = getProvider(session.providerId);
  return provider;
}

export function setSessionProvider(userId, botId, providerId) {
  if (providerId) {
    const provider = getProvider(providerId);
    if (!provider) throw new Error(`Provider ${providerId} not found`);
  }
  saveSession(userId, botId, { providerId });
  return true;
}

// ── 网络工具 ──

export async function fetchModelsFromProvider(baseUrl, apiKey) {
  const url = baseUrl.replace(/\/+$/, '') + '/v1/models';
  const res = await fetch(url, {
    headers: { 'Authorization': `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  const body = await res.json();
  // Anthropic-compatible API 通常返回 { data: [{ id: 'model-name', ... }] }
  if (body.data && Array.isArray(body.data)) {
    return body.data.map(m => m.id).filter(Boolean);
  }
  // OpenAI-compatible
  if (Array.isArray(body)) {
    return body.map(m => m.id || m).filter(Boolean);
  }
  throw new Error('Unrecognized model list format');
}

export async function testProviderConnection(baseUrl, apiKey) {
  const start = Date.now();
  try {
    const url = baseUrl.replace(/\/+$/, '') + '/v1/models';
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000),
    });
    const latency = Date.now() - start;
    if (!res.ok) {
      return { success: false, latency, error: `HTTP ${res.status} ${res.statusText}` };
    }
    return { success: true, latency };
  } catch (err) {
    return { success: false, latency: Date.now() - start, error: err.message };
  }
}

/**
 * 获取某会话使用的供应商名称（用于显示）
 */
export function getSessionProviderName(userId, botId) {
  const cfg = getSessionProviderConfig(userId, botId);
  return cfg ? cfg.name : null;
}
```

- [ ] **Step 2: 提交**

```bash
git add src/providers.js
git commit -m "feat: add provider config management module"
```

---

### Task 3: 修改 `src/claude.js` 集成供应商配置

**Files:**
- Modify: `src/claude.js`

- [ ] **Step 1: 引入 getSessionProviderConfig**

在文件顶部 import 块中添加:

```js
import { getSessionProviderConfig } from './providers.js';
```

- [ ] **Step 2: 修改 askClaude 函数签名和 env 构建**

原代码 `askClaude(sessionId, userMessage, options = {})` 保持不变。

在 try 块内，构建 modelId 之前添加 provider 解析:

```js
export async function askClaude(sessionId, userMessage, options = {}) {
  const isNew = options.isNew === true;
  const modeLabel = isNew ? 'NEW' : 'RESUME';

  const abortController = new AbortController();
  const timer = setTimeout(() => {
    abortController.abort();
  }, CLAUDE_TIMEOUT);

  console.log(chalk.dim(`  ${BORDER} Claude ${modeLabel} (session: ${sessionId.slice(0, 8)})`));
  const startTime = Date.now();

  try {
    // +++ 供应商配置解析 +++
    const providerConfig = options.userId && options.botId
      ? getSessionProviderConfig(options.userId, options.botId)
      : null;
    // +++

    // modelId 优先级: options.model (session.selectedModel) > provider 默认 > env
    const modelId = options.model
      || (providerConfig && providerConfig.models[0])
      || process.env.CLAUDE_MODEL
      || undefined;

    const realCwd = process.cwd();
    const botCwd = options.botConfig?.id ? ensureBotCwd(options.botConfig.id) : realCwd;
```

- [ ] **Step 3: 修改 env 注入**

替换原 `env: { ... }` 块:

```js
        // 通过 env 直接注入 API 配置
        env: {
          ...process.env,
          // 供应商配置覆盖 process.env
          ...(providerConfig?.apiKey && { ANTHROPIC_AUTH_TOKEN: providerConfig.apiKey }),
          ...(providerConfig?.baseUrl && { ANTHROPIC_BASE_URL: providerConfig.baseUrl }),
          // 回退到 process.env.ANTHROPIC_API_KEY
          ...(!providerConfig && process.env.ANTHROPIC_API_KEY && { ANTHROPIC_AUTH_TOKEN: process.env.ANTHROPIC_API_KEY }),
        },
```

注意保持 `...(options.systemPrompt && { ... })` 行不变。

- [ ] **Step 4: 提交**

```bash
git add src/claude.js
git commit -m "feat: integrate provider config into Claude SDK env"
```

---

### Task 4: 修改 `src/index.js` 命令处理

**Files:**
- Modify: `src/index.js`

- [ ] **Step 1: 引入 provider 函数**

在文件顶部 import 块中添加:

```js
import {
  loadProviders, getProvider, setSessionProvider,
  getSessionProviderName, getSessionProviderConfig
} from './providers.js';
```

- [ ] **Step 2: 修改 /model 命令，增加供应商上下文**

找到 `isModelCommand(text)` 分支，替换为:

```js
    if (isModelCommand(text)) {
      const providerConfig = getSessionProviderConfig(fromUserId, botConfig.id);
      const models = providerConfig?.models?.length
        ? providerConfig.models.map(id => ({ id, name: id }))
        : await fetchModels();

      if (models.length === 0) {
        await sendText(fromUserId, contextToken, '无可用的模型列表。请在面板中配置供应商或设置 CLAUDE_MODELS。', botConfig);
        return;
      }

      const targetModel = parseModelCommand(text, models);
      if (targetModel) {
        saveSession(fromUserId, botConfig.id, { selectedModel: targetModel });
        await sendText(fromUserId, contextToken, `已切换到 ${targetModel}，下次对话生效。`, botConfig);
        console.log(`  ${chalk.dim('│')} model switched: ${targetModel}`);
      } else {
        const currentModel = session.selectedModel || process.env.CLAUDE_MODEL || '(未设置)';
        const providerName = providerConfig?.name || '系统默认';
        const lines = [
          `当前供应商: ${providerName}`,
          `可用模型:`,
          ...models.map(m => {
            const marker = m.id === currentModel ? ' ← 当前' : '';
            return `  ${m.id}${marker}`;
          }),
          '',
          `切换: /model <模型名>`,
          `查看供应商: /providers`,
        ];
        await sendText(fromUserId, contextToken, lines.join('\n'), botConfig);
      }
      return;
    }
```

- [ ] **Step 3: 新增 /providers 命令处理**

在 `isModelCommand` 之后（或之前），添加:

```js
    if (/^\/providers/i.test(text.trim())) {
      const providers = loadProviders();
      if (providers.length === 0) {
        await sendText(fromUserId, contextToken, '暂无配置的供应商。请在管理面板中添加。', botConfig);
        return;
      }

      const parts = text.trim().split(/\s+/);
      if (parts.length >= 2) {
        const arg = parts.slice(1).join(' ');
        // 尝试按 ID 或名称匹配
        const target = providers.find(p =>
          p.id === arg || p.name.toLowerCase().includes(arg.toLowerCase())
        );
        if (target) {
          setSessionProvider(fromUserId, botConfig.id, target.id);
          await sendText(fromUserId, contextToken, `已切换到供应商: ${target.name}`, botConfig);
          console.log(`  ${chalk.dim('│')} provider switched: ${target.name}`);
        } else {
          await sendText(fromUserId, contextToken, `未找到供应商: ${arg}\n使用 /providers 查看列表`, botConfig);
        }
      } else {
        const currentProvider = getSessionProviderName(fromUserId, botConfig.id);
        const lines = [
          '可用供应商:',
          ...providers.map(p => {
            const marker = p.id === session.providerId ? ' ← 当前' : '';
            return `  ${p.name} (${p.models.length} 个模型)${marker}`;
          }),
          '',
          `当前: ${currentProvider || '系统默认'}`,
          `切换: /providers <供应商名称>`,
        ];
        await sendText(fromUserId, contextToken, lines.join('\n'), botConfig);
      }
      return;
    }
```

- [ ] **Step 4: 修改 /stats 命令显示供应商信息**

在 `/^\/stats\b/i` 分支中，`lines` 数组添加一行:

```js
      const providerName = getSessionProviderName(fromUserId, botConfig.id);
      const lines = [
        '你的对话统计',
        '',
        `  消息数: ${session.messageCount}`,
        `  供应商: ${providerName || '系统默认'}`,
        `  当前模型: ${session.selectedModel || process.env.CLAUDE_MODEL || '默认'}`,
        `  会话已创建: ${age}`,
        `  缓冲媒体: ${(session.pendingMedia || []).length} 个`,
      ];
```

- [ ] **Step 5: 修改 help 命令增加 /providers**

```js
      const help = [
        '可用命令：',
        '',
        '  /help          — 显示此帮助',
        '  /status        — Bot 运行状态',
        '  /stats         — 你的对话统计',
        '  /model [模型名] — 切换模型',
        '  /providers [名] — 切换供应商',
        '  /reset         — 重置对话',
      ].join('\n');
```

- [ ] **Step 6: 传递 userId/botId 到 askClaude**

找到 `askClaude` 调用处（第 353-356 行），添加 `userId` 和 `botId` 到 options:

```js
      ({ reply, sessionId } = await askClaude(
        session.claudeSessionId,
        fullText,
        {
          systemPrompt: WECHAT_SYSTEM_PROMPT,
          isNew,
          model: session.selectedModel,
          botConfig,
          userId: fromUserId,
          botId: botConfig.id,
        },
      ));
```

同时修改重试调用（第 362-366 行）:

```js
        ({ reply, sessionId } = await askClaude(
          newSession.claudeSessionId,
          fullText,
          {
            systemPrompt: WECHAT_SYSTEM_PROMPT,
            isNew: true,
            model: session.selectedModel,
            botConfig,
            userId: fromUserId,
            botId: botConfig.id,
          },
        ));
```

- [ ] **Step 7: 提交**

```bash
git add src/index.js
git commit -m "feat: enhance /model with provider context, add /providers command"
```

---

### Task 5: Panel API 路由 — 供应商管理

**Files:**
- Modify: `src/panel/server.js`

- [ ] **Step 1: 引入 provider 函数**

在文件顶部的 import 块中添加:

```js
import {
  loadProviders, getProvider, addProvider, updateProvider, deleteProvider,
  setSessionProvider, getSessionProviderConfig, getSessionProviderName,
  fetchModelsFromProvider, testProviderConnection,
} from '../providers.js';
```

- [ ] **Step 2: 添加 API 路由（在 /api/version 之前）**

在 `app.get('/api/version', ...)` 之前添加以下路由:

```js
  // ---- 供应商管理 ----

  // 获取全部供应商
  app.get('/api/providers', (req, res) => {
    res.json(loadProviders());
  });

  // 新增供应商
  app.post('/api/providers', (req, res) => {
    const { name, apiKey, baseUrl, models } = req.body || {};
    try {
      const provider = addProvider({ name, apiKey, baseUrl, models });
      res.json(provider);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // 更新供应商
  app.put('/api/providers/:id', (req, res) => {
    try {
      const provider = updateProvider(req.params.id, req.body || {});
      res.json(provider);
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  // 删除供应商
  app.delete('/api/providers/:id', (req, res) => {
    try {
      deleteProvider(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // 切换会话供应商
  app.post('/api/providers/:id/activate', (req, res) => {
    const { userId, botId } = req.body || {};
    if (!userId || !botId) {
      return res.status(400).json({ error: 'userId and botId required' });
    }
    try {
      setSessionProvider(userId, botId, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // 获取会话当前供应商信息
  app.get('/api/providers/session/:userId/:botId', (req, res) => {
    const { userId, botId } = req.params;
    const config = getSessionProviderConfig(userId, botId);
    const allProviders = loadProviders();
    res.json({
      currentProvider: config ? { id: config.id, name: config.name, models: config.models } : null,
      availableProviders: allProviders.map(p => ({ id: p.id, name: p.name, models: p.models })),
    });
  });

  // 测试供应商连接
  app.post('/api/providers/test', async (req, res) => {
    const { apiKey, baseUrl } = req.body || {};
    if (!apiKey || !baseUrl) {
      return res.status(400).json({ error: 'apiKey and baseUrl required' });
    }
    const result = await testProviderConnection(baseUrl, apiKey);
    res.json(result);
  });

  // 从 API 拉取模型列表
  app.post('/api/providers/fetch-models', async (req, res) => {
    const { apiKey, baseUrl } = req.body || {};
    if (!apiKey || !baseUrl) {
      return res.status(400).json({ error: 'apiKey and baseUrl required' });
    }
    try {
      const models = await fetchModelsFromProvider(baseUrl, apiKey);
      res.json({ models });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
```

- [ ] **Step 3: 扩展 sessions API 返回供应商信息**

修改 `/api/sessions` 路由中的 session push 块，添加 `providerName`:

```js
        sessions.push({
          userId: s.userId,
          botId: s.botId,
          messageCount: s.messageCount || 0,
          selectedModel: s.selectedModel,
          providerId: s.providerId,                    // +++ 新增
          pendingMedia: (s.pendingMedia || []).length,
          updatedAt: s.updatedAt,
          age: Date.now() - s.updatedAt,
        });
```

- [ ] **Step 4: 提交**

```bash
git add src/panel/server.js
git commit -m "feat: add provider management API routes"
```

---

### Task 6: 前端 API 层

**Files:**
- Modify: `panel-ui/src/api.ts`

- [ ] **Step 1: 添加供应商类型和 API 函数**

在 `SessionData` 接口中添加 `providerId` 字段（可选）:

```ts
export interface SessionData {
  userId: string;
  botId: string;
  messageCount: number;
  selectedModel?: string;
  providerId?: string;            // +++ 新增
  pendingMedia: number;
  updatedAt: number;
  age: number;
}
```

在文件末尾 `connectLogStream` 之前添加:

```ts
// ── 供应商 ──

export interface ProviderData {
  id: string;
  name: string;
  apiKey: string;
  baseUrl: string;
  models: string[];
  createdAt: number;
  updatedAt: number;
}

export interface SessionProviderInfo {
  currentProvider: { id: string; name: string; models: string[] } | null;
  availableProviders: { id: string; name: string; models: string[] }[];
}

export async function fetchProviders(): Promise<ProviderData[]> {
  return request<ProviderData[]>('/providers');
}

export async function addProvider(data: { name: string; apiKey: string; baseUrl: string; models?: string[] }): Promise<ProviderData> {
  return request<ProviderData>('/providers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function updateProvider(id: string, data: Partial<ProviderData>): Promise<ProviderData> {
  return request<ProviderData>(`/providers/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function deleteProvider(id: string): Promise<void> {
  await request(`/providers/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function activateProvider(id: string, userId: string, botId: string): Promise<void> {
  await request(`/providers/${encodeURIComponent(id)}/activate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, botId }),
  });
}

export async function fetchSessionProviderInfo(userId: string, botId: string): Promise<SessionProviderInfo> {
  return request<SessionProviderInfo>(`/providers/session/${encodeURIComponent(userId)}/${encodeURIComponent(botId)}`);
}

export async function testProviderConnection(apiKey: string, baseUrl: string): Promise<{ success: boolean; latency: number; error?: string }> {
  return request('/providers/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey, baseUrl }),
  });
}

export async function fetchModelsFromProvider(apiKey: string, baseUrl: string): Promise<{ models: string[] }> {
  return request('/providers/fetch-models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey, baseUrl }),
  });
}
```

- [ ] **Step 2: 提交**

```bash
git add panel-ui/src/api.ts
git commit -m "feat: add provider API types and functions"
```

---

### Task 7: 供应商管理页面

**Files:**
- Create: `panel-ui/src/pages/ProvidersPage.tsx`

模式: 完全遵循 `BotsPage.tsx` 的 GSAP + React 风格。

- [ ] **Step 1: 创建 ProvidersPage.tsx**

```tsx
import { useState, useEffect, useRef } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import {
  fetchProviders, addProvider, updateProvider, deleteProvider,
  testProviderConnection, fetchModelsFromProvider,
  type ProviderData,
} from '../api';

function ProviderCard({
  provider, onEdit, onDelete, onFetchModels,
}: {
  provider: ProviderData;
  onEdit: (p: ProviderData) => void;
  onDelete: (p: ProviderData, el: HTMLElement | null) => void;
  onFetchModels: (p: ProviderData) => void;
}) {
  return (
    <div className="bot-card gsap-card">
      <div className="bot-card-header">
        <div className="bot-card-left">
          <span className="bot-dot" />
          <span className="bot-name">{provider.name}</span>
        </div>
        <div className="btn-group">
          <button className="btn btn-ghost" onClick={() => onEdit(provider)}>编辑</button>
          <button className="btn btn-ghost" onClick={() => onFetchModels(provider)}>探测模型</button>
          <button className="btn btn-danger" onClick={e => onDelete(provider, e.currentTarget.closest('.bot-card') as HTMLElement)}>删除</button>
        </div>
      </div>
      <div className="bot-meta">
        <div className="bot-meta-row">
          <span>Base URL</span>
          <span className="mono" style={{ maxWidth: '60%', overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'right' }}>{provider.baseUrl}</span>
        </div>
        <div className="bot-meta-row">
          <span>API Key</span>
          <span className="mono">{provider.apiKey.slice(0, 12)}...</span>
        </div>
        <div className="bot-meta-row">
          <span>模型 ({provider.models.length})</span>
          <span style={{ maxWidth: '60%', overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'right' }}>{provider.models.join(', ') || '未配置'}</span>
        </div>
        <div className="bot-meta-row">
          <span>创建时间</span>
          <span>{new Date(provider.createdAt).toLocaleString('zh-CN')}</span>
        </div>
      </div>
    </div>
  );
}

interface FormData {
  name: string;
  apiKey: string;
  baseUrl: string;
  models: string;
}

const EMPTY_FORM: FormData = { name: '', apiKey: '', baseUrl: '', models: '' };

export default function ProvidersPage() {
  const [providers, setProviders] = useState<ProviderData[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ProviderData | null>(null);
  const [form, setForm] = useState<FormData>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; latency: number; error?: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);

  const load = async () => {
    setLoading(true);
    try { setProviders(await fetchProviders()); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  useGSAP(() => {
    if (loading) return;
    const cards = pageRef.current?.querySelectorAll<HTMLElement>('.gsap-card');
    if (!cards?.length) return;
    gsap.fromTo(cards, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.35, stagger: 0.05, ease: 'power4.out' });
  }, { scope: pageRef, dependencies: [loading, providers.length], revertOnUpdate: true });

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setTestResult(null);
    setShowForm(true);
  };

  const openEdit = (p: ProviderData) => {
    setEditing(p);
    setForm({ name: p.name, apiKey: p.apiKey, baseUrl: p.baseUrl, models: p.models.join(', ') });
    setTestResult(null);
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!form.name || !form.apiKey || !form.baseUrl) return;
    setSaving(true);
    try {
      const data = {
        name: form.name,
        apiKey: form.apiKey,
        baseUrl: form.baseUrl,
        models: form.models.split(',').map(s => s.trim()).filter(Boolean),
      };
      if (editing) {
        await updateProvider(editing.id, data);
      } else {
        await addProvider(data);
      }
      setShowForm(false);
      await load();
    } catch (err) {
      alert('保存失败: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (provider: ProviderData, el: HTMLElement | null) => {
    if (!confirm(`确定删除 "${provider.name}"？`)) return;
    if (el) {
      await new Promise<void>(r => gsap.to(el, { autoAlpha: 0, scale: 0.9, height: 0, marginBottom: 0, padding: 0, duration: 0.3, ease: 'power2.in', onComplete: r }));
    }
    try {
      await deleteProvider(provider.id);
      setProviders(p => p.filter(b => b.id !== provider.id));
    } catch (err) {
      alert('删除失败: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const handleTest = async () => {
    if (!form.apiKey || !form.baseUrl) return;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testProviderConnection(form.apiKey, form.baseUrl);
      setTestResult(result);
    } catch (err) {
      setTestResult({ success: false, latency: 0, error: String(err) });
    } finally {
      setTesting(false);
    }
  };

  const handleFetchModels = async (provider?: ProviderData) => {
    const apiKey = provider?.apiKey || form.apiKey;
    const baseUrl = provider?.baseUrl || form.baseUrl;
    if (!apiKey || !baseUrl) return;

    setFetchingModels(true);
    try {
      const result = await fetchModelsFromProvider(apiKey, baseUrl);
      const modelsStr = result.models.join(', ');
      if (provider) {
        // 更新已保存的供应商
        await updateProvider(provider.id, { ...provider, models: result.models });
        await load();
      } else {
        // 填充表单
        setForm(f => ({ ...f, models: modelsStr }));
      }
    } catch (err) {
      alert('拉取模型列表失败: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setFetchingModels(false);
    }
  };

  return (
    <div ref={pageRef}>
      <div className="header-row">
        <h1 className="page-title">供应商管理</h1>
        <button className="btn btn-primary" onClick={openAdd}>+ 添加供应商</button>
      </div>

      {/* 添加/编辑表单弹窗 */}
      {showForm && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)', zIndex: 1000,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }} onClick={() => setShowForm(false)}>
          <div style={{
            background: 'var(--bg-surface)', borderRadius: 'var(--radius-lg)',
            padding: 24, width: 460, maxWidth: '90vw',
            boxShadow: 'var(--shadow-elevated)',
          }} onClick={e => e.stopPropagation()}>
            <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>
              {editing ? '编辑供应商' : '添加供应商'}
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                名称 *
                <input className="login-input" value={form.name}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="例如: DeepSeek 主站" />
              </label>

              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                API Key *
                <input className="login-input" value={form.apiKey} type="password"
                  onChange={e => setForm(f => ({ ...f, apiKey: e.target.value }))}
                  placeholder="sk-..." />
              </label>

              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Base URL *
                <input className="login-input" value={form.baseUrl}
                  onChange={e => setForm(f => ({ ...f, baseUrl: e.target.value }))}
                  placeholder="https://api.deepseek.com/anthropic" />
              </label>

              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                模型列表
                <input className="login-input" value={form.models}
                  onChange={e => setForm(f => ({ ...f, models: e.target.value }))}
                  placeholder="deepseek-v4-flash, deepseek-v4-pro（逗号分隔）" />
                <div style={{ marginTop: 4, display: 'flex', gap: 6 }}>
                  <button className="btn btn-ghost" onClick={() => handleFetchModels()}
                    disabled={fetchingModels || !form.apiKey || !form.baseUrl}>
                    {fetchingModels ? '拉取中...' : '从接口拉取模型列表'}
                  </button>
                  <button className="btn btn-ghost" onClick={handleTest}
                    disabled={testing || !form.apiKey || !form.baseUrl}>
                    {testing ? '测试中...' : '测试连接'}
                  </button>
                </div>
                {testResult && (
                  <div style={{ marginTop: 4, fontSize: 12, color: testResult.success ? 'var(--accent)' : 'var(--red)' }}>
                    {testResult.success
                      ? `连接成功 (${testResult.latency}ms)`
                      : `连接失败: ${testResult.error} (${testResult.latency}ms)`}
                  </div>
                )}
              </label>
            </div>

            <div className="btn-group" style={{ marginTop: 20, justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setShowForm(false)}>取消</button>
              <button className="btn btn-primary" onClick={handleSave}
                disabled={saving || !form.name || !form.apiKey || !form.baseUrl}>
                {saving ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {loading && <div className="empty-state">加载中...</div>}

      {!loading && providers.length === 0 && (
        <div className="empty-state">
          暂无供应商配置。点击「添加供应商」来配置你的第一个 API 供应商。
        </div>
      )}

      {!loading && providers.length > 0 && (
        <div className="bot-list">
          {providers.map(provider => (
            <ProviderCard
              key={provider.id}
              provider={provider}
              onEdit={openEdit}
              onDelete={handleDelete}
              onFetchModels={handleFetchModels}
            />
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: 提交**

```bash
git add panel-ui/src/pages/ProvidersPage.tsx
git commit -m "feat: add provider management page with GSAP animations"
```

---

### Task 8: 前端路由和导航

**Files:**
- Modify: `panel-ui/src/App.tsx`
- Modify: `panel-ui/src/components/Layout.tsx`

- [ ] **Step 1: App.tsx — 添加 /providers 路由**

```tsx
import ProvidersPage from './pages/ProvidersPage';

// 在 Routes 内 Layout 下添加:
          <Route path="/providers" element={<ProvidersPage />} />
```

完成后的 Routes 区域:

```tsx
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/bots" element={<BotsPage />} />
          <Route path="/providers" element={<ProvidersPage />} />
          <Route path="/sessions" element={<SessionsPage />} />
          <Route path="/logs" element={<LogsPage />} />
        </Route>
```

- [ ] **Step 2: Layout.tsx — 添加导航项**

在 `NAV_ITEMS` 数组中 `bots` 之后添加:

```tsx
const NAV_ITEMS = [
  { path: '/', label: '仪表盘', icon: 'grid' },
  { path: '/chat', label: '对话', icon: 'message' },
  { path: '/bots', label: 'Bot 管理', icon: 'bot' },
  { path: '/providers', label: '供应商', icon: 'box' },     // +++ 新增
  { path: '/sessions', label: '会话', icon: 'chat' },
  { path: '/logs', label: '日志', icon: 'list' },
];
```

在 `ICONS` 对象中添加 `box`:

```tsx
const ICONS: Record<string, React.ReactNode> = {
  grid:   (...),
  bot:    (...),
  chat:   (...),
  message: (...),
  list:   (...),
  box: (                                                         // +++ 新增
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 5l6-3 6 3v6l-6 3-6-3z"/><path d="M2 5l6 3 6-3"/><path d="M8 8v6"/>
    </svg>
  ),
};
```

- [ ] **Step 3: 提交**

```bash
git add panel-ui/src/App.tsx panel-ui/src/components/Layout.tsx
git commit -m "feat: add providers route and navigation"
```

---

### Task 9: Sessions 页面增强 — 显示供应商

**Files:**
- Modify: `panel-ui/src/pages/SessionsPage.tsx`

- [ ] **Step 1: 在 session 行中添加供应商列**

导入 API 函数:

```tsx
import { fetchSessions, fetchProviders, type SessionData, type ProviderData } from '../api';
```

添加 state:

```tsx
const [providers, setProviders] = useState<ProviderData[]>([]);

useEffect(() => { fetchProviders().then(setProviders).catch(() => {}); }, []);
```

修改表格列头，在「模型」和「最后活动」之间添加「供应商」列:

```tsx
          <div className="session-row session-header">
            <div className="session-cell">用户 ID</div>
            <div className="session-cell">Bot</div>
            <div className="session-cell">消息数</div>
            <div className="session-cell">模型</div>
            <div className="session-cell">供应商</div>
            <div className="session-cell">最后活动</div>
          </div>
```

修改 session 行内容:

```tsx
          {sessions.map((s, i) => {
            const provider = providers.find(p => p.id === s.providerId);
            return (
              <div key={i} className="session-row gsap-row">
                <div className="session-cell mono" title={s.userId}>{s.userId?.split('@')[0] || '—'}</div>
                <div className="session-cell">{s.botId || '—'}</div>
                <div className="session-cell mono">{s.messageCount}</div>
                <div className="session-cell">{s.selectedModel || '默认'}</div>
                <div className="session-cell">{provider?.name || '系统默认'}</div>
                <div className="session-cell mono">{timeAgo(s.age)}</div>
              </div>
            );
          })}
```

更新 `session-row` 的 grid-template-columns CSS，需要修改 `styles.css` 中:

```css
.session-row {
  display: grid;
  grid-template-columns: 2fr 1.5fr 1fr 1fr 1.5fr;    /* 原来 5 列 */
  /* 改为: */
  grid-template-columns: 2fr 1fr 1fr 1.2fr 1.2fr 1.5fr; /* 6 列 */
  ...
}
```

- [ ] **Step 2: 提交**

```bash
git add panel-ui/src/pages/SessionsPage.tsx panel-ui/src/styles.css
git commit -m "feat: add provider column to sessions page"
```

---

### Task 10: 版本号更新

- [ ] **Step 1: 更新 package.json 版本号（minor +1）**

```bash
# 当前版本: 查看 package.json 中的 version 字段
# 假设当前为 v2.0.0，更新为 v2.1.0
```

可通过 Node.js 脚本来实现，或手动编辑 `package.json` 中的 `version` 字段加 1 个 minor。

- [ ] **Step 2: 提交 + 完成**

```bash
git add package.json
git commit -m "chore: bump version to 2.1.0"
```
