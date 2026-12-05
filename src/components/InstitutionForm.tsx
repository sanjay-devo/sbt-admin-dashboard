import { useState, type FormEvent } from 'react';
import { Upload, Trash2 } from 'lucide-react';
import { getStorageLazy } from '../lib/firebase';
import { api, friendlyError, type InstitutionInput } from '../lib/api';
import type { InstitutionDoc } from '../lib/types';
import { useToast } from '../context/ToastContext';
import { Alert, CopyField, Field, Logo, Modal } from './ui';

const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+]?[0-9\s-]{10,15}$/;

type Errors = Partial<Record<string, string>>;

export function validateInstitution(v: InstitutionInput): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 3) e.name = 'Enter the institution name (min 3 characters).';
  if (!['school', 'college'].includes(v.institution_type)) e.institution_type = 'Select a type.';
  if (!EMAIL_RE.test(v.email.trim())) e.email = 'Enter a valid email.';
  if (!PHONE_RE.test(v.phone.trim())) e.phone = 'Enter a valid 10–15 digit phone number.';
  if (v.address.trim().length < 5) e.address = 'Enter the full address.';
  if (!v.city.trim()) e.city = 'Enter the city.';
  if (!v.state.trim()) e.state = 'Select the state.';
  if (!/^[1-9][0-9]{5}$/.test(v.pin_code.trim())) e.pin_code = 'Enter a valid 6-digit PIN code.';
  if (v.contact_person.trim().length < 2) e.contact_person = 'Enter the contact person.';
  return e;
}

function storageError(e: unknown): string {
  const code = (e as { code?: string })?.code || '';
  if (code === 'storage/unauthorized') return 'Logo upload was refused by Storage rules (Main Admin only, image under 2 MB). Remove the logo to save without one.';
  if (code === 'storage/retry-limit-exceeded' || code === 'storage/unknown') return 'Logo upload failed — Firebase Storage is not reachable (is the bucket set up?). Remove the logo to save without one.';
  if (code === 'storage/canceled') return 'Logo upload was cancelled.';
  return `Logo upload failed: ${friendlyError(e)} Remove the logo to save without one.`;
}

