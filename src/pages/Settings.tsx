import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { doc, updateDoc } from 'firebase/firestore';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword, updateProfile } from 'firebase/auth';
import { LogOut } from 'lucide-react';
import { auth, db, firebaseConfig } from '../lib/firebase';
import { api } from '../lib/api';
import { usePlatformSettings, type PlatformSettings } from '../lib/settings';
import { useAuth, authErrorMessage } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useConfirm } from '../context/ConfirmContext';
import { fmtDateTime } from '../lib/format';
import { Alert, Field, Loading, PageHead, Tabs } from '../components/ui';

type Tab = 'platform' | 'profile' | 'password' | 'notifications' | 'map' | 'appearance';

export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const [tab, setTabState] = useState<Tab>((params.get('tab') as Tab) || 'platform');
  const setTab = (t: Tab) => { setTabState(t); setParams({ tab: t }, { replace: true }); };
  const { settings, loading } = usePlatformSettings();
  const { user, profile, logout } = useAuth();
  const confirm = useConfirm();
  const nav = useNavigate();

  return (
    <>
      <PageHead title="Settings" sub="Platform configuration and your admin account"
        actions={<button className="btn btn-secondary" onClick={async () => { if (await confirm({ title: 'Log out?', message: 'You will be signed out of the admin dashboard.', confirmText: 'Log out' })) { await logout(); nav('/login', { replace: true }); } }}><LogOut size={16} /> Logout</button>} />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { id: 'platform', label: 'Platform' }, { id: 'profile', label: 'Admin profile' }, { id: 'password', label: 'Change password' },
        { id: 'notifications', label: 'Notification preferences' }, { id: 'map', label: 'Map' }, { id: 'appearance', label: 'Appearance' },
      ]} />
      <div style={{ maxWidth: 720 }}>
        {loading ? <Loading /> : (
          <>
            {tab === 'platform' && <PlatformForm initial={settings.platform} />}
            {tab === 'profile' && <ProfileForm key={user?.uid} name={profile?.name || user?.displayName || ''} phone={profile?.phone || ''} email={user?.email || ''} lastLogin={profile?.last_login} uid={user?.uid || ''} />}
            {tab === 'password' && <PasswordForm />}
            {tab === 'notifications' && <NotifForm initial={settings.notifications} />}
            {tab === 'map' && <MapForm initial={settings.map} />}
            {tab === 'appearance' && <Appearance />}
          </>
        )}
      </div>
    </>
  );
}

function useSave(section: 'platform' | 'map' | 'notifications') {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const save = async (values: Record<string, unknown>) => {
    setBusy(true);
    try { await api.updatePlatformSettings({ section, values }); toast('success', 'Settings saved'); }
    catch (e) { toast('error', e instanceof Error ? e.message : 'Failed to save'); }
    finally { setBusy(false); }
  };
  return { busy, save };
}

function PlatformForm({ initial }: { initial: PlatformSettings['platform'] }) {
  const [v, setV] = useState(initial);
  const [err, setErr] = useState<Record<string, string>>({});
  const { busy, save } = useSave('platform');
  useEffect(() => setV(initial), [initial]);
  const submit = () => {
    const e: Record<string, string> = {};
    if (v.name.trim().length < 2) e.name = 'Enter the platform name.';
    if (v.support_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.support_email)) e.support_email = 'Enter a valid email.';
    if (v.support_phone && !/^[+]?[0-9\s-]{10,15}$/.test(v.support_phone)) e.support_phone = 'Enter a valid phone.';
    if (!(v.gps_stale_minutes >= 1 && v.gps_stale_minutes <= 60)) e.gps = 'Between 1 and 60 minutes.';
    setErr(e);
    if (!Object.keys(e).length) save({ ...v, name: v.name.trim() });
  };
  return (
    <div className="card card-pad stack">
      <div className="h3">Platform information</div>
      <Field label="Platform name" error={err.name}><input className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <div className="form-grid">
        <Field label="Support email" error={err.support_email} hint="Shown to institutions in the Android app."><input className="input" type="email" value={v.support_email} onChange={(e) => setV({ ...v, support_email: e.target.value })} /></Field>
        <Field label="Support phone" error={err.support_phone}><input className="input" value={v.support_phone} onChange={(e) => setV({ ...v, support_phone: e.target.value })} /></Field>
      </div>
      <div className="h3" style={{ marginTop: 8 }}>Platform-wide configuration</div>
      <Field label="GPS stale threshold (minutes)" error={err.gps} hint="A bus is shown as offline/stale when no GPS update arrives within this time.">
        <input className="input" type="number" min={1} max={60} value={v.gps_stale_minutes} onChange={(e) => setV({ ...v, gps_stale_minutes: Number(e.target.value) })} />
      </Field>
      <dl className="kv small"><dt>Firebase project</dt><dd className="mono">{firebaseConfig.projectId}</dd><dt>Realtime Database</dt><dd className="mono">{firebaseConfig.databaseURL}</dd></dl>
      <div><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Save'}</button></div>
    </div>
  );
}

