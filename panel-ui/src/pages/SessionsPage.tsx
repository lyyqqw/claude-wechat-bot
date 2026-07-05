import { useState, useEffect, useRef, useLayoutEffect, createPortal } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { fetchSessions, fetchProviders, activateProvider, clearSessionProvider, type SessionData, type ProviderData } from '../api';

// 自定义供应商下拉，匹配 btn-ghost 风格
function ProviderDropdown({
  value, providers, userId, botId, onSwitch,
}: {
  value?: string;
  providers: ProviderData[];
  userId: string;
  botId: string;
  onSwitch: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const toggleOpen = () => setOpen(prev => !prev);

  // 用 useLayoutEffect 读取按钮位置（DOM 已提交后），确保值正确
  useLayoutEffect(() => {
    if (open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 2, left: r.left });
    }
  }, [open]);

  // 点击外部关闭
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node) &&
          btnRef.current && !btnRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  // 入场动画
  useGSAP(() => {
    if (!open || !menuRef.current) return;
    gsap.fromTo(menuRef.current, { autoAlpha: 0, y: -4 }, { autoAlpha: 1, y: 0, duration: 0.15, ease: 'power2.out' });
  }, { dependencies: [open], revertOnUpdate: true });

  const current = providers.find(p => p.id === value);
  const label = current?.name || '系统默认';

  const handleSelect = async (providerId: string) => {
    setOpen(false);
    try {
      if (providerId) {
        await activateProvider(providerId, userId, botId);
      } else {
        await clearSessionProvider(userId, botId);
      }
      await onSwitch();
    } catch (err) {
      alert('切换失败: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  return (
    <div style={{ display: 'inline-block' }}>
      <button ref={btnRef} className="btn btn-ghost" style={{ fontSize: 12, padding: '3px 8px', minWidth: 80, textAlign: 'left', justifyContent: 'space-between', gap: 4 }}
        onClick={toggleOpen} type="button">
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 80, display: 'inline-block' }}>{label}</span>
        <svg width="8" height="6" viewBox="0 0 8 6" fill="none" style={{ flexShrink: 0, transition: 'transform 0.15s', transform: open ? 'rotate(180deg)' : undefined }}>
          <path d="M1 1.5l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>
      {open && createPortal(
        <div ref={menuRef} style={{
          position: 'fixed', zIndex: 1000, minWidth: 150,
          top: pos.top, left: pos.left,
          background: 'var(--bg-surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)', boxShadow: 'var(--shadow-elevated)',
          padding: 4,
        }}>
          <div className="session-provider-option" data-selected={!value}
            onClick={() => handleSelect('')}>
            系统默认
          </div>
          {providers.map(p => (
            <div key={p.id} className="session-provider-option" data-selected={p.id === value}
              onClick={() => handleSelect(p.id)}>
              {p.name}
            </div>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

function timeAgo(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.floor(h / 24)} 天前`;
}

export default function SessionsPage() {
  const [sessions, setSessions] = useState<SessionData[]>([]);
  const [providers, setProviders] = useState<ProviderData[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const pageRef = useRef<HTMLDivElement>(null);

  const load = async (userId?: string) => {
    setLoading(true);
    try { setSessions(await fetchSessions(userId || undefined)); } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => { fetchProviders().then(setProviders).catch(() => {}); }, []);

  useGSAP(() => {
    if (loading) return;
    const rows = pageRef.current?.querySelectorAll<HTMLElement>('.gsap-row');
    if (!rows?.length) return;
    gsap.fromTo(rows, { autoAlpha: 0, x: -8 }, { autoAlpha: 1, x: 0, duration: 0.3, stagger: 0.03, ease: 'power4.out' });
  }, { scope: pageRef, dependencies: [loading], revertOnUpdate: true });

  const handleSearch = () => load(search);

  return (
    <div ref={pageRef}>
      <div className="header-row">
        <h1 className="page-title">会话</h1>
        <div className="btn-group">
          <input className="search-input" placeholder="搜索用户 ID..." value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSearch()} />
          <button className="btn btn-primary" onClick={handleSearch}>搜索</button>
          <button className="btn btn-ghost" onClick={() => { setSearch(''); load(); }}>清除</button>
        </div>
      </div>

      {loading && <div className="empty-state">加载中...</div>}
      {!loading && sessions.length === 0 && <div className="empty-state">暂无活跃会话。</div>}

      {!loading && sessions.length > 0 && (
        <div className="session-table">
          <div className="session-row session-header">
            <div className="session-cell">用户 ID</div>
            <div className="session-cell">Bot</div>
            <div className="session-cell">消息数</div>
            <div className="session-cell">模型</div>
            <div className="session-cell">供应商</div>
            <div className="session-cell">最后活动</div>
          </div>
          {sessions.map((s, i) => {
            const currentProvider = providers.find(p => p.id === s.providerId);
            return (
              <div key={i} className="session-row gsap-row">
                <div className="session-cell mono" title={s.userId}>{s.userId?.split('@')[0] || '—'}</div>
                <div className="session-cell">{s.botId || '—'}</div>
                <div className="session-cell mono">{s.messageCount}</div>
                <div className="session-cell">{s.selectedModel || '默认'}</div>
                <div className="session-cell">
                  <ProviderDropdown
                    value={s.providerId}
                    providers={providers}
                    userId={s.userId}
                    botId={s.botId}
                    onSwitch={async () => { setSessions(await fetchSessions()); }}
                  />
                </div>
                <div className="session-cell mono">{timeAgo(s.age)}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
