import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { doc, getDoc, orderBy, Timestamp, where, type QueryConstraint } from 'firebase/firestore';
import { CheckCircle2, XCircle, Eye, Download } from 'lucide-react';
import { useData } from '../context/DataContext';
import { db } from '../lib/firebase';
import { useCount, useDebounced, usePagedCollection, type CountFilter } from '../lib/hooks';
import { fetchAllUsers, primeUsers, searchUsers } from '../lib/users';
import { useAdminActions } from '../lib/useActions';
import { useToast } from '../context/ToastContext';
import { cap, fmtDate, fmtDateTime, inRange, timeAgo, toMillis } from '../lib/format';
import { downloadCsv } from '../lib/csv';
import { ROLES, type UserDoc } from '../lib/types';
import { Avatar, DataTable, Empty, PageHead, SearchInput, Stat, StatusBadge, type Column, DateFilter } from '../components/ui';
import UserModal from '../components/UserModal';
import { useAuth } from '../context/AuthContext';

const PAGE_SIZE = 60; // three table pages per server page
const dayStart = (d: string) => Timestamp.fromDate(new Date(d + 'T00:00:00'));
const dayEnd = (d: string) => Timestamp.fromDate(new Date(d + 'T23:59:59.999'));

/**
 * User Management. Users are loaded page by page from Firestore with the filters applied server-side
 * (where + orderBy(created_at) + limit/startAfter), counts come from aggregation queries, search is a
 * server-side prefix search, and CSV export fetches the matching users only when clicked.
 * (Previously: every page downloaded up to 5,000 full user documents through a global listener.)
 */
