import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Bus, Eye, EyeOff, UserPlus, CheckCircle2 } from 'lucide-react';
import { createUserWithEmailAndPassword, deleteUser, signOut, updateProfile } from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, configMissing } from '../lib/firebase';
import { Alert, Field } from '../components/ui';

const EMAIL_RE = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;

function registrationError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  switch (code) {
    case 'auth/email-already-in-use': return 'An account already exists with this email address.';
    case 'auth/invalid-email': return 'Enter a valid email address.';
    case 'auth/weak-password': return 'Choose a stronger password (at least 8 characters).';
    case 'auth/network-request-failed': return 'Network error. Check your connection and try again.';
    default: return error instanceof Error ? error.message.replace(/^Firebase: /, '') : 'Could not create your account.';
  }
}

export default function Register() {
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (auth.currentUser) return <Navigate to="/login" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (name.trim().length < 2) { setError('Enter your full name.'); return; }
    if (!EMAIL_RE.test(email.trim())) { setError('Enter a valid email address.'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }

    setBusy(true);
    let created: Awaited<ReturnType<typeof createUserWithEmailAndPassword>> | null = null;
    try {
      created = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(created.user, { displayName: name.trim() });
      await setDoc(doc(db, 'users', created.user.uid), {
        uid: created.user.uid,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role: 'user',
        status: 'active',
        approval_status: 'pending',
        is_institution_admin: false,
        institution_id: null,
        institution_type: null,
        created_at: serverTimestamp(),
      });
      await signOut(auth);
      setDone(true);
    } catch (e) {
      if (created?.user) {
        await deleteUser(created.user).catch(() => undefined);
        await signOut(auth).catch(() => undefined);
      }
      setError(registrationError(e));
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
            <h1 className="h1">Create account</h1>
            <div className="caption" style={{ fontSize: 14, marginTop: 6 }}>Register for the School Bus Tracker platform</div>
          </div>
        </div>
        <form className="card card-pad stack" onSubmit={submit} noValidate>
          {configMissing && <Alert kind="danger">Firebase configuration is missing. Registration is unavailable until it is configured.</Alert>}
          {done ? (
            <>
              <Alert kind="success" icon={<CheckCircle2 size={18} />}>
                Account created successfully. Your account has the default <b>user</b> role and is awaiting approval. Main Admin access must be granted separately.
              </Alert>
              <button type="button" className="btn btn-primary btn-block" onClick={() => nav('/login', { replace: true })}>Go to sign in</button>
            </>
          ) : (
            <>
              {error && <Alert kind="danger">{error}</Alert>}
              <Field label="Full name">
                <input className="input" type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your full name" maxLength={100} required />
              </Field>
              <Field label="Email address">
                <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
              </Field>
              <Field label="Password">
                <div style={{ position: 'relative' }}>
                  <input className="input" type={show ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ paddingRight: 44 }} minLength={8} required />
                  <button type="button" className="btn btn-ghost btn-icon" style={{ position: 'absolute', right: 2, top: 2, width: 36, height: 36 }} onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
              <Field label="Confirm password">
                <input className="input" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} minLength={8} required />
              </Field>
              <div className="caption">New accounts are created as standard users. Admin privileges are never assigned during public registration.</div>
              <button className="btn btn-primary btn-block" disabled={busy || configMissing}>
                {busy ? <><span className="spinner" style={{ width: 16, height: 16, borderTopColor: 'var(--on-primary)' }} /> Creating account…</> : <><UserPlus size={16} /> Create account</>}
              </button>
            </>
          )}
        </form>
        <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
          <span className="caption">Already registered?</span>
          <Link to="/login" className="btn btn-ghost btn-sm">Sign in</Link>
        </div>
      </div>
    </div>
  );
}
