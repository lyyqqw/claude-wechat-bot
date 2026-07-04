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
  saveSession(userId, botId, { providerId });
  return true;
}

export async function fetchModelsFromProvider(baseUrl, apiKey) {
  const url = baseUrl.replace(/\/+$/, '') + '/v1/models';
  const res = await fetch(url, {
    headers: { 'Authorization': `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  const body = await res.json();
  if (body.data && Array.isArray(body.data)) {
    return body.data.map(m => m.id).filter(Boolean);
  }
  if (Array.isArray(body)) {
    return body.map(m => m.id || m).filter(Boolean);
  }
  throw new Error('Unrecognized model list format');
}

export async function testProviderConnection(baseUrl, apiKey) {
  const start = Date.now();
  try {
    const cleanUrl = baseUrl.replace(/\/+$/, '');
    // 对 Anthropic 兼容接口，直接 GET 根路径即可验证连通性
    // 任何 HTTP 响应（即使 401/403/405）都说明连接正常
    const res = await fetch(cleanUrl, {
      headers: { 'Authorization': `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000),
    });
    const latency = Date.now() - start;
    // 404 可能是路径问题，尝试 /v1/models 作为备选
    if (res.status === 404) {
      const fallback = await fetch(cleanUrl + '/v1/models', {
        headers: { 'Authorization': `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(5000),
      });
      const fallbackLatency = Date.now() - start;
      if (fallback.ok || (fallback.status >= 400 && fallback.status < 500)) {
        return { success: true, latency: fallbackLatency };
      }
      return { success: false, latency: fallbackLatency, error: `HTTP ${fallback.status}` };
    }
    // 401/403 = 服务器可达但认证失败 — 连接测试通过
    if (res.status === 401 || res.status === 403) {
      return { success: true, latency, note: '服务器可达（认证信息待验证）' };
    }
    if (!res.ok && res.status !== 405) {
      return { success: false, latency, error: `HTTP ${res.status}` };
    }
    return { success: true, latency };
  } catch (err) {
    return { success: false, latency: Date.now() - start, error: err.message };
  }
}

export function getSessionProviderName(userId, botId) {
  const cfg = getSessionProviderConfig(userId, botId);
  return cfg ? cfg.name : null;
}
