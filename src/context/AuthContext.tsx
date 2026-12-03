import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { onIdTokenChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { api } from '../lib/api';
import type { UserDoc } from '../lib/types';

type Status = 'loading' | 'signed-out' | 'denied' | 'admin';
interface AuthState {
  status: Status;
  user: User | null;
  profile: UserDoc | null;
  deniedReason: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
}
const Ctx = createContext<AuthState>(null as unknown as AuthState);

/**
 * Admin verification never trusts client state:
 *  1. The ID token's custom claim `role` (set only by Cloud Functions / Admin SDK), or
 *  2. The server-stored /users/{uid}.role (users cannot write their own role — see firestore.rules).
 * Firestore/RTDB rules and Cloud Functions re-check on every operation regardless of the UI.
 */
async function verifyAdmin(user: User): Promise<{ ok: boolean; profile: UserDoc | null; reason?: string }> {
  const token = await user.getIdTokenResult();
  const claimRole = token.claims.role as string | undefined;
  let profile: UserDoc | null = null;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) profile = { id: snap.id, ...(snap.data() as Omit<UserDoc, 'id'>) };
  } catch {
    // Rules deny reading other docs only; own doc should be readable. Fall back to claim.
  }
  const role = claimRole || profile?.role;
  if (role !== 'admin') return { ok: false, profile, reason: 'This account does not have Main Admin access.' };
  if (profile?.status === 'suspended' || profile?.status === 'inactive') return { ok: false, profile, reason: 'This admin account is disabled.' };
  if (claimRole !== 'admin') {
    // Admin recorded server-side but the token lacks the claim (needed by Realtime DB / Storage rules):
    // ask the backend to re-verify and set it, then refresh the token once.
    try { await api.recordLogin({}); await user.getIdToken(true); } catch { /* functions not deployed yet */ }
  }
  return { ok: true, profile };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserDoc | null>(null);
  const [deniedReason, setDeniedReason] = useState<string | null>(null);

  useEffect(() => {
    return onIdTokenChanged(auth, async (u) => {
      setUser(u);
      if (!u) { setProfile(null); setStatus('signed-out'); return; }
      try {
        const r = await verifyAdmin(u);
        setProfile(r.profile);
        if (r.ok) { setStatus('admin'); setDeniedReason(null); }
        else { setDeniedReason(r.reason || 'Access denied.'); setStatus('denied'); await signOut(auth); }
      } catch (e) {
        setDeniedReason(e instanceof Error ? e.message : 'Could not verify your account.');
        setStatus('denied');
        await signOut(auth);
      }
    });
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setDeniedReason(null);
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    const r = await verifyAdmin(cred.user);
    if (!r.ok) {
      await signOut(auth);
      throw new Error(r.reason || 'Access denied.');
    }
    // Server-side: re-verifies admin and stamps last_login.
    api.recordLogin({}).catch(() => undefined);
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
    try { sessionStorage.clear(); } catch { /* ignore */ }
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  return <Ctx.Provider value={{ status, user, profile, deniedReason, login, logout, resetPassword }}>{children}</Ctx.Provider>;
}
export const useAuth = () => useContext(Ctx);

export function authErrorMessage(e: unknown): string {
  const code = (e as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-email': return 'Enter a valid email address.';
    case 'auth/user-disabled': return 'This account has been disabled.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials': return 'Incorrect email or password.';
    case 'auth/too-many-requests': return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/network-request-failed': return 'Network error. Check your connection.';
    case 'auth/missing-email': return 'Enter your email address.';
    default: return e instanceof Error ? e.message.replace(/^Firebase: /, '') : 'Sign in failed.';
  }
}
