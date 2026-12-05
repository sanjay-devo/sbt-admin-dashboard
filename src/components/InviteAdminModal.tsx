import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { Alert, CopyField, Field, Modal } from './ui';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Creates (or re-links) a "school"-role administrator for an institution and returns a secure password-setup link. */
export default function InviteAdminModal({ institutionId, onClose }: { institutionId?: string; onClose: () => void }) {
  const { institutions } = useData();
  const toast = useToast();
  const [inst, setInst] = useState(institutionId || '');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; existing: boolean } | null>(null);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const er: Record<string, string> = {};
    if (!inst) er.inst = 'Select an institution.';
    if (name.trim().length < 2) er.name = 'Enter the administrator name.';
    if (!EMAIL_RE.test(email.trim())) er.email = 'Enter a valid email.';
    if (phone && !/^[+]?[0-9\s-]{10,15}$/.test(phone.trim())) er.phone = 'Enter a valid phone number.';
    setErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true); setErr(null);
    try {
      const r = await api.inviteInstitutionAdmin({ institution_id: inst, admin: { name: name.trim(), email: email.trim().toLowerCase(), phone: phone.trim() } });
      setLink({ url: r.invite_link, existing: r.existing });
      toast('success', 'Administrator invitation created');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to create invitation');
    } finally { setBusy(false); }
  };

  if (link) {
    return (
      <Modal title="Invitation ready" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
        <div className="stack">
          <Alert kind="success">{link.existing ? 'An existing account with this email was assigned as administrator.' : 'A new administrator account was created.'}</Alert>
          <div className="small">Send this secure password-setup link to <b>{email}</b>. After setting a password they sign in to the SBT Android app, limited to their assigned institution.</div>
          <CopyField value={link.url} onCopied={() => toast('success', 'Link copied')} />
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title="Invite institution administrator"
      onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="btn btn-primary" onClick={() => submit()} disabled={busy}>{busy ? 'Creating…' : 'Create invitation'}</button></>}
    >
      <form className="stack" onSubmit={submit} noValidate>
        {err && <Alert kind="danger">{err}</Alert>}
        <Field label="Institution *" error={errors.inst}>
          <select className="select" value={inst} onChange={(e) => setInst(e.target.value)} disabled={!!institutionId} aria-label="Institution">
            <option value="">Select institution</option>
            {institutions.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.institution_type})</option>)}
          </select>
        </Field>
        <Field label="Full name *" error={errors.name}><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Email *" error={errors.email}><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Phone" error={errors.phone}><input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <div className="caption">The account gets the <span className="mono">school</span> role with this institution's <span className="mono">institution_id</span> and <span className="mono">institution_type</span>. No password is set by you — the administrator sets it via the secure link.</div>
      </form>
    </Modal>
  );
}
