import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { orderBy, limit } from 'firebase/firestore';
import { Send, X, Search } from 'lucide-react';
import { useData } from '../context/DataContext';
import { fetchCounts, peekCount, useCollection, useCountsVersion, useDebounced, type CountFilter } from '../lib/hooks';
import { searchUsers, useUsers } from '../lib/users';
import { api } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useConfirm } from '../context/ConfirmContext';
import { cap, fmtDateTime, fmtNum } from '../lib/format';
import type { NotificationDoc, UserDoc } from '../lib/types';
import { Alert, DataTable, Empty, Field, Modal, PageHead, StatusBadge, Tabs, type Column } from '../components/ui';

const AUDIENCES = [
  { id: 'all_institutions', label: 'All institutions' },
  { id: 'selected_institutions', label: 'Selected schools / colleges' },
  { id: 'selected_users', label: 'Selected users' },
  { id: 'user_group', label: 'User group (drivers / students / school admins)' },
] as const;
const TYPES = ['general', 'announcement', 'alert', 'maintenance', 'emergency'];
const GROUPS = [{ id: 'school', label: 'School / college admins' }, { id: 'driver', label: 'Drivers' }, { id: 'student', label: 'Students' }];

export default function Notifications() {
  const [params] = useSearchParams();
  const { institutions, instMap } = useData();
  const toast = useToast();
  const confirm = useConfirm();
  const hist = useCollection<NotificationDoc>('notifications', [orderBy('created_at', 'desc'), limit(300)], 'hist');
  const [tab, setTab] = useState<'compose' | 'history'>(params.get('compose') ? 'compose' : 'history');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [audience, setAudience] = useState<string>('all_institutions');
  const [type, setType] = useState('general');
  const [instIds, setInstIds] = useState<string[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [userIds, setUserIds] = useState<string[]>([]);
  const [uq, setUq] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<NotificationDoc | null>(null);
  const [statusF, setStatusF] = useState('');

  // Estimated recipients via aggregation counts (server resolves the authoritative list).
  // Was: filter a client-side copy of up to 5,000 user documents.
  const countSpecs = useMemo(() => {
    if (audience === 'selected_users') return null;
    if (audience === 'user_group' && !roles.length) return [];
    const R = roles.length ? roles : ['school', 'driver', 'student', 'user'];
    const base: CountFilter[] = [['status', '==', 'active'], ['role', 'in', R]];
    const scoped = audience === 'selected_institutions' || (audience === 'user_group' && instIds.length);
    return scoped ? instIds.map((i) => ({ path: 'users', filters: [...base, ['institution_id', '==', i]] as CountFilter[] })) : [{ path: 'users', filters: base }];
  }, [audience, roles, instIds]);
  const specKey = useDebounced(JSON.stringify(countSpecs), 400);
  useEffect(() => { const specs = JSON.parse(specKey) as typeof countSpecs; if (specs?.length) void fetchCounts(specs); }, [specKey]);
  const countsVersion = useCountsVersion();
  const estimate = useMemo(() => {
    if (audience === 'selected_users') return userIds.length;
    const specs = JSON.parse(specKey) as typeof countSpecs;
    if (!specs) return userIds.length;
    let n = 0;
    for (const sp of specs) { const c = peekCount(sp.path, sp.filters); if (c === null) return null; n += c; }
    return n;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audience, userIds.length, specKey, countsVersion]);

  // Server-side user search for "Selected users".
  const duq = useDebounced(uq, 300);
  const [searchRes, setSearchRes] = useState<UserDoc[]>([]);
  useEffect(() => {
    if (!duq.trim()) { setSearchRes([]); return; }
    let alive = true;
    searchUsers(duq).then((r) => alive && setSearchRes(r)).catch(() => alive && setSearchRes([]));
    return () => { alive = false; };
  }, [duq]);
  const userResults = useMemo(() => (uq.trim() ? searchRes.filter((u) => u.role !== 'admin' && !userIds.includes(u.id)).slice(0, 8) : []), [uq, searchRes, userIds]);
  const userMap = useUsers(useMemo(() => [...userIds, ...(view?.user_ids || []), view?.sent_by], [userIds, view]));

  const toggle = (arr: string[], set: (v: string[]) => void, v: string) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  const send = async () => {
    const er: Record<string, string> = {};
    if (title.trim().length < 3) er.title = 'Title must be at least 3 characters.';
    if (title.trim().length > 100) er.title = 'Title must be under 100 characters.';
    if (message.trim().length < 5) er.message = 'Message must be at least 5 characters.';
    if (message.trim().length > 1000) er.message = 'Message must be under 1000 characters.';
    if (audience === 'selected_institutions' && !instIds.length) er.inst = 'Select at least one institution.';
    if (audience === 'selected_users' && !userIds.length) er.users = 'Select at least one user.';
    if (audience === 'user_group' && !roles.length) er.roles = 'Select at least one user group.';
    setErrors(er);
    if (Object.keys(er).length) return;
    const ok = await confirm({ title: 'Send notification?', message: <>Send "<b>{title.trim()}</b>" to approximately <b>{estimate ?? '…'}</b> user{estimate === 1 ? '' : 's'}? Push notifications cannot be recalled.</>, confirmText: 'Send now', danger: type === 'emergency' });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await api.sendNotification({
        title: title.trim(), message: message.trim(), target_audience: audience, notification_type: type,
        institution_ids: audience === 'all_institutions' || audience === 'selected_users' ? [] : instIds,
        user_ids: audience === 'selected_users' ? userIds : [],
        roles: audience === 'selected_users' ? [] : roles,
      });
      if (r.status === 'sent') toast('success', `Delivered to ${r.success_count} device${r.success_count === 1 ? '' : 's'}`);
      else if (r.status === 'partial') toast('warning', `Sent with failures: ${r.success_count} delivered, ${r.failure_count} failed`);
      else if (r.status === 'no_recipients') toast('warning', 'Saved, but no recipients have a registered device (FCM token).');
      else toast('error', 'Notification failed to deliver. See history for details.');
      setTitle(''); setMessage(''); setInstIds([]); setUserIds([]); setRoles([]);
      setTab('history');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Failed to send');
    } finally { setBusy(false); }
  };

  const cols: Column<NotificationDoc>[] = [
    { key: 't', label: 'Title', render: (n) => <div style={{ minWidth: 180 }}><div className="truncate" style={{ fontWeight: 500, maxWidth: 280 }}>{n.title}</div><div className="caption truncate" style={{ maxWidth: 280 }}>{n.message}</div></div> },
    { key: 'a', label: 'Audience', render: (n) => AUDIENCES.find((a) => a.id === n.target_audience)?.label.split(' (')[0] || cap(n.target_audience) },
    { key: 'ty', label: 'Type', render: (n) => cap(n.notification_type) },
    { key: 'r', label: 'Recipients', align: 'right', render: (n) => fmtNum(n.recipient_count ?? 0) },
    { key: 'd', label: 'Delivered', align: 'right', render: (n) => fmtNum(n.success_count ?? 0) },
    { key: 'f', label: 'Failed', align: 'right', render: (n) => <span style={n.failure_count ? { color: 'var(--danger)' } : undefined}>{fmtNum(n.failure_count ?? 0)}</span> },
    { key: 's', label: 'Status', render: (n) => <StatusBadge value={n.status} /> },
    { key: 'c', label: 'Sent', render: (n) => <span className="nowrap">{fmtDateTime(n.created_at)}</span> },
  ];
  const histRows = hist.data.filter((n) => !statusF || n.status === statusF);

  return (
    <>
      <PageHead title="Notifications" sub="Send push notifications (FCM) through the secure backend" actions={tab === 'history' && <button className="btn btn-primary" onClick={() => setTab('compose')}><Send size={16} /> New notification</button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'compose', label: 'Compose' }, { id: 'history', label: 'History', count: hist.data.length }]} />

      {tab === 'compose' && (
        <div className="card card-pad" style={{ maxWidth: 820 }}>
          <div className="stack" style={{ gap: 16 }}>
            <div className="form-grid">
              <Field label="Title *" error={errors.title} full><input className="input" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} /></Field>
              <Field label="Message *" error={errors.message} hint={`${message.length}/1000`} full><textarea className="textarea" value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} /></Field>
              <Field label="Target audience *">
                <select className="select" value={audience} onChange={(e) => { setAudience(e.target.value); setErrors({}); }} aria-label="Audience">{AUDIENCES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select>
              </Field>
              <Field label="Notification type *">
                <select className="select" value={type} onChange={(e) => setType(e.target.value)} aria-label="Notification type">{TYPES.map((t) => <option key={t} value={t}>{cap(t)}</option>)}</select>
              </Field>
            </div>

            {(audience === 'selected_institutions' || audience === 'user_group') && (
              <Field label={audience === 'user_group' ? 'Limit to institutions (optional)' : 'Institution selection *'} error={errors.inst}>
                <div className="card" style={{ maxHeight: 220, overflowY: 'auto', padding: 8 }}>
                  {!institutions.length && <div className="caption" style={{ padding: 8 }}>No institutions.</div>}
                  {institutions.map((i) => (
                    <label key={i.id} className="checkbox" style={{ display: 'flex', padding: '6px 8px' }}>
                      <input type="checkbox" checked={instIds.includes(i.id)} onChange={() => toggle(instIds, setInstIds, i.id)} />
                      <span>{i.name} <span className="caption">· {cap(i.institution_type)}{i.status !== 'active' ? ` · ${i.status}` : ''}</span></span>
                    </label>
                  ))}
                </div>
                {institutions.length > 0 && <div className="row" style={{ marginTop: 6 }}><button type="button" className="btn btn-ghost btn-sm" onClick={() => setInstIds(institutions.map((i) => i.id))}>Select all</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => setInstIds([])}>Clear</button></div>}
              </Field>
            )}

            {audience !== 'selected_users' && (
              <Field label={audience === 'user_group' ? 'User groups *' : 'Limit to roles (optional)'} error={errors.roles}>
                <div className="row row-wrap">
                  {GROUPS.map((g) => <label key={g.id} className="checkbox" style={{ marginRight: 12 }}><input type="checkbox" checked={roles.includes(g.id)} onChange={() => toggle(roles, setRoles, g.id)} />{g.label}</label>)}
                </div>
              </Field>
            )}

            {audience === 'selected_users' && (
              <Field label="Selected users *" error={errors.users}>
                <div className="search" style={{ maxWidth: 'none' }}><Search size={16} /><input className="input" placeholder="Search users by name, email or phone" value={uq} onChange={(e) => setUq(e.target.value)} /></div>
                {userResults.length > 0 && (
                  <div className="card" style={{ marginTop: 6 }}>
                    {userResults.map((u) => <div key={u.id} className="bus-item" onClick={() => { setUserIds((x) => [...x, u.id]); setUq(''); }}>{u.name || u.email} <span className="caption">· {cap(u.role)} · {instMap.get(u.institution_id || '')?.name || '—'}</span></div>)}
                  </div>
                )}
                <div className="row row-wrap" style={{ marginTop: 8 }}>
                  {userIds.map((id) => <span key={id} className="badge plain">{userMap.get(id)?.name || userMap.get(id)?.email || id}<button type="button" className="btn btn-ghost" style={{ height: 18, padding: 0, width: 18 }} onClick={() => setUserIds((x) => x.filter((y) => y !== id))} aria-label="Remove"><X size={12} /></button></span>)}
                </div>
              </Field>
            )}

            {type === 'emergency' && <Alert kind="warning">Emergency notifications are sent with high priority.</Alert>}
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <span className="small muted">Estimated recipients: <b style={{ color: 'var(--text)' }}>{estimate ?? '…'}</b> active user{estimate === 1 ? '' : 's'} (only devices with an FCM token receive a push)</span>
              <button className="btn btn-primary" onClick={send} disabled={busy} aria-busy={busy || undefined}><Send size={16} /> {busy ? 'Sending…' : 'Send notification'}</button>
            </div>
          </div>
        </div>
      )}

      {tab === 'history' && (
        <>
          <div className="toolbar">
            <select className="select" value={statusF} onChange={(e) => setStatusF(e.target.value)} aria-label="Status"><option value="">All statuses</option><option value="sent">Sent</option><option value="partial">Partial</option><option value="failed">Failed</option><option value="no_recipients">No recipients</option></select>
          </div>
          <div className="card"><DataTable rows={histRows} columns={cols} loading={hist.loading} error={hist.error} onRowClick={setView} empty={<Empty title="No notifications yet" text="Sent notifications and their delivery status appear here." />} /></div>
        </>
      )}

      {view && (
        <Modal title="Notification details" onClose={() => setView(null)}>
          <dl className="kv">
            <dt>Title</dt><dd>{view.title}</dd>
            <dt>Message</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{view.message}</dd>
            <dt>Type</dt><dd>{cap(view.notification_type)}</dd>
            <dt>Audience</dt><dd>{AUDIENCES.find((a) => a.id === view.target_audience)?.label || view.target_audience}</dd>
            {!!view.institution_ids?.length && <><dt>Institutions</dt><dd>{view.institution_ids.map((i) => instMap.get(i)?.name || i).join(', ')}</dd></>}
            {!!view.roles?.length && <><dt>Roles</dt><dd>{view.roles.join(', ')}</dd></>}
            {!!view.user_ids?.length && <><dt>Users</dt><dd>{view.user_ids.map((u) => userMap.get(u)?.name || u).join(', ')}</dd></>}
            <dt>Status</dt><dd><StatusBadge value={view.status} /></dd>
            <dt>Recipients</dt><dd>{view.recipient_count ?? 0} users · {view.token_count ?? 0} devices</dd>
            <dt>Delivered</dt><dd>{view.success_count ?? 0}</dd>
            <dt>Failed</dt><dd>{view.failure_count ?? 0}</dd>
            {view.error && <><dt>Error</dt><dd style={{ color: 'var(--danger)' }}>{view.error}</dd></>}
            <dt>Sent at</dt><dd>{fmtDateTime(view.created_at)}</dd>
            <dt>Sent by</dt><dd>{userMap.get(view.sent_by || '')?.email || view.sent_by || '—'}</dd>
          </dl>
        </Modal>
      )}
    </>
  );
}