function ProfileForm({ name: n0, phone: p0, email, lastLogin, uid }: { name: string; phone: string; email: string; lastLogin: unknown; uid: string }) {
  const toast = useToast();
  const [name, setName] = useState(n0);
  const [phone, setPhone] = useState(p0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    if (name.trim().length < 2) { setErr('Enter your name.'); return; }
    if (phone && !/^[+]?[0-9\s-]{10,15}$/.test(phone)) { setErr('Enter a valid phone number.'); return; }
    setErr(null); setBusy(true);
    try {
      // Own profile fields only — rules block self-edits of role/status/institution.
      await updateDoc(doc(db, 'users', uid), { name: name.trim(), phone: phone.trim() });
      if (auth.currentUser) await updateProfile(auth.currentUser, { displayName: name.trim() });
      toast('success', 'Profile updated');
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to update'); }
    finally { setBusy(false); }
  };
  return (
    <div className="card card-pad stack">
      <div className="h3">Admin profile</div>
      {err && <Alert kind="danger">{err}</Alert>}
      <div className="form-grid">
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Phone"><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label="Email" hint="Login email can't be changed here."><input className="input" value={email} readOnly /></Field>
        <Field label="Role"><input className="input" value="admin (Main Admin)" readOnly /></Field>
      </div>
      <div className="caption">Last login: {fmtDateTime(lastLogin as never)}</div>
      <div><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Save profile'}</button></div>
    </div>
  );
}

function PasswordForm() {
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [conf, setConf] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    if (!cur) return setErr('Enter your current password.');
    if (next.length < 8 || !/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) return setErr('New password must be at least 8 characters with letters and numbers.');
    if (next !== conf) return setErr('Passwords do not match.');
    if (next === cur) return setErr('New password must be different.');
    const u = auth.currentUser;
    if (!u?.email) return setErr('Not signed in.');
    setErr(null); setBusy(true);
    try {
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, cur));
      await updatePassword(u, next);
      setCur(''); setNext(''); setConf('');
      toast('success', 'Password changed');
    } catch (e) { setErr(authErrorMessage(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="card card-pad stack">
      <div className="h3">Change password</div>
      {err && <Alert kind="danger">{err}</Alert>}
      <Field label="Current password"><input className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
      <Field label="New password" hint="At least 8 characters, with letters and numbers."><input className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
      <Field label="Confirm new password"><input className="input" type="password" autoComplete="new-password" value={conf} onChange={(e) => setConf(e.target.value)} /></Field>
      <div><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Updating…' : 'Update password'}</button></div>
    </div>
  );
}

function NotifForm({ initial }: { initial: PlatformSettings['notifications'] }) {
  const [v, setV] = useState(initial);
  const { busy, save } = useSave('notifications');
  const [sound, setSound] = useState(() => localStorage.getItem('sbt-sos-sound') !== 'off');
  useEffect(() => setV(initial), [initial]);
  return (
    <div className="card card-pad stack">
      <div className="h3">Notification preferences</div>
      <label className="checkbox"><input type="checkbox" checked={v.notify_on_sos} onChange={(e) => setV({ ...v, notify_on_sos: e.target.checked })} /> Push SOS alerts to Main Admin devices and the institution's administrators</label>
      <label className="checkbox"><input type="checkbox" checked={v.notify_on_user_registration} onChange={(e) => setV({ ...v, notify_on_user_registration: e.target.checked })} /> Push new registrations awaiting approval to Main Admin devices</label>
      <div className="caption">Push is delivered by Cloud Functions to devices with a registered FCM token.</div>
      <div><button className="btn btn-primary" disabled={busy} onClick={() => save(v)}>{busy ? 'Saving…' : 'Save'}</button></div>
      <div className="divider" />
      <div className="h3">This browser</div>
      <label className="checkbox"><input type="checkbox" checked={sound} onChange={(e) => { setSound(e.target.checked); localStorage.setItem('sbt-sos-sound', e.target.checked ? 'on' : 'off'); }} /> Play a sound and show a toast when a new SOS alert arrives while the dashboard is open</label>
    </div>
  );
}

function MapForm({ initial }: { initial: PlatformSettings['map'] }) {
  const [v, setV] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const { busy, save } = useSave('map');
  useEffect(() => setV(initial), [initial]);
  const submit = () => {
    if (!(v.default_lat >= -90 && v.default_lat <= 90) || !(v.default_lng >= -180 && v.default_lng <= 180)) return setErr('Enter a valid latitude (-90..90) and longitude (-180..180).');
    if (!(v.default_zoom >= 3 && v.default_zoom <= 20)) return setErr('Zoom must be between 3 and 20.');
    setErr(null); save(v);
  };
  return (
    <div className="card card-pad stack">
      <div className="h3">Default map settings</div>
      {err && <Alert kind="danger">{err}</Alert>}
      <div className="form-grid">
        <Field label="Default latitude"><input className="input" type="number" step="0.0001" value={v.default_lat} onChange={(e) => setV({ ...v, default_lat: Number(e.target.value) })} /></Field>
        <Field label="Default longitude"><input className="input" type="number" step="0.0001" value={v.default_lng} onChange={(e) => setV({ ...v, default_lng: Number(e.target.value) })} /></Field>
        <Field label="Default zoom"><input className="input" type="number" min={3} max={20} value={v.default_zoom} onChange={(e) => setV({ ...v, default_zoom: Number(e.target.value) })} /></Field>
      </div>
      <div className="caption">Used as the initial view for live tracking when no buses are reporting.</div>
      <div><button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Save'}</button></div>
    </div>
  );
}

function Appearance() {
  const { theme, setTheme } = useTheme();
  return (
    <div className="card card-pad stack">
      <div className="h3">Appearance</div>
      <div className="row">
        <button className={`btn ${theme === 'light' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTheme('light')}>Light</button>
        <button className={`btn ${theme === 'dark' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTheme('dark')}>Dark</button>
      </div>
      <div className="caption">Saved on this browser.</div>
    </div>
  );
}