export default function UsersPage() {
  const [params, setParams] = useSearchParams();
  const { instMap, institutions } = useData();
  const { user: me } = useAuth();
  const toast = useToast();
  const a = useAdminActions();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 300);
  const [role, setRole] = useState(params.get('role') || '');
  const [inst, setInst] = useState(params.get('institution') || '');
  const [status, setStatus] = useState(params.get('status') || '');
  const [approval, setApproval] = useState(params.get('approval') || '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [open, setOpen] = useState<UserDoc | null>(null);
  const [exporting, setExporting] = useState<number | null>(null);

  // Deep link (?user=<uid>): read just that document.
  useEffect(() => {
    const uid = params.get('user');
    if (!uid) return;
    params.delete('user');
    setParams(params, { replace: true });
    getDoc(doc(db, 'users', uid)).then((s) => { if (s.exists()) setOpen({ id: s.id, ...(s.data() as object) } as UserDoc); }).catch(() => undefined);
  }, [params, setParams]);

  // Equality filters run on the server. "No institution" = institution_id == null.
  const eq: CountFilter[] = useMemo(() => [
    ...(role ? [['role', '==', role] as CountFilter] : []),
    ...(inst ? [['institution_id', '==', inst === '__none' ? null : inst] as CountFilter] : []),
    ...(status ? [['status', '==', status] as CountFilter] : []),
    ...(approval ? [['approval_status', '==', approval] as CountFilter] : []),
    ...(from ? [['created_at', '>=', dayStart(from)] as CountFilter] : []),
    ...(to ? [['created_at', '<=', dayEnd(to)] as CountFilter] : []),
  ], [role, inst, status, approval, from, to]);
  const constraints: QueryConstraint[] = useMemo(() => [...eq.map(([f, op, v]) => where(f, op, v)), orderBy('created_at', 'desc')], [eq]);
  const key = JSON.stringify(eq.map(([f, op, v]) => [f, op, v instanceof Timestamp ? v.seconds : v]));
  const paged = usePagedCollection<UserDoc>('users', constraints, key, PAGE_SIZE, true, primeUsers);

  // Server-side search (prefix on email / name / phone, or exact uid); other filters applied to the matches.
  const [found, setFound] = useState<UserDoc[] | null>(null);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const s = dq.trim();
    if (!s) { setFound(null); return; }
    let alive = true;
    setSearching(true);
    searchUsers(s).then((r) => { if (alive) setFound(r); }).catch(() => { if (alive) setFound([]); }).finally(() => { if (alive) setSearching(false); });
    return () => { alive = false; };
  }, [dq]);

  const matchesFilters = useCallback((u: UserDoc) => {
    if (role && u.role !== role) return false;
    if (inst === '__none' ? !!u.institution_id : inst && u.institution_id !== inst) return false;
    if (status && (u.status || 'active') !== status) return false;
    if (approval && (u.approval_status || 'approved') !== approval) return false;
    return inRange(u.created_at, from, to);
  }, [role, inst, status, approval, from, to]);

  const rows = useMemo(() => {
    const s = dq.trim().toLowerCase();
    if (!s) return paged.data;
    // Search results from the server + substring matches among rows already loaded.
    const out = new Map<string, UserDoc>();
    (found || []).filter(matchesFilters).forEach((u) => out.set(u.id, u));
    paged.data.forEach((u) => { if ([u.name, u.email, u.phone, u.id].some((x) => (x || '').toLowerCase().includes(s))) out.set(u.id, u); });
    return [...out.values()].sort((x, y) => toMillis(y.created_at) - toMillis(x.created_at));
  }, [dq, paged.data, found, matchesFilters]);

  const cTotal = useCount('users', []);
  const cPending = useCount('users', [['approval_status', '==', 'pending']]);
  const cSusp = useCount('users', [['status', '==', 'suspended']]);
  const cMatching = useCount('users', eq, eq.length > 0);
  const searchingActive = !!dq.trim();

  const busy = a.busy;
  const cols: Column<UserDoc>[] = useMemo(() => [
    { key: 'n', label: 'User', render: (u) => <div className="row" style={{ minWidth: 200 }}><Avatar name={u.name} src={u.photo_url} /><div style={{ minWidth: 0 }}><div className="truncate" style={{ fontWeight: 500 }}>{u.name || '—'}</div><div className="caption truncate">{u.email || u.id}</div></div></div> },
    { key: 'p', label: 'Phone', render: (u) => <span className="nowrap">{u.phone || '—'}</span> },
    { key: 'r', label: 'Role', render: (u) => <span className="badge plain">{u.role === 'user' ? 'New (unassigned)' : u.role === 'school' ? 'Department' : cap(u.role)}</span> },
    { key: 'i', label: 'Institution', render: (u) => u.institution_id || !(u.requested_institution_id || u.requested_institution_name)
      ? <span className="truncate" style={{ display: 'inline-block', maxWidth: 180 }}>{instMap.get(u.institution_id || '')?.name || (u.institution_id ? u.institution_id : '—')}</span>
      : <span className="truncate caption" style={{ display: 'inline-block', maxWidth: 180 }} title="Requested at registration">Requested: {instMap.get(u.requested_institution_id || '')?.name || u.requested_institution_name || u.requested_institution_id}</span> },
    { key: 'a', label: 'Approval', render: (u) => <StatusBadge value={u.approval_status || 'approved'} /> },
    { key: 's', label: 'Status', render: (u) => <StatusBadge value={u.status || 'active'} /> },
    { key: 'c', label: 'Registered', render: (u) => <span className="nowrap">{fmtDate(u.created_at)}</span> },
    { key: 'l', label: 'Last login', render: (u) => <span className="nowrap" title={fmtDateTime(u.last_login)}>{timeAgo(u.last_login)}</span> },
    {
      key: 'x', label: '', align: 'right', render: (u) => (
        <div className="actions" onClick={(e) => e.stopPropagation()}>
          {u.approval_status === 'pending' && u.id !== me?.uid && <>
            <button className="btn btn-ghost btn-icon" title={u.role === 'user' ? 'Approve (choose role)' : 'Approve'} disabled={!!busy} aria-busy={busy === 'appr:' + u.id || undefined} onClick={() => (u.role === 'user' ? setOpen(u) : a.setApproval(u, 'approved'))}><CheckCircle2 size={16} style={{ color: 'var(--success)' }} /></button>
            <button className="btn btn-ghost btn-icon" title="Reject" disabled={!!busy} onClick={() => a.setApproval(u, 'rejected')}><XCircle size={16} style={{ color: 'var(--danger)' }} /></button>
          </>}
          <button className="btn btn-ghost btn-icon" title="View profile" onClick={() => setOpen(u)}><Eye size={16} /></button>
        </div>
      ),
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [instMap, me?.uid, busy, a.setApproval]);

  const exportCsv = async () => {
    setExporting(0);
    try {
      const s = dq.trim();
      const all = s ? rows : await fetchAllUsers(constraints, setExporting);
      downloadCsv(`users-${new Date().toISOString().slice(0, 10)}`, all.map((u) => ({
        uid: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, institution_id: u.institution_id, institution: instMap.get(u.institution_id || '')?.name,
        requested_institution: u.requested_institution_id ? (instMap.get(u.requested_institution_id)?.name || u.requested_institution_id) : (u.requested_institution_name || ''),
        institution_type: u.institution_type, approval_status: u.approval_status || 'approved', status: u.status || 'active', created_at: fmtDateTime(u.created_at), last_login: fmtDateTime(u.last_login),
      })));
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Export failed');
    } finally {
      setExporting(null);
    }
  };

  const showing = searchingActive ? rows.length : eq.length ? cMatching.count : cTotal.count;
  return (
    <>
      <PageHead title="User Management" sub="All admins, departments (school/college admins), drivers, students and new Android registrations" actions={
        <button className="btn btn-secondary" onClick={exportCsv} disabled={exporting !== null || (!rows.length && !paged.loading)} aria-busy={exporting !== null || undefined}>
          <Download size={16} /> {exporting !== null ? `Exporting${exporting ? ` ${exporting.toLocaleString()}` : ''}…` : 'Export CSV'}
        </button>} />
      <div className="grid grid-4 section">
        <Stat label="Total users" value={cTotal.error ? '—' : cTotal.count} />
        <Stat label="Pending approval" value={cPending.error ? '—' : cPending.count} onClick={() => setApproval('pending')} />
        <Stat label="Suspended" value={cSusp.error ? '—' : cSusp.count} onClick={() => setStatus('suspended')} />
        <Stat label={searchingActive ? 'Search matches' : 'Matching filters'} value={searchingActive && searching && !found ? null : showing ?? null} sub={!searchingActive && paged.hasMore ? `${paged.data.length.toLocaleString()} loaded` : undefined} />
      </div>
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Search name, email, phone" />
        <select className="select" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role"><option value="">All roles</option>{ROLES.map((r) => <option key={r} value={r}>{r === 'user' ? 'Unassigned (new)' : r === 'school' ? 'School / college admin' : cap(r)}</option>)}</select>
        <select className="select" value={inst} onChange={(e) => setInst(e.target.value)} aria-label="Institution"><option value="">All institutions</option><option value="__none">No institution</option>{institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select>
        <select className="select" value={approval} onChange={(e) => setApproval(e.target.value)} aria-label="Approval"><option value="">Any approval</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select>
        <DateFilter label="Registered from" value={from} onChange={setFrom} />
        <DateFilter label="Registered to" value={to} onChange={setTo} />
      </div>
      {searchingActive && <div className="caption" style={{ marginBottom: 8 }}>{searching ? 'Searching…' : 'Matches names, emails and phone numbers that start with your search, plus loaded users containing it.'}</div>}
      <div className="card">
        <DataTable
          rows={rows} columns={cols} loading={paged.loading || (searchingActive && searching && !found)} error={paged.error} onRowClick={setOpen}
          hasMore={!searchingActive && paged.hasMore} loadingMore={paged.loadingMore} onLoadMore={paged.loadMore}
          empty={<Empty title={eq.length || searchingActive ? 'No matching users' : 'No users yet'} text={eq.length || searchingActive ? 'Try a different search or filter.' : 'Users registering from the Android app will appear here.'} />}
        />
      </div>
      {open && <UserModal user={open} onClose={() => setOpen(null)} />}
    </>
  );
}
