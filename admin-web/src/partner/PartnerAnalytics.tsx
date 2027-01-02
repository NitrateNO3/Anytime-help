import { useEffect, useState } from 'react';
import { BarElement, CategoryScale, Chart, LinearScale, Tooltip } from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { formatInr, partnerApi, type PartnerAnalyticsData, type PartnerBusiness, type PartnerTotals } from './api';
import type { CategoryPreset } from './presets';

Chart.register(BarElement, CategoryScale, LinearScale, Tooltip);

const PERIODS = [7, 30, 90] as const;
// Below this many earlier visits a percentage looks dramatic and means little
const MIN_FOR_PERCENT = 10;
const DAY_NAMES: Record<string, string> = {
  Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday',
};

type Section = 'profile' | 'settings';
type Tip = { text: string; action?: { label: string; run: () => void } };
type Props = {
  business: PartnerBusiness;
  preset: CategoryPreset;
  onOpenBookings: () => void;
  onOpenManage: (section: Section) => void;
};

const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const dateLabel = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// 90 daily bars are unreadable, so they become weeks (counted back from today)
function salesBars(data: PartnerAnalyticsData) {
  if (data.days <= 30) return data.daily.map((d) => ({ label: dateLabel(d.date), sales: d.sales, visits: d.visits }));
  const bars: { label: string; sales: number; visits: number }[] = [];
  for (let end = data.daily.length; end > 0; end -= 7) {
    const week = data.daily.slice(Math.max(0, end - 7), end);
    bars.unshift({
      label: `${dateLabel(week[0].date)} - ${dateLabel(week[week.length - 1].date)}`,
      sales: week.reduce((sum, d) => sum + d.sales, 0),
      visits: week.reduce((sum, d) => sum + d.visits, 0),
    });
  }
  return bars;
}

// `neutral`: more is neither good nor bad (discount given)
function Delta({ now, before, previous, money, neutral }: { now: number; before: number; previous: PartnerTotals; money?: boolean; neutral?: boolean }) {
  if (!previous.visits) return <div className="pd-an-delta">Nothing earlier to compare</div>;
  const diff = Math.round(now - before);
  if (!diff) return <div className="pd-an-delta"><Minus size={14} /> Same as before</div>;
  const size = previous.visits >= MIN_FOR_PERCENT && before > 0
    ? `${Math.round((Math.abs(diff) / before) * 100)}%`
    : money ? formatInr(Math.abs(diff)) : String(Math.abs(diff));
  return (
    <div className="pd-an-delta">
      {diff > 0 ? <TrendingUp size={14} color={neutral ? '#64748B' : '#16A34A'} /> : <TrendingDown size={14} color={neutral ? '#64748B' : '#DC2626'} />}
      {size} {diff > 0 ? 'more' : 'less'} than before
    </div>
  );
}

function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <>
      {rows.map((r) => (
        <div className="pd-an-row" key={r.label}>
          <span>{r.label}</span>
          <div className="pd-an-track"><div className="pd-an-bar" style={{ width: `${(r.value / max) * 100}%` }} /></div>
          <span className="pd-an-row-val">{r.value}</span>
        </div>
      ))}
    </>
  );
}