export default function InstitutionForm({ initial, prefill, onClose, onSaved }: { initial?: InstitutionDoc | null; prefill?: Partial<InstitutionInput>; onClose: () => void; onSaved?: (id: string) => void }) {
  const toast = useToast();
  const editing = !!initial;
  const [v, setV] = useState<InstitutionInput>({
    name: initial?.name || prefill?.name || '',
    institution_type: initial?.institution_type || prefill?.institution_type || 'school',
    email: initial?.email || '',
    phone: initial?.phone || '',
    address: initial?.address || '',
    city: initial?.city || prefill?.city || '',
    state: initial?.state || '',
    pin_code: initial?.pin_code || '',
    contact_person: initial?.contact_person || '',
    status: initial?.status || 'active',
    logo_url: initial?.logo_url || '',
  });
  const [withAdmin, setWithAdmin] = useState(!editing);
  const [admin, setAdmin] = useState({ name: '', email: '', phone: '' });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState(initial?.logo_url || '');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; link?: string } | null>(null);

  const set = (k: keyof InstitutionInput) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));

  const pickLogo = (f: File | null) => {
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp|svg\+xml)$/.test(f.type)) { setErrors((x) => ({ ...x, logo: 'Use PNG, JPG, WEBP or SVG.' })); return; }
    if (f.size > 2 * 1024 * 1024) { setErrors((x) => ({ ...x, logo: 'Logo must be under 2 MB.' })); return; }
    setErrors((x) => ({ ...x, logo: undefined }));
    setLogoFile(f);
    setLogoPreview(URL.createObjectURL(f));
  };
  const removeLogo = () => {
    setLogoFile(null);
    setLogoPreview('');
    setV((s) => ({ ...s, logo_url: '' }));
    setErrors((x) => ({ ...x, logo: undefined }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateInstitution(v);
    if (withAdmin && !editing) {
      if (admin.name.trim().length < 2) errs.admin_name = 'Enter the administrator name.';
      if (!EMAIL_RE.test(admin.email.trim())) errs.admin_email = 'Enter a valid administrator email.';
      if (admin.phone && !PHONE_RE.test(admin.phone.trim())) errs.admin_phone = 'Enter a valid phone number.';
    }
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) return;
    setBusy(true);
    setServerErr(null);
    try {
      // The logo is optional: Storage is only touched when a file was chosen.
      let logo_url = (v.logo_url || '').trim();
      if (logoFile) {
        try {
          const ext = logoFile.name.split('.').pop()?.toLowerCase() || 'png';
          const [storage, { ref: sref, uploadBytes, getDownloadURL }] = await Promise.all([getStorageLazy(), import('firebase/storage')]);
          const r = sref(storage, `institution_logos/${crypto.randomUUID()}.${ext}`);
          await uploadBytes(r, logoFile, { contentType: logoFile.type });
          logo_url = await getDownloadURL(r);
        } catch (upErr) {
          setErrors((x) => ({ ...x, logo: 'Upload failed' }));
          setServerErr(storageError(upErr));
          return;
        }
      }
      const trimmed = {
        ...v, name: v.name.trim(), email: v.email.trim().toLowerCase(), phone: v.phone.trim(), address: v.address.trim(), city: v.city.trim(),
        pin_code: v.pin_code.trim(), contact_person: v.contact_person.trim(),
      };
      // Create: omit logo_url entirely when there is none. Edit: send '' so a removed logo is cleared.
      const { logo_url: _ignored, ...base } = trimmed;
      void _ignored;
      const payload: InstitutionInput = logo_url ? { ...base, logo_url } : editing ? { ...base, logo_url: '' } : base;
      if (editing) {
        const { status: _s, ...fields } = payload; // status changes go through Activate/Deactivate/Suspend
        void _s;
        await api.updateInstitution({ institution_id: initial!.id, fields });
        toast('success', 'Institution updated');
        onSaved?.(initial!.id);
        onClose();
      } else {
        const res = await api.createInstitution({ institution: payload, admin: withAdmin ? { name: admin.name.trim(), email: admin.email.trim().toLowerCase(), phone: admin.phone.trim() } : null });
        toast('success', `Institution created · ${res.institution_id}`);
        if (res.admin_error) toast('warning', `Administrator not created: ${res.admin_error}`);
        onSaved?.(res.institution_id);
        if (res.invite_link) setResult({ id: res.institution_id, link: res.invite_link });
        else onClose();
      }
    } catch (err) {
      setServerErr(err instanceof Error ? err.message : friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <Modal title="Institution created" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
        <div className="stack">
          <Alert kind="success">Institution <b className="mono">{result.id}</b> was created and its administrator account is ready.</Alert>
          <div className="small">Share this secure password-setup link with the administrator. They set their own password and then sign in on the SBT Android app. The link expires per Firebase policy; you can generate a new one from School Administrators.</div>
          <CopyField value={result.link!} onCopied={() => toast('success', 'Link copied')} />
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      size="lg"
      title={editing ? `Edit ${initial!.name}` : 'Add institution'}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Create institution'}</button>
        </>
      }
    >
      <form onSubmit={submit} className="stack" noValidate>
        {serverErr && <Alert kind="danger">{serverErr}</Alert>}
        <div className="row" style={{ gap: 14 }}>
          <Logo lg name={v.name} src={logoPreview} />
          <div className="stack" style={{ gap: 4 }}>
            <label className="btn btn-secondary btn-sm" style={{ width: 'fit-content' }}>
              <Upload size={14} /> {logoPreview ? 'Change logo' : 'Upload logo (optional)'}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => { pickLogo(e.target.files?.[0] || null); e.target.value = ''; }} />
            </label>
            {logoPreview && <button type="button" className="btn btn-ghost btn-sm" style={{ width: 'fit-content' }} onClick={removeLogo}><Trash2 size={14} /> Remove logo</button>}
            <span className="caption" style={errors.logo ? { color: 'var(--danger)' } : undefined}>{errors.logo || 'Optional · PNG, JPG, WEBP or SVG · max 2 MB. Initials are shown when there is no logo.'}</span>
          </div>
        </div>
        <div className="form-grid">
          <Field label="Institution name *" error={errors.name} full><input className={`input ${errors.name ? 'invalid' : ''}`} value={v.name} onChange={set('name')} /></Field>
          <Field label="Institution type *" error={errors.institution_type}>
            <select className="select" value={v.institution_type} onChange={set('institution_type')} aria-label="Institution type"><option value="school">School</option><option value="college">College</option></select>
          </Field>
          {editing
            ? <Field label="Status" hint="Use Activate / Deactivate / Suspend on the institution to change status."><input className="input" value={v.status.charAt(0).toUpperCase() + v.status.slice(1)} readOnly aria-label="Status" /></Field>
            : <Field label="Status *">
                <select className="select" value={v.status} onChange={set('status')} aria-label="Status"><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select>
              </Field>}
          <Field label="Email *" error={errors.email}><input className={`input ${errors.email ? 'invalid' : ''}`} type="email" value={v.email} onChange={set('email')} /></Field>
          <Field label="Contact number *" error={errors.phone}><input className={`input ${errors.phone ? 'invalid' : ''}`} type="tel" value={v.phone} onChange={set('phone')} placeholder="+91 98765 43210" /></Field>
          <Field label="Contact person *" error={errors.contact_person} full><input className={`input ${errors.contact_person ? 'invalid' : ''}`} value={v.contact_person} onChange={set('contact_person')} /></Field>
          <Field label="Address *" error={errors.address} full><input className={`input ${errors.address ? 'invalid' : ''}`} value={v.address} onChange={set('address')} /></Field>
          <Field label="City *" error={errors.city}><input className={`input ${errors.city ? 'invalid' : ''}`} value={v.city} onChange={set('city')} /></Field>
          <Field label="State *" error={errors.state}>
            <select className={`select ${errors.state ? 'invalid' : ''}`} value={v.state} onChange={set('state')} aria-label="State"><option value="">Select state</option>{INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}</select>
          </Field>
          <Field label="PIN code *" error={errors.pin_code}><input className={`input ${errors.pin_code ? 'invalid' : ''}`} inputMode="numeric" maxLength={6} value={v.pin_code} onChange={set('pin_code')} /></Field>
          {editing && <Field label="Institution ID"><input className="input mono" value={initial!.institution_id || initial!.id} readOnly /></Field>}
        </div>
        {!editing && (
          <>
            <div className="divider" />
            <label className="checkbox"><input type="checkbox" checked={withAdmin} onChange={(e) => setWithAdmin(e.target.checked)} /> Create institution administrator account</label>
            {withAdmin && (
              <div className="form-grid">
                <Field label="Administrator name *" error={errors.admin_name}><input className="input" value={admin.name} onChange={(e) => setAdmin((a) => ({ ...a, name: e.target.value }))} /></Field>
                <Field label="Administrator email *" error={errors.admin_email} hint="A secure password-setup link will be generated."><input className="input" type="email" value={admin.email} onChange={(e) => setAdmin((a) => ({ ...a, email: e.target.value }))} /></Field>
                <Field label="Administrator phone" error={errors.admin_phone}><input className="input" type="tel" value={admin.phone} onChange={(e) => setAdmin((a) => ({ ...a, phone: e.target.value }))} /></Field>
              </div>
            )}
            <div className="caption">The Institution ID is generated automatically. All students, drivers, buses, routes and trips are isolated by <span className="mono">institution_id</span>.</div>
          </>
        )}
      </form>
    </Modal>
  );
}
