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

  store.providers.splice(idx, 1);
  writeStore(store);
  return true;
}

export function getSessionProviderConfig(userId, botId) {
  if (!userId || !botId) return null;
  const session = getOrCreateSession(userId, botId);
  if (!session.providerId) return null;
  return getProvider(session.providerId);
}

export function setSessionProvider(userId, botId, providerId) {
  if (providerId) {
    const provider = getProvider(providerId);
    if (!provider) throw new Error(`Provider ${providerId} not found`);
  }
  // 切换供应商时，检查当前模型是否在新供应商的模型列表中
  const session = getOrCreateSession(userId, botId);
  let selectedModel = session.selectedModel;
  if (providerId && selectedModel) {
    const provider = getProvider(providerId);
    if (provider && !provider.models.includes(selectedModel)) {
      selectedModel = undefined;
    }
  }
  saveSession(userId, botId, { providerId, selectedModel });
  return true;
}

export async function fetchModelsFromProvider(baseUrl, apiKey) {
  const clean = baseUrl.replace(/\/+$/, '');
  const parent = clean.replace(/\/[^/]+$/, '') + '/v1/models';

  // 尝试路径: Anthropic 代理路径 -> 根域名路径（兼容 OpenAI 接口）
  const urls = [clean + '/v1/models'];
  if (parent !== urls[0]) urls.push(parent);

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: { 'Authorization': `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const body = await res.json();
        if (body.data && Array.isArray(body.data)) {
          return body.data.map(m => m.id).filter(Boolean);
        }
        if (Array.isArray(body)) {
          return body.map(m => m.id || m).filter(Boolean);
        }
        throw new Error('无法识别的模型列表格式');
      }
    } catch (err) {
      if (err.message && err.message.includes('无法识别的模型列表格式')) throw err;
    }
  }

  throw new Error(
    '自动拉取失败，该供应商不兼容标准模型列表接口。\n' +
    '请在「模型列表」字段中手动输入模型名称（逗号分隔）。'
  );
}

export async function testProviderConnection(baseUrl, apiKey) {
  const start = Date.now();
  try {
    const cleanUrl = baseUrl.replace(/\/+$/, '');
    // Anthropic 兼容接口统一使用 /v1/messages 端点
    // 发送轻量 POST 请求，预期返回 400（缺少参数）或 401（认证失败）
    const res = await fetch(cleanUrl + '/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-api-key': apiKey, 'Authorization': `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({ model: 'test', max_tokens: 1, messages: [] }),
      signal: AbortSignal.timeout(10000),
    });
    const latency = Date.now() - start;
    // 400 = 端点存在（请求格式问题），连接正常
    if (res.status === 400) {
      return { success: true, latency };
    }
    // 401 = 服务器可达，认证失败
    if (res.status === 401) {
      return { success: true, latency, note: '服务器可达（API Key 无效）' };
    }
    if (res.ok) {
      return { success: true, latency };
    }
    return { success: false, latency, error: `HTTP ${res.status}` };
  } catch (err) {
    return { success: false, latency: Date.now() - start, error: err.message };
  }
}

export function getSessionProviderName(userId, botId) {
  const cfg = getSessionProviderConfig(userId, botId);
  return cfg ? cfg.name : null;
}
