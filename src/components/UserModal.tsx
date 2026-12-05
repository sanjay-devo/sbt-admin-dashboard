import { useState } from 'react';
import { CheckCircle2, XCircle, Ban, Power, KeyRound, Plus } from 'lucide-react';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useAdminActions } from '../lib/useActions';
import { useDocument } from '../lib/hooks';
import { api } from '../lib/api';
import { cap, fmtDateTime } from '../lib/format';
import { ROLES, type Role, type UserDoc } from '../lib/types';
import { Avatar, CopyField, Modal, StatusBadge } from './ui';
import InstitutionForm from './InstitutionForm';

export default function UserModal({ user, onClose }: { user: UserDoc; onClose: () => void }) {
  const { instMap, institutions } = useData();
  const { user: me } = useAuth();
  const toast = useToast();
  const a = useAdminActions();
  // Live listener on just this user's document keeps the modal in sync after actions (was: a 5,000-user listener).
  const doc = useDocument<UserDoc>(`users/${user.id}`);
  const live = doc.data || user;
  const isSelf = me?.uid === live.id;
  const [role, setRole] = useState<Role | ''>(live.role || '');
  const [inst, setInst] = useState(live.institution_id || '');
  // New Android registrations (role `user`) are approved *as* a role in an institution (defaults to the one requested).
  const [asRole, setAsRole] = useState<Role | ''>('');
  const [asInst, setAsInst] = useState(live.institution_id || live.requested_institution_id || '');
  const [createInst, setCreateInst] = useState(false);
  const requestedName = live.requested_institution_id ? (instMap.get(live.requested_institution_id)?.name || live.requested_institution_id) : live.requested_institution_name || '';
  // Requested by name only (typed at registration, not picked from the list) or the requested id no longer exists.
  const requestedMissing = !!requestedName && !(live.requested_institution_id && instMap.get(live.requested_institution_id));
  const asInstValid = !!asInst && instMap.has(asInst);
  const approveBlocker = !asRole ? 'Choose a role to approve as.' : !asInstValid ? (asInst && institutions.length ? 'The selected institution no longer exists — choose another.' : 'Choose an institution.') : null;
  const [link, setLink] = useState<string | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);

  const genLink = async () => {
    setLinkBusy(true);
    try { const r = await api.generatePasswordResetLink({ uid: live.id }); setLink(r.link); toast('success', 'Secure reset link generated'); }
    catch (e) { toast('error', e instanceof Error ? e.message : 'Failed'); }
    finally { setLinkBusy(false); }
  };

  const status = live.status || 'active';
  return (
    <Modal size="lg" title="User profile" onClose={onClose}>
      <div className="stack" style={{ gap: 20 }}>
        <div className="row" style={{ gap: 14 }}>
          <span style={{ transform: 'scale(1.6)', margin: '0 10px' }}><Avatar name={live.name} src={live.photo_url} /></span>
          <div style={{ minWidth: 0 }}>
            <div className="h2 truncate">{live.name || '—'}</div>
            <div className="small muted truncate">{live.email || '—'} · {live.phone || 'no phone'}</div>
            <div className="row" style={{ marginTop: 6, flexWrap: 'wrap' }}>
              <span className="badge plain">{cap(live.role)}</span>
              <StatusBadge value={status} />
              {live.approval_status && <StatusBadge value={live.approval_status} label={`Approval: ${cap(live.approval_status)}`} />}
            </div>
          </div>
        </div>

        <dl className="kv">
          <dt>User ID</dt><dd className="mono">{live.id}</dd>
          <dt>Institution</dt><dd>{instMap.get(live.institution_id || '')?.name || live.institution_id || '—'}</dd>
          <dt>Institution type</dt><dd>{cap(live.institution_type || '') }</dd>
          {(live.role === 'user' || live.approval_status === 'pending') && <><dt>Requested institution</dt><dd>{requestedName || '—'}{!live.requested_institution_id && live.requested_institution_name ? ' (not in list)' : ''}</dd></>}
          {(live.role === 'driver' || live.role === 'student') && <><dt>Assigned bus / route</dt><dd>{live.assigned_bus_id || '—'} / {live.assigned_route_id || '—'}</dd></>}
          {live.role === 'student' && (live.pickup_stop || live.drop_stop) && <><dt>Pickup → drop</dt><dd>{live.pickup_stop || '—'} → {live.drop_stop || '—'}</dd></>}
          <dt>Registered</dt><dd>{fmtDateTime(live.created_at)}</dd>
          <dt>Last login</dt><dd>{fmtDateTime(live.last_login)}</dd>
        </dl>

        {isSelf && <div className="alert info small">You can't change your own role, status or institution.</div>}

        {!isSelf && (
          <>
            {live.approval_status === 'pending' && live.role === 'user' && (
              <div className="card card-pad stack" style={{ gap: 10 }}>
                <span className="small">New registration from the Android app. Choose the role and institution to approve this person as.</span>
                <div className="form-grid">
                  <div className="field">
                    <label>Approve as *</label>
                    <select className="select" value={asRole} onChange={(e) => setAsRole(e.target.value as Role)} aria-label="Approve as role">
                      <option value="" disabled>Select role</option>
                      <option value="student">Student</option>
                      <option value="driver">Driver</option>
                      <option value="school">Department (school / college admin)</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Institution *</label>
                    <select className="select" value={asInstValid ? asInst : ''} onChange={(e) => setAsInst(e.target.value)} aria-label="Institution">
                      <option value="" disabled>{institutions.length ? 'Select institution' : 'No institutions yet'}</option>
                      {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}{i.id === live.requested_institution_id ? ' (requested)' : ''}{i.status !== 'active' ? ` · ${i.status}` : ''}</option>)}
                    </select>
                  </div>
                </div>
                {requestedMissing && (
                  <div className="alert warning small" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                    <span style={{ flex: 1, minWidth: 180 }}>Requested <b>{requestedName}</b>, which is not in the institution list.</span>
                    <button type="button" className="btn btn-soft btn-sm" onClick={() => setCreateInst(true)}><Plus size={14} /> Create “{requestedName}”</button>
                  </div>
                )}
                {approveBlocker && <span className="hint">{approveBlocker}</span>}
                <div className="row row-wrap" style={{ justifyContent: 'flex-end' }}>
                  <button className="btn btn-danger btn-sm" disabled={!!a.busy} onClick={() => a.setApproval(live, 'rejected')}><XCircle size={14} /> Reject</button>
                  <button className="btn btn-primary btn-sm" aria-busy={a.busy === 'appr:' + live.id || undefined} disabled={!!a.busy || !!approveBlocker} onClick={() => asRole && a.setApproval(live, 'approved', { role: asRole, institution_id: asInst })}><CheckCircle2 size={14} /> {a.busy === 'appr:' + live.id ? 'Approving…' : 'Approve'}</button>
                </div>
              </div>
            )}
            {live.approval_status === 'pending' && live.role !== 'user' && (
              <div className="card card-pad row row-wrap" style={{ justifyContent: 'space-between' }}>
                <span className="small">This registration is awaiting approval.</span>
                <div className="row">
                  <button className="btn btn-danger btn-sm" disabled={!!a.busy} onClick={() => a.setApproval(live, 'rejected')}><XCircle size={14} /> Reject</button>
                  <button className="btn btn-primary btn-sm" disabled={!!a.busy} aria-busy={a.busy === 'appr:' + live.id || undefined} onClick={() => a.setApproval(live, 'approved')}><CheckCircle2 size={14} /> {a.busy === 'appr:' + live.id ? 'Approving…' : 'Approve'}</button>
                </div>
              </div>
            )}

            <div className="grid grid-2">
              <div className="field">
                <label>Role</label>
                <div className="row">
                  <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Role">
                    <option value="" disabled>Select role</option>
                    {ROLES.map((r) => <option key={r} value={r}>{r === 'user' ? 'Unassigned (new)' : r === 'school' ? 'School / college admin' : cap(r)}</option>)}
                  </select>
                  <button className="btn btn-soft btn-sm" disabled={!role || role === live.role || !!a.busy} aria-busy={a.busy === 'role:' + live.id || undefined} onClick={() => role && a.setRole(live, role)}>{a.busy === 'role:' + live.id ? 'Saving…' : 'Save'}</button>
                </div>
                <span className="hint">School and college admins share the <span className="mono">school</span> role.</span>
              </div>
              <div className="field">
                <label>Institution</label>
                <div className="row">
                  <select className="select" value={inst} onChange={(e) => setInst(e.target.value)} aria-label="Institution">
                    <option value="">No institution</option>
                    {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                  <button className="btn btn-soft btn-sm" disabled={inst === (live.institution_id || '') || !!a.busy} aria-busy={a.busy === 'inst-assign:' + live.id || undefined} onClick={() => a.setInstitution(live, inst || null, instMap.get(inst)?.name)}>{a.busy === 'inst-assign:' + live.id ? 'Saving…' : 'Save'}</button>
                </div>
              </div>
            </div>

            <div className="row row-wrap">
              {status !== 'active' && <button className="btn btn-primary btn-sm" disabled={!!a.busy} aria-busy={a.busy === 'user:' + live.id || undefined} onClick={() => a.setUserStatus(live, 'active')}><CheckCircle2 size={14} /> Activate</button>}
              {status === 'active' && <button className="btn btn-secondary btn-sm" disabled={!!a.busy} aria-busy={a.busy === 'user:' + live.id || undefined} onClick={() => a.setUserStatus(live, 'inactive')}><Power size={14} /> Deactivate</button>}
              {status !== 'suspended' && <button className="btn btn-danger btn-sm" disabled={!!a.busy} aria-busy={a.busy === 'user:' + live.id || undefined} onClick={() => a.setUserStatus(live, 'suspended')}><Ban size={14} /> Suspend</button>}
              <button className="btn btn-secondary btn-sm" disabled={linkBusy || !live.email} onClick={genLink}><KeyRound size={14} /> {linkBusy ? 'Generating…' : 'Password reset link'}</button>
            </div>
            {link && <CopyField value={link} onCopied={() => toast('success', 'Link copied')} />}
          </>
        )}
      </div>
      {createInst && <InstitutionForm prefill={{ name: requestedName }} onClose={() => setCreateInst(false)} onSaved={(id) => setAsInst(id)} />}
    </Modal>
  );
}
