import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { UserPlus, Eye, ArrowLeftRight, Power, CheckCircle2, KeyRound } from 'lucide-react';
import { useData } from '../context/DataContext';
import { where } from 'firebase/firestore';
import { useCollection, useDebounced } from '../lib/hooks';
import { useAdminActions } from '../lib/useActions';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { cap, fmtDateTime, timeAgo } from '../lib/format';
import type { UserDoc } from '../lib/types';
import { Avatar, CopyField, DataTable, Empty, Field, Modal, PageHead, SearchInput, StatusBadge, type Column } from '../components/ui';
import InviteAdminModal from '../components/InviteAdminModal';
import UserModal from '../components/UserModal';

export default function SchoolAdmins() {
  const [params, setParams] = useSearchParams();
  const { instMap, institutions } = useData();
  // Only department/school admins are read (role == 'school'), not the whole users collection.
  const adminsQ = useCollection<UserDoc>('users', [where('role', '==', 'school')], 'school-admins');
  const a = useAdminActions();
  const confirm = useConfirm();
  const toast = useToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [inst, setInst] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [invite, setInvite] = useState(!!params.get('invite'));
  const [view, setView] = useState<UserDoc | null>(null);
  const [reassign, setReassign] = useState<UserDoc | null>(null);
  const [target, setTarget] = useState('');
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);

  useEffect(() => { if (params.get('invite')) { params.delete('invite'); setParams(params, { replace: true }); } }, [params, setParams]);

  const admins = adminsQ.data;
  const rows = useMemo(() => {
    const s = dq.trim().toLowerCase();
    return admins.filter((u) => {
      if (inst && u.institution_id !== inst) return false;
      if (type && (u.institution_type || instMap.get(u.institution_id || '')?.institution_type) !== type) return false;
      if (status && (u.status || 'active') !== status) return false;
      return !s || [u.name, u.email, u.phone].some((x) => (x || '').toLowerCase().includes(s));
    });
  }, [admins, dq, inst, type, status, instMap]);

  const toggleAccess = async (u: UserDoc) => {
    const enable = (u.status || 'active') !== 'active';
    const ok = await confirm({
      title: `${enable ? 'Activate' : 'Deactivate'} administrator access?`,
      message: enable ? `${u.name || u.email} will be able to manage their institution in the Android app again.` : `${u.name || u.email} will be signed out and blocked from managing their institution.`,
      confirmText: enable ? 'Activate' : 'Deactivate',
      danger: !enable,
    });
    if (ok) a.run('acc:' + u.id, () => api.setAdminAccess({ uid: u.id, enabled: enable }), enable ? 'Access activated' : 'Access deactivated');
  };

  const resetAccess = async (u: UserDoc) => {
    const ok = await confirm({ title: 'Generate password reset link?', message: `A one-time secure Firebase link will be generated for ${u.email}. Share it only with the administrator.`, confirmText: 'Generate link' });
    if (!ok) return;
    try { const r = await api.generatePasswordResetLink({ uid: u.id }); setLink({ email: r.email, url: r.link }); }
    catch (e) { toast('error', e instanceof Error ? e.message : 'Failed'); }
  };

  const doReassign = async () => {
    if (!reassign || !target) return;
    const ok = await a.run('re:' + reassign.id, () => api.assignInstitutionAdmin({ uid: reassign.id, institution_id: target }), 'Administrator reassigned');
    if (ok) { setReassign(null); setTarget(''); }
  };

  const cols: Column<UserDoc>[] = [
    { key: 'n', label: 'Administrator', render: (u) => <div className="row" style={{ minWidth: 200 }}><Avatar name={u.name} src={u.photo_url} /><div style={{ minWidth: 0 }}><div className="truncate" style={{ fontWeight: 500 }}>{u.name || '—'}</div><div className="caption truncate">{u.email}</div></div></div> },
    { key: 'p', label: 'Phone', render: (u) => u.phone || '—' },
    { key: 'i', label: 'Institution', render: (u) => instMap.get(u.institution_id || '')?.name || <span className="muted">Unassigned</span> },
    { key: 't', label: 'Type', render: (u) => cap(u.institution_type || instMap.get(u.institution_id || '')?.institution_type || '') },
    { key: 's', label: 'Access', render: (u) => <StatusBadge value={u.status || 'active'} /> },
    { key: 'l', label: 'Last login', render: (u) => <span title={fmtDateTime(u.last_login)}>{timeAgo(u.last_login)}</span> },
    {
      key: 'x', label: '', align: 'right', render: (u) => (
        <div className="actions" onClick={(e) => e.stopPropagation()}>
          <button className="btn btn-ghost btn-icon" title="View details" onClick={() => setView(u)}><Eye size={16} /></button>
          <button className="btn btn-ghost btn-icon" title="Change institution" onClick={() => { setReassign(u); setTarget(u.institution_id || ''); }}><ArrowLeftRight size={16} /></button>
          <button className="btn btn-ghost btn-icon" title={(u.status || 'active') === 'active' ? 'Deactivate access' : 'Activate access'} disabled={!!a.busy} aria-busy={a.busy === 'acc:' + u.id || undefined} onClick={() => toggleAccess(u)}>
            {(u.status || 'active') === 'active' ? <Power size={16} /> : <CheckCircle2 size={16} />}
          </button>
          <button className="btn btn-ghost btn-icon" title="Reset account access" disabled={!u.email} onClick={() => resetAccess(u)}><KeyRound size={16} /></button>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHead title="School Administrators" sub="Institution administrators manage only their assigned school or college via the Android app" actions={<button className="btn btn-primary" onClick={() => setInvite(true)}><UserPlus size={16} /> Invite administrator</button>} />
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Search name, email, phone" />
        <select className="select" value={inst} onChange={(e) => setInst(e.target.value)} aria-label="Institution"><option value="">All institutions</option>{institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        <select className="select" value={type} onChange={(e) => setType(e.target.value)} aria-label="Institution type"><option value="">School & college</option><option value="school">School</option><option value="college">College</option></select>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Access"><option value="">Any access</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select>
      </div>
      <div className="card">
        <DataTable rows={rows} columns={cols} loading={adminsQ.loading} error={adminsQ.error} onRowClick={setView} empty={<Empty title="No administrators" text="Invite an administrator for each school or college." action={<button className="btn btn-primary" onClick={() => setInvite(true)}><UserPlus size={16} /> Invite administrator</button>} />} />
      </div>

      {invite && <InviteAdminModal onClose={() => setInvite(false)} />}
      {view && <UserModal user={view} onClose={() => setView(null)} />}
      {reassign && (
        <Modal title="Change institution assignment" onClose={() => setReassign(null)} footer={<><button className="btn btn-secondary" onClick={() => setReassign(null)}>Cancel</button><button className="btn btn-primary" disabled={!target || target === reassign.institution_id || !!a.busy} aria-busy={a.busy === 're:' + reassign.id || undefined} onClick={doReassign}>{a.busy === 're:' + reassign.id ? 'Reassigning…' : 'Reassign'}</button></>}>
          <div className="stack">
            <div className="small">Move <b>{reassign.name || reassign.email}</b> to another institution. Their access in the Android app will switch to the new institution's data only.</div>
            <Field label="New institution">
              <select className="select" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="New institution"><option value="">Select institution</option>{institutions.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.institution_type})</option>)}</select>
            </Field>
          </div>
        </Modal>
      )}
      {link && (
        <Modal title="Reset link ready" onClose={() => setLink(null)} footer={<button className="btn btn-primary" onClick={() => setLink(null)}>Done</button>}>
          <div className="stack"><div className="small">Share this secure link with <b>{link.email}</b> to set a new password.</div><CopyField value={link.url} onCopied={() => toast('success', 'Link copied')} /></div>
        </Modal>
      )}
    </>
  );
}
