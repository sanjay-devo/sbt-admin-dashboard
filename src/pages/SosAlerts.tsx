import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { orderBy, limit } from 'firebase/firestore';
import { MapPin, Eye, CheckCheck, ShieldCheck, Siren } from 'lucide-react';
import { useData, busLabel } from '../context/DataContext';
import { useCollection, useTick } from '../lib/hooks';
import { useLiveSos } from '../lib/live';
import { useUsers } from '../lib/users';
import { api } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useConfirm } from '../context/ConfirmContext';
import { fmtDateTime, timeAgo, toMillis, cap } from '../lib/format';
import type { SosDoc, SosStatus } from '../lib/types';
import { DataTable, Empty, Field, Modal, PageHead, StatusBadge, Tabs, type Column } from '../components/ui';
import BusMap from '../components/BusMap';

type Tab = 'open' | 'active' | 'acknowledged' | 'resolved' | 'all';

export default function SosAlerts() {
  useTick(15000);
  const [params, setParams] = useSearchParams();
  const { instMap, busMap, institutions } = useData();
  const toast = useToast();
  const confirm = useConfirm();
  const rt = useLiveSos();
  const hist = useCollection<SosDoc>('sos_alerts', [orderBy('created_at', 'desc'), limit(500)], 'all');
  const [tab, setTab] = useState<Tab>('open');
  const [inst, setInst] = useState('');
  const [view, setView] = useState<SosDoc | null>(null);
  const [mapFor, setMapFor] = useState<SosDoc | null>(null);
  const [resolveFor, setResolveFor] = useState<SosDoc | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  // Realtime DB is the live source; Firestore keeps the permanent record (mirrored by Cloud Function).
  const alerts = useMemo(() => {
    const m = new Map<string, SosDoc>();
    hist.data.forEach((a) => m.set(a.id, { ...a, source: 'firestore' }));
    rt.list.forEach((a) => { const ex = m.get(a.id); m.set(a.id, ex ? { ...ex, ...a, status: pickStatus(ex.status, a.status) } : a); });
    return [...m.values()].sort((a, b) => toMillis(b.created_at) - toMillis(a.created_at));
  }, [rt.list, hist.data]);
  // Drivers / acknowledging admins of the alerts shown — read by id, not the whole users collection.
  const userMap = useUsers(useMemo(() => alerts.flatMap((a) => [a.driver_id, a.acknowledged_by, a.resolved_by]), [alerts]));

  useEffect(() => {
    const id = params.get('alert');
    if (id) { const a = alerts.find((x) => x.id === id); if (a) { setView(a); params.delete('alert'); setParams(params, { replace: true }); } }
  }, [params, alerts, setParams]);

  const rows = alerts.filter((a) => {
    if (inst && a.institution_id !== inst) return false;
    if (tab === 'open') return a.status !== 'resolved';
    if (tab === 'all') return true;
    return a.status === tab;
  });
  const n = (s: SosStatus) => alerts.filter((a) => a.status === s).length;

  const update = async (a: SosDoc, status: SosStatus, resolution?: string) => {
    setBusy(a.id);
    try {
      await api.updateSosAlert({ alert_id: a.id, status, note: resolution });
      toast('success', status === 'acknowledged' ? 'Alert acknowledged' : 'Alert resolved');
      return true;
    } catch (e) { toast('error', e instanceof Error ? e.message : 'Update failed'); return false; }
    finally { setBusy(null); }
  };

  const acknowledge = async (a: SosDoc) => {
    if (await confirm({ title: 'Acknowledge SOS alert?', message: 'This records that the Main Admin has seen this emergency and is responding. The alert stays open until resolved.', confirmText: 'Acknowledge' })) update(a, 'acknowledged');
  };

  const cols: Column<SosDoc>[] = [
    { key: 's', label: 'Status', render: (a) => <StatusBadge value={a.status === 'active' ? 'sos' : a.status} label={cap(a.status)} /> },
    { key: 't', label: 'Time', render: (a) => <div className="nowrap"><div>{timeAgo(a.created_at)}</div><div className="caption">{fmtDateTime(a.created_at)}</div></div> },
    { key: 'i', label: 'Institution', render: (a) => instMap.get(a.institution_id || '')?.name || a.institution_id || '—' },
    { key: 'b', label: 'Bus', render: (a) => <span className="nowrap">{busLabel(busMap.get(a.bus_id || ''), a.bus_id)}</span> },
    { key: 'd', label: 'Driver', render: (a) => <div><div>{userMap.get(a.driver_id || '')?.name || a.driver_id || '—'}</div><div className="caption">{userMap.get(a.driver_id || '')?.phone || ''}</div></div> },
    { key: 'l', label: 'Location', render: (a) => (a.latitude !== undefined && a.longitude !== undefined ? <span className="mono">{a.latitude.toFixed(4)}, {a.longitude.toFixed(4)}</span> : '—') },
    {
      key: 'x', label: '', align: 'right', render: (a) => (
        <div className="actions" onClick={(e) => e.stopPropagation()}>
          <button className="btn btn-ghost btn-icon" title="View location on map" disabled={a.latitude === undefined} onClick={() => setMapFor(a)}><MapPin size={16} /></button>
          <button className="btn btn-ghost btn-icon" title="View details" onClick={() => setView(a)}><Eye size={16} /></button>
          {a.status === 'active' && <button className="btn btn-soft btn-sm" disabled={busy === a.id} onClick={() => acknowledge(a)}><CheckCheck size={14} /> Acknowledge</button>}
          {a.status !== 'resolved' && <button className="btn btn-primary btn-sm" disabled={busy === a.id} onClick={() => { setResolveFor(a); setNote(''); }}><ShieldCheck size={14} /> Resolve</button>}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHead title="SOS Alerts" sub="Realtime emergency monitoring — alerts can only be closed by resolving them with a note" />
      {n('active') > 0 && (
        <div className="alert danger section"><Siren size={18} /><div><b>{n('active')} active SOS alert{n('active') > 1 ? 's' : ''}</b> need attention. Acknowledge to confirm you're responding, then resolve once the situation is handled.</div></div>
      )}
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'open', label: 'Open', count: n('active') + n('acknowledged') }, { id: 'active', label: 'Active', count: n('active') }, { id: 'acknowledged', label: 'Acknowledged', count: n('acknowledged') }, { id: 'resolved', label: 'Resolved', count: n('resolved') }, { id: 'all', label: 'All', count: alerts.length }]} />
      <div className="toolbar">
        <select className="select" value={inst} onChange={(e) => setInst(e.target.value)} aria-label="Institution"><option value="">All institutions</option>{institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
      </div>
      <div className="card">
        <DataTable rows={rows} columns={cols} loading={rt.loading && hist.loading} error={rt.error && hist.error ? rt.error : null} onRowClick={setView} empty={<Empty icon={<ShieldCheck size={28} strokeWidth={1.5} />} title={tab === 'open' ? 'No open emergencies' : 'No alerts'} text="SOS alerts raised from the driver app appear here instantly." />} />
      </div>

      {view && (
        <Modal size="lg" title="SOS alert details" onClose={() => setView(null)} footer={<>
          {view.status === 'active' && <button className="btn btn-secondary" onClick={() => { acknowledge(view); setView(null); }}>Acknowledge</button>}
          {view.status !== 'resolved' && <button className="btn btn-primary" onClick={() => { setResolveFor(view); setNote(''); setView(null); }}>Resolve</button>}
        </>}>
          <div className="stack">
            <dl className="kv">
              <dt>Alert ID</dt><dd className="mono">{view.alert_id || view.id}</dd>
              <dt>Status</dt><dd><StatusBadge value={view.status === 'active' ? 'sos' : view.status} label={cap(view.status)} /></dd>
              <dt>Raised</dt><dd>{fmtDateTime(view.created_at)} ({timeAgo(view.created_at)})</dd>
              <dt>Institution</dt><dd>{instMap.get(view.institution_id || '')?.name || view.institution_id || '—'}{instMap.get(view.institution_id || '')?.phone ? ` · ${instMap.get(view.institution_id || '')?.phone}` : ''}</dd>
              <dt>Bus</dt><dd>{busLabel(busMap.get(view.bus_id || ''), view.bus_id)}</dd>
              <dt>Driver</dt><dd>{userMap.get(view.driver_id || '')?.name || view.driver_id || '—'}{userMap.get(view.driver_id || '')?.phone ? ` · ${userMap.get(view.driver_id || '')?.phone}` : ''}</dd>
              <dt>Message</dt><dd>{view.message || '—'}</dd>
              <dt>Location</dt><dd className="mono">{view.latitude !== undefined ? `${view.latitude}, ${view.longitude}` : '—'}</dd>
              {view.acknowledged_at && <><dt>Acknowledged</dt><dd>{fmtDateTime(view.acknowledged_at)} by {userMap.get(view.acknowledged_by || '')?.email || view.acknowledged_by}</dd></>}
              {view.resolved_at && <><dt>Resolved</dt><dd>{fmtDateTime(view.resolved_at)} by {userMap.get(view.resolved_by || '')?.email || view.resolved_by}</dd></>}
              {view.resolution_note && <><dt>Resolution</dt><dd>{view.resolution_note}</dd></>}
            </dl>
            {view.latitude !== undefined && view.longitude !== undefined && <BusMap height={280} points={[{ id: view.id, lat: view.latitude, lng: view.longitude, kind: 'sos', title: 'SOS location' }]} fitKey={'sosv' + view.id} />}
          </div>
        </Modal>
      )}

      {mapFor && mapFor.latitude !== undefined && (
        <Modal size="lg" title="SOS location" onClose={() => setMapFor(null)}>
          <BusMap height={420} points={[{ id: mapFor.id, lat: mapFor.latitude, lng: mapFor.longitude!, kind: 'sos', title: `SOS · ${busLabel(busMap.get(mapFor.bus_id || ''), mapFor.bus_id)}` }]} fitKey={'sosm' + mapFor.id} />
          <div className="row" style={{ marginTop: 12 }}>
            <a className="btn btn-secondary btn-sm" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${mapFor.latitude},${mapFor.longitude}`}>Open in Google Maps</a>
          </div>
        </Modal>
      )}

      {resolveFor && (
        <Modal title="Resolve SOS alert" onClose={() => setResolveFor(null)} footer={<>
          <button className="btn btn-secondary" onClick={() => setResolveFor(null)}>Cancel</button>
          <button className="btn btn-primary" disabled={note.trim().length < 5 || busy === resolveFor.id} onClick={async () => { if (await update(resolveFor, 'resolved', note.trim())) setResolveFor(null); }}>Mark as resolved</button>
        </>}>
          <Field label="Resolution note *" hint="Required — describe how the emergency was handled (min 5 characters).">
            <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
          </Field>
        </Modal>
      )}
    </>
  );
}

function pickStatus(a?: SosStatus, b?: SosStatus): SosStatus {
  const rank: Record<SosStatus, number> = { active: 0, acknowledged: 1, resolved: 2 };
  return (rank[a || 'active'] >= rank[b || 'active'] ? a : b) || 'active';
}
