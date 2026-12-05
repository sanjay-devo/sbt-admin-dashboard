import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutGrid, Building2, Users, UserCog, MapPinned, Route as RouteIcon, Siren, Bell, BarChart3, Settings,
  LogOut, PanelLeftClose, PanelLeftOpen, Menu, Moon, Sun, Bus, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useOpenSos } from '../lib/live';
import { useConfirm } from '../context/ConfirmContext';
import { Avatar } from './ui';
import { useToast } from '../context/ToastContext';

function beep() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.25, 0.5].forEach((t) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.15, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
    });
  } catch { /* audio blocked */ }
}

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutGrid, end: true },
  { to: '/institutions', label: 'Institutions', icon: Building2 },
  { to: '/users', label: 'User Management', icon: Users },
  { to: '/school-admins', label: 'School Administrators', icon: UserCog },
  { to: '/live-tracking', label: 'Live Bus Tracking', icon: MapPinned },
  { to: '/trips', label: 'Trips', icon: RouteIcon },
  { to: '/sos', label: 'SOS Alerts', icon: Siren, badge: 'sos' as const },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/reports', label: 'Reports & Analytics', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export default function Layout() {
  const { profile, user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const { list: liveSos, loading: sosLoading } = useOpenSos();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const loc = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sbt-sidebar') === 'collapsed');
  const [open, setOpen] = useState(false);

  useEffect(() => { localStorage.setItem('sbt-sidebar', collapsed ? 'collapsed' : 'expanded'); }, [collapsed]);
  useEffect(() => { setOpen(false); }, [loc.pathname, loc.search]);
  // Mobile drawer: Escape closes it and the page behind does not scroll while it is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open]);

  // Never let an SOS arrive silently: toast + sound for each new active alert.
  const toast = useToast();
  const seenSos = useRef<Set<string> | null>(null);
  useEffect(() => {
    // Wait for the initial load so alerts that already existed are not announced as new on every login.
    if (sosLoading) return;
    const active = liveSos.filter((s) => s.status === 'active');
    if (seenSos.current === null) { seenSos.current = new Set(active.map((s) => s.id)); return; }
    const fresh = active.filter((s) => !seenSos.current!.has(s.id));
    fresh.forEach((s) => seenSos.current!.add(s.id));
    if (fresh.length) {
      toast('error', `New SOS alert${fresh.length > 1 ? `s (${fresh.length})` : ''} — open SOS Alerts`);
      if (localStorage.getItem('sbt-sos-sound') !== 'off') beep();
    }
  }, [liveSos, sosLoading, toast]);

  const doLogout = async () => {
    if (await confirm({ title: 'Log out?', message: 'You will need to sign in again to access the admin dashboard.', confirmText: 'Log out' })) {
      await logout();
      navigate('/login', { replace: true });
    }
  };
  const name = profile?.name || user?.displayName || 'Main Admin';

  return (
    <div className="shell">
      <aside className={`sidebar ${collapsed ? 'collapsed' : ''} ${open ? 'open' : ''}`} aria-label="Main navigation">
        <div className="sidebar-head">
          <NavLink to="/" className="brand">
            <span className="brand-mark"><Bus size={16} /></span>
            <span className="brand-text">SBT Admin</span>
          </NavLink>
          <button className="btn btn-ghost btn-icon collapse-btn" onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand' : 'Collapse'}>
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <button className="btn btn-ghost btn-icon drawer-close" onClick={() => setOpen(false)} aria-label="Close navigation"><X size={18} /></button>
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} title={collapsed ? n.label : undefined}>
              <n.icon size={18} strokeWidth={1.75} />
              <span className="nav-label">{n.label}</span>
              {n.badge === 'sos' && liveSos.filter((s) => s.status === 'active').length > 0 && (
                <span className="nav-badge">{liveSos.filter((s) => s.status === 'active').length}</span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button className="nav-item" onClick={toggle} title={collapsed ? 'Toggle theme' : undefined}>
            {theme === 'dark' ? <Sun size={18} strokeWidth={1.75} /> : <Moon size={18} strokeWidth={1.75} />}
            <span className="nav-label">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
          </button>
          <NavLink to="/settings?tab=profile" className="profile" title={collapsed ? name : undefined}>
            <Avatar name={name} src={profile?.photo_url} />
            <div className="profile-meta">
              <div className="small truncate">{name}</div>
              <div className="caption truncate">{user?.email}</div>
            </div>
          </NavLink>
          <button className="nav-item" onClick={doLogout} title={collapsed ? 'Logout' : undefined}>
            <LogOut size={18} strokeWidth={1.75} />
            <span className="nav-label">Logout</span>
          </button>
        </div>
      </aside>
      <div className={`backdrop ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
      <div className="main">
        <header className="topbar">
          <button className="btn btn-ghost btn-icon" onClick={() => setOpen(true)} aria-label="Open navigation" aria-expanded={open}><Menu size={20} /></button>
          <span className="brand"><span className="brand-mark"><Bus size={16} /></span>SBT Admin</span>
          <span className="spacer" />
          {liveSos.some((s) => s.status === 'active') && <NavLink to="/sos" className="nav-badge" style={{ textDecoration: 'none' }} aria-label="Active SOS alerts">SOS {liveSos.filter((s) => s.status === 'active').length}</NavLink>}
          <button className="btn btn-ghost btn-icon" onClick={toggle} aria-label="Toggle theme">{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
        </header>
        <main className="page"><Outlet /></main>
      </div>
    </div>
  );
}
