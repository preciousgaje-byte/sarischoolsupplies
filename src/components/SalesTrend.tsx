'use client';
// Sales Trend card for the Sari School Supplies admin Overview tab.
// Pass the same orders array your admin page already uses (the one behind "Total Orders").
import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

type Order = Record<string, any>;
type DateLike = string | number | Date | null | undefined;

type Props = {
  orders: Order[];
  // If your order fields have different names, pass these to tell the chart where to look.
  getDate?: (o: Order) => DateLike;
  getTotal?: (o: Order) => number;
  getStatus?: (o: Order) => string;
  excludeStatuses?: string[]; // statuses that do NOT count as sales
};

const defaultDate = (o: Order): DateLike => o.created_at ?? o.createdAt ?? o.placed_at ?? o.placedAt ?? o.date;
const defaultTotal = (o: Order): number => Number(o.total ?? o.total_amount ?? o.totalAmount ?? o.amount ?? 0) || 0;
const defaultStatus = (o: Order): string => String(o.status ?? '');
const DEFAULT_EXCLUDE = ['Cancelled'];

const RANGES = [7, 30, 90];
const W = 640, H = 260, PL = 54, PR = 16, PT = 16, PB = 30;

const peso = (n: number) => '\u20B1' + Math.round(n).toLocaleString('en-PH');
const short = (n: number) =>
  n >= 1_000_000 ? '\u20B1' + (n / 1_000_000).toFixed(1) + 'M'
  : n >= 1000 ? '\u20B1' + (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k'
  : '\u20B1' + Math.round(n);
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

function niceMax(v: number) {
  if (v <= 0) return 100;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

export default function SalesTrend({
  orders,
  getDate = defaultDate,
  getTotal = defaultTotal,
  getStatus = defaultStatus,
  excludeStatuses = DEFAULT_EXCLUDE,
}: Props) {
  const [days, setDays] = useState(7);
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const excludeKey = excludeStatuses.join('|').toLowerCase();

  const { series, prevTotal } = useMemo(() => {
    const skip = excludeKey ? excludeKey.split('|') : [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    start.setDate(start.getDate() - (days - 1));
    const prevStart = new Date(start);
    prevStart.setDate(prevStart.getDate() - days);

    const points = Array.from({ length: days }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return { date: d, revenue: 0, orders: 0 };
    });
    const byDay = new Map(points.map((p) => [dayKey(p.date), p]));

    let prev = 0;
    for (const o of orders || []) {
      if (skip.includes(getStatus(o).toLowerCase())) continue;
      const raw = getDate(o);
      if (!raw) continue;
      const dt = new Date(raw);
      if (isNaN(dt.getTime())) continue;
      const day = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
      const amount = getTotal(o);
      if (day >= start && day <= today) {
        const p = byDay.get(dayKey(day));
        if (p) { p.revenue += amount; p.orders += 1; }
      } else if (day >= prevStart && day < start) {
        prev += amount;
      }
    }
    return { series: points, prevTotal: prev };
  }, [orders, days, getDate, getTotal, getStatus, excludeKey]);

  const total = series.reduce((s, p) => s + p.revenue, 0);
  const count = series.reduce((s, p) => s + p.orders, 0);
  const best = series.reduce((a, p) => (p.revenue > a.revenue ? p : a), series[0]);
  const change = prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null;

  const max = niceMax(Math.max(...series.map((p) => p.revenue)));
  const plotW = W - PL - PR;
  const plotH = H - PT - PB;
  const x = (i: number) => PL + (i * plotW) / (series.length - 1);
  const y = (v: number) => PT + plotH - (v / max) * plotH;
  const line = series.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.revenue).toFixed(1)}`).join(' ');
  const area = `${line} L${x(series.length - 1).toFixed(1)} ${PT + plotH} L${x(0).toFixed(1)} ${PT + plotH} Z`;
  const step = days <= 7 ? 1 : Math.ceil(days / 6);
  const fmtLong = (d: Date) => d.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' });
  const fmtTick = (d: Date) =>
    days <= 7 ? d.toLocaleDateString('en-PH', { weekday: 'short' }) : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
  const active = hover !== null ? series[hover] : null;

  function onMove(e: ReactPointerEvent<SVGSVGElement>) {
    const el = svgRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - PL) / plotW) * (series.length - 1));
    setHover(Math.max(0, Math.min(series.length - 1, i)));
  }

  return (
    <section className="st-card" aria-labelledby="st-title">
      <style>{css}</style>
      <header className="st-head">
        <div>
          <h2 id="st-title">Sales trend</h2>
          <p>Daily revenue. Cancelled orders are not counted.</p>
        </div>
        <div className="st-range" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r} type="button" aria-pressed={days === r} onClick={() => { setDays(r); setHover(null); }}>
              {r} days
            </button>
          ))}
        </div>
      </header>

      <dl className="st-stats">
        <div><dt>Revenue</dt><dd>{peso(total)}</dd></div>
        <div>
          <dt>Compared with the {days} days before</dt>
          <dd className={change === null ? '' : change >= 0 ? 'st-up' : 'st-down'}>
            {change === null ? 'No earlier sales' : `${change >= 0 ? '+' : ''}${change.toFixed(1)}%`}
          </dd>
        </div>
        <div><dt>Orders</dt><dd>{count}</dd></div>
        <div><dt>Best day</dt><dd>{total > 0 ? `${fmtLong(best.date)}, ${peso(best.revenue)}` : 'None yet'}</dd></div>
      </dl>

      <p className="st-readout" aria-live="polite">
        {active ? `${fmtLong(active.date)}: ${peso(active.revenue)} from ${active.orders} ${active.orders === 1 ? 'order' : 'orders'}`
          : total > 0 ? 'Move over the chart to see each day.' : `No sales in the last ${days} days.`}
      </p>

      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img" className="st-svg"
        aria-label={`Daily revenue for the last ${days} days: ${peso(total)} from ${count} orders`}
        onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
        {[0, 1, 2, 3, 4].map((k) => {
          const v = (max * k) / 4;
          return (
            <g key={k}>
              <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} className="st-grid" />
              <text x={PL - 8} y={y(v)} textAnchor="end" dominantBaseline="central" className="st-axis">{short(v)}</text>
            </g>
          );
        })}
        {series.map((p, i) => i % step === 0 && (
          <text key={i} x={x(i)} y={H - 8} textAnchor="middle" className="st-axis">{fmtTick(p.date)}</text>
        ))}
        <path d={area} className="st-area" />
        <path d={line} className="st-line" />
        {days <= 30 && series.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.revenue)} r={3} className="st-dot" />)}
        {active && hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PT} y2={PT + plotH} className="st-guide" />
            <circle cx={x(hover)} cy={y(active.revenue)} r={5.5} className="st-dot-on" />
          </g>
        )}
      </svg>
    </section>
  );
}

const css = `
.st-card{--g:#1f3d30;--ink:#1c2a24;--mut:#68766e;--line:#e1e4de;background:#fff;border:1px solid var(--line);border-radius:10px;padding:20px;color:var(--ink)}
.st-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.st-head h2{font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:500;margin:0 0 2px}
.st-head p{margin:0;color:var(--mut);font-size:14px}
.st-range{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.st-range button{font:inherit;font-size:13px;padding:7px 12px;border:0;background:#fff;color:var(--ink);cursor:pointer}
.st-range button+button{border-left:1px solid var(--line)}
.st-range button[aria-pressed=true]{background:var(--g);color:#fff;font-weight:600}
.st-range button:focus-visible{outline:2px solid var(--g);outline-offset:-2px}
.st-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:16px 0 8px}
.st-stats dt{font-size:12px;color:var(--mut);margin:0 0 2px}
.st-stats dd{margin:0;font-size:15px;font-weight:600}
.st-up{color:#1f6b3f}.st-down{color:#a3322a}
.st-readout{min-height:20px;margin:0 0 4px;font-size:14px;color:var(--mut)}
.st-svg{width:100%;height:auto;display:block;touch-action:pan-y;cursor:crosshair}
.st-grid{stroke:var(--line);stroke-width:1}
.st-axis{font-size:11px;fill:var(--mut)}
.st-area{fill:rgba(31,61,48,.10)}
.st-line{fill:none;stroke:var(--g);stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}
.st-dot{fill:#fff;stroke:var(--g);stroke-width:1.5}
.st-dot-on{fill:var(--g);stroke:#fff;stroke-width:2}
.st-guide{stroke:var(--g);stroke-width:1;stroke-dasharray:3 3}
@media (max-width:640px){.st-stats{grid-template-columns:1fr 1fr}}
`;
