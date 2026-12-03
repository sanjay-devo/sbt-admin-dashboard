import type { TimeValue } from './types';

export function toDate(v: TimeValue): Date | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return new Date(v < 1e12 ? v * 1000 : v);
  if (typeof v === 'string') {
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof (v as { toDate?: unknown }).toDate === 'function') return (v as { toDate: () => Date }).toDate();
  if (typeof (v as { seconds?: unknown }).seconds === 'number') return new Date((v as { seconds: number }).seconds * 1000);
  return null;
}

export function toMillis(v: TimeValue): number {
  return toDate(v)?.getTime() ?? 0;
}

const dtf = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const dttf = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const tf = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const fmtDate = (v: TimeValue) => { const d = toDate(v); return d ? dtf.format(d) : '—'; };
export const fmtDateTime = (v: TimeValue) => { const d = toDate(v); return d ? dttf.format(d) : '—'; };
export const fmtTime = (v: TimeValue) => { const d = toDate(v); return d ? tf.format(d) : '—'; };

export function timeAgo(v: TimeValue): string {
  const d = toDate(v);
  if (!d) return '—';
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days}d ago`;
  return fmtDate(d.getTime());
}

export const fmtNum = (n: number | null | undefined) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('en-IN').format(n));
export const fmtKm = (n: number | null | undefined) => (n === null || n === undefined || isNaN(Number(n)) ? '—' : `${Number(n).toFixed(1)} km`);
export const fmtSpeed = (n: number | null | undefined) => (n === null || n === undefined || isNaN(Number(n)) ? '—' : `${Math.round(Number(n))} km/h`);

export const initials = (name?: string) =>
  (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';

export const cap = (s?: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '—');

/** Normalise trip status values written by different app versions. */
export function normTripStatus(s?: string): 'active' | 'completed' | 'cancelled' | 'scheduled' | 'unknown' {
  const v = (s || '').toLowerCase();
  if (['active', 'started', 'ongoing', 'in_progress', 'running'].includes(v)) return 'active';
  if (['completed', 'ended', 'finished', 'done'].includes(v)) return 'completed';
  if (['cancelled', 'canceled', 'aborted'].includes(v)) return 'cancelled';
  if (['scheduled', 'pending', 'planned'].includes(v)) return 'scheduled';
  return 'unknown';
}

export function dayStart(dateStr: string): number | null {
  if (!dateStr) return null;
  const d = new Date(dateStr + 'T00:00:00');
  return isNaN(d.getTime()) ? null : d.getTime();
}
export function dayEnd(dateStr: string): number | null {
  if (!dateStr) return null;
  const d = new Date(dateStr + 'T23:59:59.999');
  return isNaN(d.getTime()) ? null : d.getTime();
}
export function inRange(v: TimeValue, from: string, to: string): boolean {
  const ms = toMillis(v);
  const a = dayStart(from);
  const b = dayEnd(to);
  if (a !== null && (!ms || ms < a)) return false;
  if (b !== null && (!ms || ms > b)) return false;
  return true;
}
