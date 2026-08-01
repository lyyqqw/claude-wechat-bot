import { useState, useEffect, useRef } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import {
  fetchProviders, addProvider, updateProvider, deleteProvider,
  testProviderConnection, fetchModelsFromProvider,
  type ProviderData,
} from '../api';

function ProviderCard({
  provider, onEdit, onDelete, onFetchModels, deleting,
}: {
  provider: ProviderData;
  onEdit: (p: ProviderData) => void;
  onDelete: (p: ProviderData, el: HTMLElement | null) => void;
  onFetchModels: (p: ProviderData) => void;
  deleting: boolean;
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
          <button className="btn btn-ghost" onClick={() => onFetchModels(provider)}>拉取模型列表</button>
          <button className="btn btn-danger" onClick={e => onDelete(provider, e.currentTarget.closest('.bot-card') as HTMLElement)} disabled={deleting}>删除</button>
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

// 国内主流供应商预设模板（Anthropic 兼容接口）
const PRESETS = [
  { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/anthropic', models: 'deepseek-v4-flash, deepseek-v4-pro' },
  { name: 'SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1/anthropic', models: '' },
  { name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/anthropic', models: '' },
  { name: '阿里百炼', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/anthropic', models: '' },
  { name: 'MiniMax', baseUrl: 'https://api.minimax.chat/v1/anthropic', models: '' },
  { name: '火山方舟', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3/anthropic', models: '' },
  { name: 'Moonshot', baseUrl: 'https://api.moonshot.cn/anthropic', models: '' },
  { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1/anthropic', models: '' },
];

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
  const [testResult, setTestResult] = useState<{ success: boolean; latency: number; error?: string; note?: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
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
    setDeleting(provider.id);
    if (el) {
      await new Promise<void>(r => gsap.to(el, { autoAlpha: 0, scale: 0.9, height: 0, marginBottom: 0, padding: 0, duration: 0.3, ease: 'power2.in', onComplete: r }));
    }
    try {
      await deleteProvider(provider.id);
      setProviders(p => p.filter(b => b.id !== provider.id));
    } catch (err) {
      alert('删除失败: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setDeleting(null);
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
        await updateProvider(provider.id, { ...provider, models: result.models });
        await load();
      } else {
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

            {!editing && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, color: 'var(--text-dim)', marginBottom: 6 }}>快速添加（点击自动填入配置）</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {PRESETS.map(p => (
                    <button key={p.name} className="btn btn-ghost"
                      style={{ fontSize: 11, padding: '3px 8px' }}
                      onClick={() => setForm({ name: p.name, apiKey: form.apiKey, baseUrl: p.baseUrl, models: p.models })}>
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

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
                      ? `连接成功 (${testResult.latency}ms)${testResult.note ? ' · ' + testResult.note : ''}`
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
              deleting={deleting === provider.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}
