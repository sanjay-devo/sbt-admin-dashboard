import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, XCircle, Eye, Download } from 'lucide-react';
import { useData } from '../context/DataContext';
import { useDebounced } from '../lib/hooks';
import { useAdminActions } from '../lib/useActions';
import { cap, fmtDate, fmtDateTime, inRange, timeAgo, toMillis } from '../lib/format';
import { downloadCsv } from '../lib/csv';
import { ROLES, type UserDoc } from '../lib/types';
import { Avatar, DataTable, Empty, PageHead, SearchInput, Stat, StatusBadge, type Column } from '../components/ui';
import UserModal from '../components/UserModal';
import { useAuth } from '../context/AuthContext';

export default function UsersPage() {
  const [params, setParams] = useSearchParams();
  const { users, usersLoading, usersError, instMap, institutions, userMap, usersTruncated } = useData();
  const { user: me } = useAuth();
  const a = useAdminActions();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [role, setRole] = useState(params.get('role') || '');
  const [inst, setInst] = useState(params.get('institution') || '');
  const [status, setStatus] = useState(params.get('status') || '');
  const [approval, setApproval] = useState(params.get('approval') || '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [open, setOpen] = useState<UserDoc | null>(null);

  useEffect(() => {
    const uid = params.get('user');
    if (uid && userMap.get(uid)) { setOpen(userMap.get(uid)!); params.delete('user'); setParams(params, { replace: true }); }
  }, [params, userMap, setParams]);

  const rows = useMemo(() => {
    const s = dq.trim().toLowerCase();
    return users
      .filter((u) => {
        if (role && u.role !== role) return false;
        if (inst === '__none' ? !!u.institution_id : inst && u.institution_id !== inst) return false;
        if (status && (u.status || 'active') !== status) return false;
        if (approval && (u.approval_status || 'approved') !== approval) return false;
        if (!inRange(u.created_at, from, to)) return false;
        if (!s) return true;
        return [u.name, u.email, u.phone, u.id].some((x) => (x || '').toLowerCase().includes(s));
      })
      .sort((x, y) => toMillis(y.created_at) - toMillis(x.created_at));
  }, [users, dq, role, inst, status, approval, from, to]);

  const pending = users.filter((u) => u.approval_status === 'pending').length;
  const suspended = users.filter((u) => u.status === 'suspended').length;

  const cols: Column<UserDoc>[] = [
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
            <button className="btn btn-ghost btn-icon" title={u.role === 'user' ? 'Approve (choose role)' : 'Approve'} disabled={!!a.busy} onClick={() => (u.role === 'user' ? setOpen(u) : a.setApproval(u, 'approved'))}><CheckCircle2 size={16} style={{ color: 'var(--success)' }} /></button>
            <button className="btn btn-ghost btn-icon" title="Reject" disabled={!!a.busy} onClick={() => a.setApproval(u, 'rejected')}><XCircle size={16} style={{ color: 'var(--danger)' }} /></button>
          </>}
          <button className="btn btn-ghost btn-icon" title="View profile" onClick={() => setOpen(u)}><Eye size={16} /></button>
        </div>
      ),
    },
  ];

  const exportCsv = () => downloadCsv(`users-${new Date().toISOString().slice(0, 10)}`, rows.map((u) => ({
    uid: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, institution_id: u.institution_id, institution: instMap.get(u.institution_id || '')?.name,
    requested_institution: u.requested_institution_id ? (instMap.get(u.requested_institution_id)?.name || u.requested_institution_id) : (u.requested_institution_name || ''),
    institution_type: u.institution_type, approval_status: u.approval_status || 'approved', status: u.status || 'active', created_at: fmtDateTime(u.created_at), last_login: fmtDateTime(u.last_login),
  })));

  return (
    <>
      <PageHead title="User Management" sub="All admins, departments (school/college admins), drivers, students and new Android registrations" actions={<button className="btn btn-secondary" onClick={exportCsv} disabled={!rows.length}><Download size={16} /> Export CSV</button>} />
      <div className="grid grid-4 section">
        <Stat label="Total users" value={usersLoading ? null : users.length} sub={usersTruncated ? 'First 5,000 loaded' : undefined} />
        <Stat label="Pending approval" value={usersLoading ? null : pending} onClick={() => setApproval('pending')} />
        <Stat label="Suspended" value={usersLoading ? null : suspended} onClick={() => setStatus('suspended')} />
        <Stat label="Showing" value={usersLoading ? null : rows.length} />
      </div>
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Search name, email, phone" />
        <select className="select" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role"><option value="">All roles</option>{ROLES.map((r) => <option key={r} value={r}>{r === 'user' ? 'Unassigned (new)' : r === 'school' ? 'School / college admin' : cap(r)}</option>)}</select>
        <select className="select" value={inst} onChange={(e) => setInst(e.target.value)} aria-label="Institution"><option value="">All institutions</option><option value="__none">No institution</option>{institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select>
        <select className="select" value={approval} onChange={(e) => setApproval(e.target.value)} aria-label="Approval"><option value="">Any approval</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select>
        <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Registered from" />
        <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Registered to" />
      </div>
      <div className="card">
        <DataTable rows={rows} columns={cols} loading={usersLoading} error={usersError} onRowClick={setOpen} empty={<Empty title={users.length ? 'No matching users' : 'No users yet'} text={users.length ? 'Try a different search or filter.' : 'Users registering from the Android app will appear here.'} />} />
      </div>
      {open && <UserModal user={open} onClose={() => setOpen(null)} />}
    </>
  );
}