function buildTips(data: PartnerAnalyticsData, { business, preset, onOpenBookings, onOpenManage }: Props): Tip[] {
  const { current, previous, bookings, busy } = data;
  const tips: Tip[] = [];
  const openSettings = { label: 'Open settings', run: () => onOpenManage('settings') };

  if (bookings.waiting > 0) {
    tips.push({
      text: `${bookings.waiting} ${bookings.waiting === 1 ? 'request is' : 'requests are'} waiting for your reply.`,
      action: business.acceptingBookings ? { label: 'See requests', run: onOpenBookings } : undefined,
    });
  }
  if (bookings.missed > 0) {
    tips.push({ text: `${bookings.missed} ${bookings.missed === 1 ? 'request was' : 'requests were'} missed. Reply before the ${preset.booking.toLowerCase()} time so you don't lose ${preset.customerPlural.toLowerCase()}.` });
  }
  if (bookings.total >= 5 && bookings.declined / bookings.total >= 0.2) {
    tips.push({
      text: `You declined ${bookings.declined} of ${bookings.total} requests. Most common reason: "${bookings.decline_reasons[0].reason}". Check that your hours and slots are right.`,
      action: openSettings,
    });
  }
  if (Math.min(current.customers, previous.customers) >= MIN_FOR_PERCENT && previous.returning_pct - current.returning_pct >= 10) {
    tips.push({ text: `Fewer ${preset.customerPlural.toLowerCase()} came back: ${current.returning_pct}%, earlier ${previous.returning_pct}%. Ask recent ones how their visit was.` });
  }
  if (busy.enough && data.days >= 30) {
    const open = busy.weekdays.filter((d) => !business.workingHours.closedDays.includes(d.day));
    const usual = open.reduce((sum, d) => sum + d.average, 0) / (open.length || 1);
    const quiet = [...open].sort((a, b) => a.average - b.average)[0];
    if (quiet && quiet.average < usual * 0.6) {
      tips.push({ text: `${DAY_NAMES[quiet.day]} is your quietest day. Try an offer for that day.`, action: { label: 'Edit offer', run: () => onOpenManage('profile') } });
    }
  }
  if (!business.services.length) tips.push({ text: `Add your ${preset.servicePlural.toLowerCase()} with prices, so people know what you offer.`, action: openSettings });
  if (!business.images.length) tips.push({ text: 'Add photos so people can see your business.', action: { label: 'Add photos', run: () => onOpenManage('profile') } });
  return tips;
}

export default function PartnerAnalytics(props: Props) {
  const { business, preset } = props;
  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<PartnerAnalyticsData | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false; // a slow answer for an earlier period must not replace a newer one
    setFailed(false);
    partnerApi.get(`/${business.id}/analytics?days=${days}`)
      .then((res) => { if (!stale) setData(res.data); })
      .catch(() => { if (!stale) { setData(null); setFailed(true); } });
    return () => { stale = true; };
  }, [business.id, days, attempt]);

  const customers = preset.customerPlural.toLowerCase();
  const updating = Boolean(data && data.days !== days);

  return (
    <>
      <div className="pd-an-head">
        <div style={{ marginBottom: 14 }}>
          <h1 style={{ fontSize: 26, fontWeight: 800, margin: 0 }}>Analytics</h1>
          <div className="pd-an-sub">Only you, the business owner, can see this page.</div>
        </div>
        <div className="pd-segs" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p} className={`pd-seg ${days === p ? 'active' : ''}`} aria-pressed={days === p} onClick={() => setDays(p)}>{p} days</button>
          ))}
        </div>
      </div>

      {failed && (
        <div className="pd-card">
          <div style={{ marginBottom: 12 }}>We could not load your numbers. Please check your internet and try again.</div>
          <button className="pd-btn" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </div>
      )}
      {!failed && !data && <div className="pd-card">Loading your numbers…</div>}
      {data && !data.has_data && (
        <div className="pd-card">
          <h3 className="pd-an-title">Your numbers will appear after your first visit</h3>
          <div className="pd-an-sub">Verify a {preset.customer.toLowerCase()} code or receive a {preset.booking.toLowerCase()} request to get started.</div>
        </div>
      )}
      {data && data.has_data && (
        <div style={{ opacity: updating ? 0.5 : 1 }} aria-busy={updating}>
          <Report data={data} customers={customers} {...props} />
        </div>
      )}
    </>
  );
}

