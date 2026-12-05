import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Eye, Pencil, Power, Ban, CheckCircle2, Building2, Download } from 'lucide-react';
import { useData } from '../context/DataContext';
import { fetchCounts, peekCount, useCountsVersion, useDebounced, type CountFilter } from '../lib/hooks';
import { useAdminActions } from '../lib/useActions';
import { cap, fmtDate, inRange } from '../lib/format';
import { downloadCsv } from '../lib/csv';
import type { InstitutionDoc } from '../lib/types';
import { DataTable, Empty, Logo, PageHead, SearchInput, StatusBadge, type Column, DateFilter } from '../components/ui';
import InstitutionForm from '../components/InstitutionForm';

const studentsF = (id: string): CountFilter[] => [['institution_id', '==', id], ['role', '==', 'student']];
const driversF = (id: string): CountFilter[] => [['institution_id', '==', id], ['role', '==', 'driver']];

/**
 * Students / drivers per institution from aggregation queries (2 small count queries per institution,
 * cached and shared with Reports) instead of downloading every user. Buses come from the static bus list.
 * Values are null until loaded.
 */
export function useInstitutionCounts() {
  const { institutions, buses } = useData();
  const idsKey = institutions.map((i) => i.id).join(',');
  useEffect(() => {
    if (!idsKey) return;
    const ids = idsKey.split(',');
    void fetchCounts(ids.flatMap((id) => [{ path: 'users', filters: studentsF(id) }, { path: 'users', filters: driversF(id) }]));
  }, [idsKey]);
  const version = useCountsVersion();
  return useMemo(() => {
    const m = new Map<string, { students: number | null; drivers: number | null; buses: number }>();
    for (const i of institutions) m.set(i.id, { students: peekCount('users', studentsF(i.id)), drivers: peekCount('users', driversF(i.id)), buses: 0 });
    buses.forEach((b) => { const c = b.institution_id && m.get(b.institution_id); if (c) c.buses++; });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [institutions, buses, version]);
}
const countCell = (n: number | null | undefined) => (n === null || n === undefined ? <span className="skeleton" style={{ display: 'inline-block', width: 24 }} /> : n);

export default function Institutions() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { institutions, institutionsLoading, institutionsError } = useData();
  const counts = useInstitutionCounts();
  const actions = useAdminActions();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [type, setType] = useState(params.get('type') || '');
  const [status, setStatus] = useState(params.get('status') || '');
  const [state, setState] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [editing, setEditing] = useState<InstitutionDoc | null | 'new'>(params.get('new') ? 'new' : null);

  useEffect(() => { if (params.get('new')) { params.delete('new'); setParams(params, { replace: true }); } }, [params, setParams]);

  const states = useMemo(() => [...new Set(institutions.map((i) => i.state).filter(Boolean))].sort() as string[], [institutions]);

  const rows = useMemo(() => {
    const s = dq.trim().toLowerCase();
    return institutions.filter((i) => {
      if (type && i.institution_type !== type) return false;
      if (status && i.status !== status) return false;
      if (state && i.state !== state) return false;
      if (!inRange(i.created_at, from, to)) return false;
      if (!s) return true;
      return [i.name, i.institution_id, i.email, i.phone, i.city, i.contact_person].some((x) => (x || '').toLowerCase().includes(s));
    });
  }, [institutions, dq, type, status, state, from, to]);

  const cols: Column<InstitutionDoc>[] = useMemo(() => [
    { key: 'name', label: 'Institution', render: (i) => <div className="row" style={{ gap: 10, minWidth: 200 }}><Logo name={i.name} src={i.logo_url} /><div style={{ minWidth: 0 }}><div className="truncate" style={{ fontWeight: 500 }}>{i.name}</div><div className="caption">{i.contact_person || '—'}</div></div></div> },
    { key: 'type', label: 'Type', render: (i) => cap(i.institution_type) },
    { key: 'id', label: 'Institution ID', render: (i) => <span className="mono nowrap">{i.institution_id || i.id}</span> },
    { key: 'contact', label: 'Email / Phone', render: (i) => <div className="small"><div className="truncate" style={{ maxWidth: 200 }}>{i.email || '—'}</div><div className="caption">{i.phone || '—'}</div></div> },
    { key: 'loc', label: 'Location', render: (i) => <span className="nowrap">{[i.city, i.state].filter(Boolean).join(', ') || '—'}</span> },
    { key: 'st', label: 'Students', align: 'right', render: (i) => countCell(counts.get(i.id)?.students) },
    { key: 'dr', label: 'Drivers', align: 'right', render: (i) => countCell(counts.get(i.id)?.drivers) },
    { key: 'bu', label: 'Buses', align: 'right', render: (i) => counts.get(i.id)?.buses ?? 0 },
    { key: 'reg', label: 'Registered', render: (i) => <span className="nowrap">{fmtDate(i.created_at)}</span> },
    { key: 'status', label: 'Status', render: (i) => <StatusBadge value={i.status} /> },
    {
      key: 'actions', label: '', align: 'right',
      render: (i) => (
        <div className="actions" onClick={(e) => e.stopPropagation()}>
          <button className="btn btn-ghost btn-icon" title="View" onClick={() => nav(`/institutions/${i.id}`)}><Eye size={16} /></button>
          <button className="btn btn-ghost btn-icon" title="Edit" onClick={() => setEditing(i)}><Pencil size={16} /></button>
          {i.status !== 'active' && <button className="btn btn-ghost btn-icon" title="Activate" disabled={actions.busy === 'inst:' + i.id} aria-busy={actions.busy === 'inst:' + i.id || undefined} onClick={() => actions.setInstitutionStatus(i, 'active')}><CheckCircle2 size={16} /></button>}
          {i.status === 'active' && <button className="btn btn-ghost btn-icon" title="Deactivate" disabled={actions.busy === 'inst:' + i.id} aria-busy={actions.busy === 'inst:' + i.id || undefined} onClick={() => actions.setInstitutionStatus(i, 'inactive')}><Power size={16} /></button>}
          {i.status !== 'suspended' && <button className="btn btn-ghost btn-icon" title="Suspend" disabled={actions.busy === 'inst:' + i.id} aria-busy={actions.busy === 'inst:' + i.id || undefined} onClick={() => actions.setInstitutionStatus(i, 'suspended')}><Ban size={16} /></button>}
        </div>
      ),
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [counts, actions.busy, nav]);

  const openRow = useCallback((i: InstitutionDoc) => nav(`/institutions/${i.id}`), [nav]);

  const exportCsv = () => downloadCsv(`institutions-${new Date().toISOString().slice(0, 10)}`, rows.map((i) => ({
    institution_id: i.institution_id || i.id, name: i.name, institution_type: i.institution_type, contact_person: i.contact_person, email: i.email, phone: i.phone,
    address: i.address, city: i.city, state: i.state, pin_code: i.pin_code, students: counts.get(i.id)?.students ?? '', drivers: counts.get(i.id)?.drivers ?? '',
    buses: counts.get(i.id)?.buses ?? 0, registered: fmtDate(i.created_at), status: i.status,
  })));

  return (
    <>
      <PageHead
        title="Institutions"
        sub={`${institutions.length} schools and colleges on the platform`}
        actions={<>
          <button className="btn btn-secondary" onClick={exportCsv} disabled={!rows.length}><Download size={16} /> Export CSV</button>
          <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> Add institution</button>
        </>}
      />
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Search name, ID, email, phone, city" />
        <select className="select" value={type} onChange={(e) => setType(e.target.value)} aria-label="Type"><option value="">All types</option><option value="school">School</option><option value="college">College</option></select>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select>
        <select className="select" value={state} onChange={(e) => setState(e.target.value)} aria-label="State"><option value="">All states</option>{states.map((s) => <option key={s}>{s}</option>)}</select>
        <DateFilter label="Registered from" value={from} onChange={setFrom} />
        <DateFilter label="Registered to" value={to} onChange={setTo} />
      </div>
      <div className="card">
        <DataTable
          rows={rows}
          columns={cols}
          loading={institutionsLoading}
          error={institutionsError}
          onRowClick={openRow}
          empty={institutions.length
            ? <Empty title="No matching institutions" text="Try a different search or filter." />
            : <Empty icon={<Building2 size={28} strokeWidth={1.5} />} title="No institutions yet" text="Add the first school or college to get started." action={<button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> Add institution</button>} />}
        />
      </div>
      {editing && <InstitutionForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
