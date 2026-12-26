import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { API_URL } from '../lib/area';
import { confirmDialog } from '../components/ConfirmDialog';
import '../styles/glass.css';

// Channel messages and stories that users reported from the app.
type Report = {
  _id: string;
  reporter_name: string;
  target_type: 'message' | 'story';
  target_id: string;
  section: string | null;
  reported_name: string;
  text: string;
  media_url: string;
  media_type: string;
  reason: string;
  status: 'open' | 'removed' | 'dismissed';
  createdAt: string;
};

const REASON: Record<string, string> = { spam: 'Spam', abusive: 'Abusive or offensive', false_info: 'False information', other: 'Something else' };

export default function Reports() {
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(`${API_URL}/moderation/reports`, { params: { status: tab } });
      setReports(Array.isArray(res.data) ? res.data : []);
    } catch {
      toast.error('Could not load reports');
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => { load(); }, [load]);

  const close = async (r: Report, status: 'removed' | 'dismissed') => {
    if (status === 'removed' && !(await confirmDialog({
      title: `Delete this ${r.target_type}?`, message: 'It will be removed for everyone in the app.', confirmText: 'Delete', danger: true,
    }))) return;
    setBusy(r._id);
    try {
      if (status === 'removed') {
        const url = r.target_type === 'message'
          ? `${API_URL}/community/sections/${r.section}/messages/${r.target_id}`
          : `${API_URL}/stories/${r.target_id}`;
        // 404: already deleted or expired, so the report can still be closed
        await axios.delete(url).catch((err) => { if (err.response?.status !== 404) throw err; });
      }
      await axios.patch(`${API_URL}/moderation/reports/${r._id}`, { status });
      toast.success(status === 'removed' ? 'Content deleted' : 'Report dismissed');
      load();
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not update the report');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="ar-page">
      <div className="ar-bg" aria-hidden="true"><span /><span /><span /></div>
      <div className="ar-narrow">
        <div className="ar-header">
          <div>
            <h1 className="ar-title">Reports</h1>
            <p className="ar-subtitle">Channel messages and stories reported by app users.</p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          {(['open', 'done'] as const).map((k) => (
            <button key={k} type="button" className={tab === k ? 'btn btn-primary' : 'btn btn-secondary'} onClick={() => setTab(k)}>
              {k === 'open' ? 'To review' : 'Reviewed'}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="ar-skeleton ar-glass" style={{ height: 160 }} />
        ) : reports.length === 0 ? (
          <div className="ar-panel ar-glass" style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>
            {tab === 'open' ? 'No reports to review.' : 'No reviewed reports yet.'}
          </div>
        ) : reports.map((r) => (
          <div key={r._id} className="ar-panel ar-glass" style={{ padding: 18, marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <strong>{REASON[r.reason] || r.reason}</strong>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{new Date(r.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
              {r.target_type === 'message' ? 'Message' : 'Story'} by {r.reported_name || 'User'}, reported by {r.reporter_name || 'User'}
            </div>
            {r.text && <p style={{ margin: '12px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.text}</p>}
            {r.media_url && <a href={r.media_url} target="_blank" rel="noreferrer" style={{ display: 'inline-block', marginTop: 10 }}>Open {r.media_type || 'attachment'}</a>}
            {r.status === 'open' ? (
              <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                <button type="button" className="btn btn-primary" style={{ background: '#DC2626' }} disabled={busy === r._id} onClick={() => close(r, 'removed')}>Delete content</button>
                <button type="button" className="btn btn-secondary" disabled={busy === r._id} onClick={() => close(r, 'dismissed')}>Dismiss</button>
              </div>
            ) : (
              <div style={{ marginTop: 12, fontSize: 13, fontWeight: 700 }}>{r.status === 'removed' ? 'Content deleted' : 'Dismissed'}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
