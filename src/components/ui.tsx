import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Copy, Inbox, Search, X } from 'lucide-react';
import { cap, initials } from '../lib/format';

/* ---------- Modal ---------- */
const modalStack: symbol[] = [];
export function Modal({ title, children, footer, onClose, size }: { title: ReactNode; children: ReactNode; footer?: ReactNode; onClose: () => void; size?: 'lg' }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    // Only the top-most modal reacts to Escape (modals can be stacked, e.g. "create institution" from a user profile).
    const token = Symbol('modal');
    modalStack.push(token);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && modalStack[modalStack.length - 1] === token && closeRef.current();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; modalStack.splice(modalStack.indexOf(token), 1); };
  }, []);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${size || ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div className="h3">{title}</div>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------- Badges ---------- */
const tone: Record<string, string> = {
  active: 'success', approved: 'success', completed: 'success', resolved: 'success', sent: 'success', online: 'success',
  inactive: '', scheduled: 'info', acknowledged: 'warning', pending: 'warning', partial: 'warning', queued: 'info', moving: 'info',
  suspended: 'danger', rejected: 'danger', cancelled: 'danger', failed: 'danger', sos: 'danger', offline: '', no_recipients: 'warning', unknown: '',
};
export function StatusBadge({ value, label }: { value?: string | null; label?: string }) {
  const v = (value || 'unknown').toLowerCase();
  return <span className={`badge ${tone[v] ?? ''}`}>{label || cap(v)}</span>;
}
export function Badge({ children, tone: t }: { children: ReactNode; tone?: 'success' | 'danger' | 'warning' | 'info' }) {
  return <span className={`badge plain ${t || ''}`}>{children}</span>;
}

/* ---------- States ---------- */
export function Loading({ label = 'Loading…', inline }: { label?: string; inline?: boolean }) {
  if (inline) return <span className="row small muted"><span className="spinner" /> {label}</span>;
  return <div className="state"><div className="spinner" /><div className="small">{label}</div></div>;
}
export function Empty({ title = 'Nothing here yet', text, icon, action }: { title?: string; text?: ReactNode; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="state">
      {icon ?? <Inbox size={28} strokeWidth={1.5} />}
      <div className="h3">{title}</div>
      {text && <div className="small">{text}</div>}
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  );
}
export function ErrorState({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="state">
      <AlertTriangle size={28} strokeWidth={1.5} style={{ color: 'var(--danger)' }} />
      <div className="h3">Couldn't load data</div>
      <div className="small" style={{ maxWidth: 520 }}>{error}</div>
      {onRetry && <button className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={onRetry}>Retry</button>}
    </div>
  );
}
export function Alert({ kind = 'info', children, icon }: { kind?: 'info' | 'danger' | 'warning' | 'success'; children: ReactNode; icon?: ReactNode }) {
  return <div className={`alert ${kind}`}>{icon ?? <AlertTriangle size={18} />}<div>{children}</div></div>;
}

/* ---------- Page header ---------- */
export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div><h1 className="h1">{title}</h1>{sub && <div className="caption">{sub}</div>}</div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

/* ---------- Stat ---------- */
export function Stat({ label, value, sub, icon, onClick }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; onClick?: () => void }) {
  return (
    <div className="card stat" onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
      <div className="stat-label">{icon}{label}</div>
      <div className="stat-value">{value === null || value === undefined ? <span className="skeleton" style={{ display: 'inline-block', width: 48, height: 24 }} /> : value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

/* ---------- Tabs ---------- */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={`tab ${value === t.id ? 'active' : ''}`} onClick={() => onChange(t.id)}>
          {t.label}{t.count !== undefined && <span className="muted"> · {t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------- Field ---------- */
export function Field({ label, error, hint, children, full }: { label: string; error?: string | null; hint?: ReactNode; children: ReactNode; full?: boolean }) {
  return (
    <div className={`field ${full ? 'full' : ''}`}>
      <label>{label}</label>
      {children}
      {error ? <div className="err">{error}</div> : hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="search">
      <Search size={16} />
      <input className="input" type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/**
 * Date filter with a visible label. Mobile browsers render an empty `<input type="date">` as a
 * blank box (no placeholder), so the label is always shown and a clear button resets it.
 */
export function DateFilter({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className={`date-filter ${value ? 'has-value' : ''}`}>
      <span className="date-filter-label">{label}</span>
      <input className="input" type="date" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      {value && <button type="button" className="date-filter-clear" onClick={(e) => { e.preventDefault(); onChange(''); }} aria-label={`Clear ${label}`}><X size={12} /></button>}
    </label>
  );
}

/* ---------- Avatars / logos ---------- */
export function Avatar({ name, src }: { name?: string; src?: string }) {
  return <span className="avatar">{src ? <img src={src} alt="" /> : initials(name)}</span>;
}
export function Logo({ name, src, lg }: { name?: string; src?: string; lg?: boolean }) {
  return <span className={`logo ${lg ? 'lg' : ''}`}>{src ? <img src={src} alt="" /> : initials(name)}</span>;
}

export function CopyField({ value, onCopied }: { value: string; onCopied?: () => void }) {
  return (
    <div className="row">
      <input className="input mono" readOnly value={value} onFocus={(e) => e.target.select()} />
      <button className="btn btn-soft btn-sm" onClick={async () => { await navigator.clipboard.writeText(value); onCopied?.(); }}><Copy size={14} /> Copy</button>
    </div>
  );
}

/* ---------- DataTable: search-ready, paginated ---------- */
export interface Column<T> { key: string; label: string; render: (row: T) => ReactNode; className?: string; align?: 'right' }

// Memoised row: re-renders only when its row object, the columns or the click handler change. Pages pass
// memoised `columns`/`onRowClick`, and data hooks keep unchanged documents' object identity.
function RowImpl<T extends { id: string }>({ row, columns, onRowClick }: { row: T; columns: Column<T>[]; onRowClick?: (r: T) => void }) {
  return (
    <tr className={onRowClick ? 'clickable' : ''} onClick={onRowClick ? () => onRowClick(row) : undefined}>
      {columns.map((c) => <td key={c.key} className={c.className} style={c.align === 'right' ? { textAlign: 'right' } : undefined}>{c.render(row)}</td>)}
    </tr>
  );
}
const Row = memo(RowImpl) as typeof RowImpl;

/** Placeholder rows shown on first load (no data yet) instead of a blank spinner. */
export function SkeletonRows({ columns, rows = 6 }: { columns: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <tr key={i} aria-hidden="true">
          {Array.from({ length: columns }, (_, j) => <td key={j}><span className="skeleton" style={{ display: 'block', width: j === 0 ? '70%' : '50%' }} /></td>)}
        </tr>
      ))}
    </>
  );
}

export function DataTable<T extends { id: string }>({
  rows, columns, onRowClick, pageSize = 20, empty, loading, error, hasMore, loadingMore, onLoadMore,
}: {
  rows: T[]; columns: Column<T>[]; onRowClick?: (r: T) => void; pageSize?: number; empty?: ReactNode; loading?: boolean; error?: string | null;
  /** Server-side pagination: more rows exist beyond `rows`; the pager's "next" fetches them. */
  hasMore?: boolean; loadingMore?: boolean; onLoadMore?: () => void;
}) {
  const [page, setPage] = useState(0);
  const [advance, setAdvance] = useState(false);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  useEffect(() => { if (page > pages - 1) setPage(0); }, [pages, page]);
  // After "next" triggered a server fetch, move to the next page as soon as its rows arrive.
  useEffect(() => { if (advance && rows.length > (page + 1) * pageSize) { setAdvance(false); setPage((p) => p + 1); } else if (advance && !loadingMore && !hasMore) setAdvance(false); }, [advance, rows.length, page, pageSize, loadingMore, hasMore]);
  const slice = useMemo(() => rows.slice(page * pageSize, page * pageSize + pageSize), [rows, page, pageSize]);
  if (error) return <ErrorState error={error} />;
  // Cached rows (if any) stay visible while a refresh is in flight; skeleton only when there is nothing yet.
  if (loading && !rows.length) {
    return (
      <div className="table-wrap" aria-busy="true">
        <table className="table">
          <thead><tr>{columns.map((c) => <th key={c.key} style={c.align === 'right' ? { textAlign: 'right' } : undefined}>{c.label}</th>)}</tr></thead>
          <tbody><SkeletonRows columns={columns.length} /></tbody>
        </table>
      </div>
    );
  }
  if (!rows.length) return <>{empty ?? <Empty />}</>;
  const atEnd = page >= pages - 1;
  const next = () => {
    if (!atEnd) setPage((p) => p + 1);
    else if (hasMore && onLoadMore) { setAdvance(true); onLoadMore(); }
  };
  return (
    <>
      <div className="table-wrap">
        <table className="table">
          <thead><tr>{columns.map((c) => <th key={c.key} style={c.align === 'right' ? { textAlign: 'right' } : undefined}>{c.label}</th>)}</tr></thead>
          <tbody>
            {slice.map((r) => <Row key={r.id} row={r} columns={columns} onRowClick={onRowClick} />)}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <span>{page * pageSize + 1}–{Math.min(rows.length, (page + 1) * pageSize)} of {rows.length}{hasMore ? '+' : ''}</span>
        <div className="row">
          <button className="btn btn-ghost btn-icon" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
          <span>Page {page + 1} / {pages}{hasMore ? '+' : ''}</span>
          <button className="btn btn-ghost btn-icon" disabled={(atEnd && !hasMore) || advance} aria-busy={advance || undefined} onClick={next} aria-label="Next page"><ChevronRight size={16} /></button>
        </div>
      </div>
    </>
  );
}

/* ---------- Simple monochrome charts ---------- */
export function BarList({ items, tone: t }: { items: { label: string; value: number; tone?: string }[]; tone?: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <Empty title="No data" />;
  return (
    <div className="bars">
      {items.map((i) => (
        <div key={i.label} className="bar-row">
          <span className="truncate" title={i.label}>{i.label}</span>
          <div className="bar-track"><div className={`bar-fill ${i.tone || t || ''}`} style={{ width: `${(i.value / max) * 100}%` }} /></div>
          <span style={{ textAlign: 'right' }}>{i.value}</span>
        </div>
      ))}
    </div>
  );
}
export function ColumnChart({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <Empty title="No data" />;
  return (
    <div className="cols">
      {items.map((i) => (
        <div key={i.label} className="col" title={`${i.label}: ${i.value}`}>
          <span className="col-label">{i.value || ''}</span>
          <div className="col-bar" style={{ height: `${(i.value / max) * 100}%` }} />
          <span className="col-label">{i.label}</span>
        </div>
      ))}
    </div>
  );
}
