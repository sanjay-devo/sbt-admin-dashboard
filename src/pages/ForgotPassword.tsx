import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Bus, CheckCircle2 } from 'lucide-react';
import { authErrorMessage, useAuth } from '../context/AuthContext';
import { Alert, Field } from '../components/ui';

export default function ForgotPassword() {
  const { resetPassword } = useAuth();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setErr('Enter a valid email address.'); return; }
    setBusy(true); setErr(null);
    try {
      await resetPassword(email);
      setDone(true);
    } catch (e2) {
      const code = (e2 as { code?: string }).code;
      // Don't reveal whether an account exists.
      if (code === 'auth/user-not-found') setDone(true); else setErr(authErrorMessage(e2));
    } finally { setBusy(false); }
  };

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark" style={{ width: 44, height: 44, borderRadius: 12 }}><Bus size={22} /></span>
          <div><h1 className="h1">Reset password</h1><div className="caption" style={{ fontSize: 14, marginTop: 6 }}>We'll email you a secure reset link</div></div>
        </div>
        <form className="card card-pad stack" onSubmit={submit} noValidate>
          {done ? (
            <Alert kind="success" icon={<CheckCircle2 size={18} />}>If an account exists for <b>{email}</b>, a password reset link has been sent. Check your inbox and spam folder.</Alert>
          ) : (
            <>
              {err && <Alert kind="danger">{err}</Alert>}
              <Field label="Email"><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus autoComplete="username" /></Field>
              <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
            </>
          )}
        </form>
        <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
          <Link to="/login" className="btn btn-ghost btn-sm"><ArrowLeft size={14} /> Back to sign in</Link>
        </div>
      </div>
    </div>
  );
}
