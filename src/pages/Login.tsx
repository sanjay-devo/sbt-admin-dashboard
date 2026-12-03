import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Bus, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { authErrorMessage, useAuth } from '../context/AuthContext';
import { configMissing } from '../lib/firebase';
import { Alert, Field } from '../components/ui';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login() {
  const { status, login, deniedReason } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  if (status === 'admin') return <Navigate to={(loc.state as { from?: string })?.from || '/'} replace />;

  const emailErr = touched && !EMAIL_RE.test(email.trim()) ? 'Enter a valid email address.' : null;
  const passErr = touched && password.length < 6 ? 'Password must be at least 6 characters.' : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!EMAIL_RE.test(email.trim()) || password.length < 6) return;
    setBusy(true);
    setErr(null);
    try {
      await login(email, password);
      nav((loc.state as { from?: string })?.from || '/', { replace: true });
    } catch (e2) {
      setErr(authErrorMessage(e2));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark" style={{ width: 44, height: 44, borderRadius: 12 }}><Bus size={22} /></span>
          <div>
            <h1 className="h1">SBT Main Admin</h1>
            <div className="caption" style={{ fontSize: 14, marginTop: 6 }}>Sign in to manage the School Bus Tracker platform</div>
          </div>
        </div>
        <form className="card card-pad stack" onSubmit={submit} noValidate>
          {configMissing && <Alert kind="danger">Firebase config missing. Copy <code>.env.example</code> to <code>.env</code> and rebuild.</Alert>}
          {(err || (status === 'denied' && deniedReason)) && <Alert kind="danger">{err || deniedReason}</Alert>}
          <Field label="Email" error={emailErr}>
            <input className={`input ${emailErr ? 'invalid' : ''}`} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@example.com" autoFocus />
          </Field>
          <Field label="Password" error={passErr}>
            <div style={{ position: 'relative' }}>
              <input className={`input ${passErr ? 'invalid' : ''}`} type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ paddingRight: 44 }} />
              <button type="button" className="btn btn-ghost btn-icon" style={{ position: 'absolute', right: 2, top: 2, width: 36, height: 36 }} onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </Field>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Link to="/forgot-password" className="small" style={{ color: 'var(--text-2)' }}>Forgot password?</Link>
          </div>
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? <><span className="spinner" style={{ width: 16, height: 16, borderTopColor: 'var(--on-primary)' }} /> Signing in…</> : 'Sign in'}</button>
        </form>
        <div className="row caption" style={{ justifyContent: 'center', marginTop: 16 }}>
          <ShieldCheck size={14} /> Main Admin access is granted separately. <Link to="/register" className="small" style={{ color: "var(--text)" }}>Create account</Link>
        </div>
      </div>
    </div>
  );
}