function Report({ data, customers, ...props }: Props & { data: PartnerAnalyticsData; customers: string }) {
  const { business, preset } = props;
  const { current, previous, bookings, busy } = data;
  const tips = buildTips(data, props);
  const bars = salesBars(data);
  const unit = data.days <= 30 ? 'day' : 'week';
  // Without code verification there are no bills to add up
  const hasSales = business.supportsCodeVerify || current.visits > 0;
  const hasBookings = business.acceptingBookings || bookings.total > 0;
  const openHours = busy.hours.filter((h) => h.count > 0);
  const hours = openHours.length ? busy.hours.slice(openHours[0].hour, openHours[openHours.length - 1].hour + 1) : [];

  return (
    <>
      <div className="pd-card">
        <h3 className="pd-an-title" style={{ marginBottom: 10 }}>What you can do next</h3>
        {tips.length === 0 && <div className="pd-an-sub">Nothing needs your attention right now.</div>}
        {tips.map((t) => (
          <div className="pd-an-tip" key={t.text}>
            <span>{t.text}</span>
            {t.action && <button className="pd-btn soft" onClick={t.action.run}>{t.action.label}</button>}
          </div>
        ))}
      </div>

      {hasSales ? (
        <>
          <div className="pd-kpis pd-an-kpis">
            <div className="pd-kpi">
              <div className="pd-kpi-lbl">Sales through AnytimeHelp</div>
              <div className="pd-kpi-val">{formatInr(current.sales)}</div>
              <Delta now={current.sales} before={previous.sales} previous={previous} money />
            </div>
            <div className="pd-kpi">
              <div className="pd-kpi-lbl">{preset.customerPlural}</div>
              <div className="pd-kpi-val">{current.customers}</div>
              <Delta now={current.customers} before={previous.customers} previous={previous} />
            </div>
            <div className="pd-kpi">
              <div className="pd-kpi-lbl">Average bill</div>
              <div className="pd-kpi-val">{formatInr(current.avg_bill)}</div>
              <Delta now={current.avg_bill} before={previous.avg_bill} previous={previous} money />
            </div>
            <div className="pd-kpi">
              <div className="pd-kpi-lbl">Came back</div>
              <div className="pd-kpi-val">{current.returning_pct}%</div>
              <div className="pd-an-delta">{previous.visits ? `Earlier ${previous.returning_pct}%` : 'Nothing earlier to compare'}</div>
            </div>
          </div>
          <div className="pd-an-sub" style={{ margin: '-6px 0 16px' }}>
            Compared with the {data.days} days before. Sales count only bills where a code was verified, after discount.
          </div>

          <div className="pd-card">
            <h3 className="pd-an-title">Sales by {unit}</h3>
            <div className="pd-an-chart">
              <Bar
                aria-label={`Sales by ${unit}. The same numbers are in the table below.`}
                data={{
                  labels: bars.map((b) => b.label),
                  datasets: [{ data: bars.map((b) => b.sales), backgroundColor: '#1D4ED8', maxBarThickness: 24, borderRadius: 4 }],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  interaction: { mode: 'index', intersect: false },
                  plugins: {
                    tooltip: {
                      displayColors: false,
                      callbacks: {
                        label: (item) => formatInr(bars[item.dataIndex].sales),
                        afterLabel: (item) => `${bars[item.dataIndex].visits} ${bars[item.dataIndex].visits === 1 ? 'visit' : 'visits'}`,
                      },
                    },
                  },
                  scales: {
                    x: { grid: { display: false }, ticks: { color: '#64748B', maxRotation: 0, autoSkipPadding: 14 } },
                    y: { beginAtZero: true, suggestedMax: 100, border: { display: false }, grid: { color: '#E2E8F0' }, ticks: { color: '#64748B', maxTicksLimit: 5, callback: (v) => formatInr(Number(v)) } },
                  },
                }}
              />
            </div>
            <details className="pd-an-details">
              <summary>Show as table</summary>
              <div className="pd-an-table-wrap">
                <table className="pd-an-table">
                  <thead><tr><th>{unit === 'day' ? 'Day' : 'Week'}</th><th>Visits</th><th>Sales</th></tr></thead>
                  <tbody>{bars.map((b) => <tr key={b.label}><td>{b.label}</td><td>{b.visits}</td><td>{formatInr(b.sales)}</td></tr>)}</tbody>
                </table>
              </div>
            </details>
          </div>
        </>
      ) : (
        <div className="pd-card">
          <h3 className="pd-an-title">Sales are not available</h3>
          <div className="pd-an-sub">Sales are counted when a {preset.customer.toLowerCase()} code is verified. Code verification is turned off in your settings.</div>
        </div>
      )}

      <div className="pd-an-grid">
        {hasBookings && (
          <div className="pd-card">
            <h3 className="pd-an-title">{preset.booking} requests: {bookings.total}</h3>
            <div className="pd-an-sub">What happened to requests received in this period</div>
            <Bars rows={[
              { label: 'Accepted', value: bookings.accepted },
              { label: 'Waiting', value: bookings.waiting },
              { label: 'Declined', value: bookings.declined },
              { label: 'Cancelled', value: bookings.cancelled },
              { label: 'Missed', value: bookings.missed },
            ]} />
            <div className="pd-an-sub" style={{ marginTop: 12 }}>Missed means the time passed and nobody replied.</div>
          </div>
        )}
        {hasSales && (
          <div className="pd-an-stack">
            <div className="pd-card">
              <h3 className="pd-an-title">New and returning {customers}</h3>
              <div className="pd-an-sub">{current.visits} {current.visits === 1 ? 'visit' : 'visits'} in this period. A family sharing one account counts as one.</div>
              <Bars rows={[
                { label: 'First visit', value: current.new_customers },
                { label: 'Came back', value: current.returning_customers },
              ]} />
            </div>
            <div className="pd-card">
              <h3 className="pd-an-title">Discount given</h3>
              <div className="pd-kpi-val" style={{ marginTop: 10 }}>{formatInr(current.saved)}</div>
              <div className="pd-an-sub">{current.discount_pct}% of {formatInr(current.billed)} billed</div>
              <Delta now={current.saved} before={previous.saved} previous={previous} money neutral />
            </div>
          </div>
        )}
      </div>

      <div className="pd-card">
        <h3 className="pd-an-title">Top {preset.servicePlural.toLowerCase()}</h3>
        {data.services.length === 0 ? <div className="pd-an-sub">No visits or requests in this period.</div> : (
          <div className="pd-an-table-wrap">
            <table className="pd-an-table">
              <thead>
                <tr>
                  <th>{preset.service}</th>
                  {hasBookings && <th>Requests</th>}
                  {hasSales && <><th>Visits</th><th>Sales</th><th>Average bill</th></>}
                </tr>
              </thead>
              <tbody>
                {data.services.map((sv) => (
                  <tr key={sv.name}>
                    <td>{sv.name}</td>
                    {hasBookings && <td>{sv.bookings}</td>}
                    {hasSales && <><td>{sv.visits}</td><td>{formatInr(sv.sales)}</td><td>{sv.visits ? formatInr(sv.avg_bill) : '-'}</td></>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {busy.enough ? (
        <div className="pd-an-grid">
          <div className="pd-card">
            <h3 className="pd-an-title">Busy days</h3>
            <div className="pd-an-sub">Average visits on each day</div>
            <Bars rows={busy.weekdays.map((d) => ({ label: DAY_NAMES[d.day], value: d.average }))} />
          </div>
          <div className="pd-card">
            <h3 className="pd-an-title">Busy hours</h3>
            <div className="pd-an-sub">Total visits starting in each hour</div>
            <Bars rows={hours.map((h) => ({ label: hourLabel(h.hour), value: h.count }))} />
          </div>
        </div>
      ) : (
        <div className="pd-card">
          <h3 className="pd-an-title">Busy days and hours</h3>
          <div className="pd-an-sub">This appears after {busy.needed} visits in the period, so the pattern can be trusted. You have {busy.total} so far.</div>
        </div>
      )}
    </>
  );
}
