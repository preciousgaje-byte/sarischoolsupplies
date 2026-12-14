'use client';
// Sales dashboard for the Sari School Supplies admin Overview:
// a filter bar (calendar view, year, month, payment method, order status),
// summary cards, and a sales chart you can drill down: overall (all years) > year > month.
// The year list always reaches back 3 years from today, even if those years have no orders yet.
import { useMemo, useState } from 'react';

type Order = Record<string, any>;
type DateLike = string | number | Date | null | undefined;

type Props = {
  orders: Order[];
  // Only needed if your order fields are named differently.
  getDate?: (o: Order) => DateLike;
  getTotal?: (o: Order) => number;
  getStatus?: (o: Order) => string;
  getPayment?: (o: Order) => string;
};

const defaultDate = (o: Order): DateLike => o.created_at ?? o.createdAt ?? o.placed_at ?? o.placedAt ?? o.date;
const defaultTotal = (o: Order): number => Number(o.total ?? o.total_amount ?? o.totalAmount ?? o.amount ?? 0) || 0;
const defaultStatus = (o: Order): string => String(o.status ?? '');
const defaultPayment = (o: Order): string => String(o.paymentMethod ?? o.payment_method ?? 'Unknown');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const YEARS_BACK = 3;
const W = 640, H = 270, PL = 54, PR = 16, PT = 22, PB = 30;

const peso = (n: number) => '\u20B1' + Math.round(n).toLocaleString('en-PH');
const short = (n: number) =>
  n >= 1_000_000 ? '\u20B1' + (n / 1_000_000).toFixed(1) + 'M'
  : n >= 1000 ? '\u20B1' + (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k'
  : '\u20B1' + Math.round(n);

function niceMax(v: number) {
  if (v <= 0) return 100;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

type Level = 'overall' | 'year' | 'month';
type Point = { label: string; title: string; revenue: number; orders: number };

export default function SalesAnalytics({
  orders,
  getDate = defaultDate,
  getTotal = defaultTotal,
  getStatus = defaultStatus,
  getPayment = defaultPayment,
}: Props) {
  const [level, setLevel] = useState<Level>('overall');
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(() => new Date().getMonth());
  const [payment, setPayment] = useState('All');
  const [statusSel, setStatusSel] = useState('Active'); // Active = everything except Cancelled
  const [hover, setHover] = useState<number | null>(null);

  const lists = useMemo(() => {
    const thisYear = new Date().getFullYear();
    let minYear = thisYear - YEARS_BACK;
    let maxYear = thisYear;
    const ps = new Set<string>();
    const ss = new Set<string>();
    for (const o of orders || []) {
      const raw = getDate(o);
      if (raw) {
        const d = new Date(raw);
        if (!isNaN(d.getTime())) {
          minYear = Math.min(minYear, d.getFullYear());
          maxYear = Math.max(maxYear, d.getFullYear());
        }
      }
      ps.add(getPayment(o));
      const st = getStatus(o);
      if (st) ss.add(st);
    }
    const ys: number[] = [];
    for (let y = maxYear; y >= minYear; y--) ys.push(y);
    return {
      years: ys,
      payments: Array.from(ps).sort(),
      statuses: Array.from(ss),
    };
  }, [orders, getDate, getPayment, getStatus]);

  const { yearly, monthly, daily } = useMemo(() => {
    const yearlyMap = new Map<number, { revenue: number; orders: number }>();
    const monthlyBuckets = Array.from({ length: 12 }, () => ({ revenue: 0, orders: 0 }));
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const dailyBuckets = Array.from({ length: daysInMonth }, () => ({ revenue: 0, orders: 0 }));
    for (const o of orders || []) {
      const status = getStatus(o);
      if (statusSel === 'Active') {
        if (status.toLowerCase() === 'cancelled') continue;
      } else if (statusSel !== 'All' && status !== statusSel) continue;
      if (payment !== 'All' && getPayment(o) !== payment) continue;
      const raw = getDate(o);
      if (!raw) continue;
      const d = new Date(raw);
      if (isNaN(d.getTime())) continue;
      const amount = getTotal(o);
      const yb = yearlyMap.get(d.getFullYear()) ?? { revenue: 0, orders: 0 };
      yb.revenue += amount;
      yb.orders += 1;
      yearlyMap.set(d.getFullYear(), yb);
      if (d.getFullYear() !== year) continue;
      const m = monthlyBuckets[d.getMonth()];
      m.revenue += amount;
      m.orders += 1;
      if (d.getMonth() === month) {
        const day = dailyBuckets[d.getDate() - 1];
        day.revenue += amount;
        day.orders += 1;
      }
    }
    return { yearly: yearlyMap, monthly: monthlyBuckets, daily: dailyBuckets };
  }, [orders, year, month, payment, statusSel, getDate, getTotal, getStatus, getPayment]);

  const yearsAsc = [...lists.years].reverse();
  const points: Point[] =
    level === 'overall'
      ? yearsAsc.map((y) => ({
          label: String(y),
          title: String(y),
          revenue: yearly.get(y)?.revenue ?? 0,
          orders: yearly.get(y)?.orders ?? 0,
        }))
      : level === 'year'
      ? monthly.map((m, i) => ({ label: MONTHS[i], title: `${MONTHS_LONG[i]} ${year}`, ...m }))
      : daily.map((d, i) => ({ label: String(i + 1), title: `${MONTHS_LONG[month]} ${i + 1}, ${year}`, ...d }));

  const totalSales = points.reduce((s, p) => s + p.revenue, 0);
  const totalOrders = points.reduce((s, p) => s + p.orders, 0);
  const avgOrder = totalOrders > 0 ? totalSales / totalOrders : 0;
  const best = points.reduce((a, p) => (p.revenue > a.revenue ? p : a), points[0]);

  const max = niceMax(Math.max(...points.map((p) => p.revenue)));
  const plotW = W - PL - PR;
  const plotH = H - PT - PB;
  const slot = plotW / points.length;
  const barW = Math.min(level === 'overall' ? 64 : 40, slot * 0.62);
  const barX = (i: number) => PL + slot * i + (slot - barW) / 2;
  const active = hover !== null ? points[hover] : null;

  function drill(i: number) {
    if (level === 'overall') {
      setYear(yearsAsc[i]);
      setLevel('year');
    } else {
      setMonth(i);
      setLevel('month');
    }
    setHover(null);
  }

  const scopeText = level === 'overall' ? 'Overall' : level === 'year' ? 'Year level' : 'Month level';
  const subText =
    level === 'overall'
      ? `All years from ${yearsAsc[0]} to ${yearsAsc[yearsAsc.length - 1]}. Select a bar to see that year month by month.`
      : level === 'year'
      ? `Monthly breakdown for ${year}. Select a bar to see that month day by day.`
      : `Daily breakdown for ${MONTHS_LONG[month]} ${year}.`;

  return (
    <section className="sa-card" aria-labelledby="sa-title">
      <style>{css}</style>
      <h2 id="sa-title" className="sa-title">Sales dashboard</h2>

      <div className="sa-filters">
        <label>
          <span>Calendar view</span>
          <select value={level} onChange={(e) => { setLevel(e.target.value as Level); setHover(null); }}>
            <option value="overall">Overall (all years)</option>
            <option value="year">Year</option>
            <option value="month">Month</option>
          </select>
        </label>
        {level !== 'overall' && (
          <label>
            <span>Year</span>
            <select value={year} onChange={(e) => { setYear(Number(e.target.value)); setHover(null); }}>
              {lists.years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
        )}
        {level === 'month' && (
          <label>
            <span>Month</span>
            <select value={month} onChange={(e) => { setMonth(Number(e.target.value)); setHover(null); }}>
              {MONTHS_LONG.map((m, i) => <option key={m} value={i}>{m}</option>)}
            </select>
          </label>
        )}
        <label>
          <span>Payment method</span>
          <select value={payment} onChange={(e) => setPayment(e.target.value)}>
            <option value="All">All</option>
            {lists.payments.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label>
          <span>Order status</span>
          <select value={statusSel} onChange={(e) => setStatusSel(e.target.value)}>
            <option value="Active">All except cancelled</option>
            <option value="All">All orders</option>
            {lists.statuses.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      </div>

      <dl className="sa-kpis">
        <div><dt>Total sales</dt><dd>{peso(totalSales)}</dd></div>
        <div><dt>Total orders</dt><dd>{totalOrders}</dd></div>
        <div><dt>Average order</dt><dd>{peso(avgOrder)}</dd></div>
        <div><dt>Best {level === 'overall' ? 'year' : level === 'year' ? 'month' : 'day'}</dt><dd>{totalSales > 0 ? `${best.label}, ${peso(best.revenue)}` : 'None yet'}</dd></div>
      </dl>

      <div className="sa-chart-head">
        <div>
          <h3>Sales &middot; {scopeText}</h3>
          <p>{subText}</p>
        </div>
        {level === 'month' && (
          <button type="button" className="sa-back" onClick={() => { setLevel('year'); setHover(null); }}>
            Back to {year}
          </button>
        )}
        {level === 'year' && (
          <button type="button" className="sa-back" onClick={() => { setLevel('overall'); setHover(null); }}>
            All years
          </button>
        )}
      </div>

      <p className="sa-readout" aria-live="polite">
        {active
          ? `${active.title}: ${peso(active.revenue)} from ${active.orders} ${active.orders === 1 ? 'order' : 'orders'}`
          : totalOrders === 0 ? 'No orders match these filters.' : 'Move over a bar to see its details.'}
      </p>

      <svg viewBox={`0 0 ${W} ${H}`} className="sa-svg" role="img"
        aria-label={`${scopeText} sales chart. Total ${peso(totalSales)} from ${totalOrders} orders.`}>
        {[0, 1, 2, 3, 4].map((k) => {
          const v = (max * k) / 4;
          const y = PT + plotH - (v / max) * plotH;
          return (
            <g key={k}>
              <line x1={PL} x2={W - PR} y1={y} y2={y} className="sa-grid" />
              <text x={PL - 8} y={y} textAnchor="end" dominantBaseline="central" className="sa-axis">{short(v)}</text>
            </g>
          );
        })}
        {points.map((p, i) => {
          const h = p.revenue > 0 ? Math.max(3, (p.revenue / max) * plotH) : 0;
          const clickable = level !== 'month';
          return (
            <g
              key={i}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={clickable ? () => drill(i) : undefined}
              onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); drill(i); } } : undefined}
              tabIndex={clickable ? 0 : undefined}
              role={clickable ? 'button' : undefined}
              aria-label={clickable ? `${p.title}: ${peso(p.revenue)}. Select to see the breakdown.` : undefined}
              style={{ cursor: clickable ? 'pointer' : 'default', outline: 'none' }}
            >
              <rect x={PL + slot * i} y={PT} width={slot} height={plotH} fill="transparent" />
              <rect x={barX(i)} y={PT + plotH - h} width={barW} height={h} rx={2}
                className={hover === i ? 'sa-bar sa-on' : 'sa-bar'} />
              {level !== 'month' && p.revenue > 0 && (
                <text x={barX(i) + barW / 2} y={PT + plotH - h - 5} textAnchor="middle" className="sa-val">{short(p.revenue)}</text>
              )}
              <text x={PL + slot * i + slot / 2} y={H - 9} textAnchor="middle" className="sa-axis">{p.label}</text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}

const css = `
.sa-card{--g:var(--green,#1f3d30);--ink:var(--green,#1c2a24);--mut:var(--muted,#68766e);--ln:#e1e4de;background:#fff;border:1px solid var(--ln);border-radius:6px;padding:20px;color:var(--ink)}
.sa-title{font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:500;margin:0 0 14px}
.sa-filters{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:16px}
.sa-filters label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--mut);min-width:130px}
.sa-filters select{font:inherit;font-size:14px;color:var(--ink);padding:8px 10px;border:1px solid var(--ln);border-radius:6px;background:#fff}
.sa-filters select:focus-visible,.sa-back:focus-visible{outline:2px solid var(--g);outline-offset:2px}
.sa-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:0 0 18px}
.sa-kpis div{border:1px solid var(--ln);border-radius:6px;padding:12px 14px}
.sa-kpis dt{font-size:12px;color:var(--mut);margin:0 0 4px}
.sa-kpis dd{margin:0;font-family:Georgia,'Times New Roman',serif;font-size:22px}
.sa-chart-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.sa-chart-head h3{font-size:16px;font-weight:600;margin:0}
.sa-chart-head p{font-size:13px;color:var(--mut);margin:2px 0 0}
.sa-back{font:inherit;font-size:13px;padding:6px 12px;border:1px solid var(--ln);border-radius:6px;background:#fff;color:var(--ink);cursor:pointer}
.sa-back:hover{background:#eef3ef}
.sa-readout{min-height:20px;margin:8px 0 2px;font-size:14px;color:var(--mut)}
.sa-svg{width:100%;height:auto;display:block}
.sa-grid{stroke:var(--ln);stroke-width:1}
.sa-axis{font-size:11px;fill:var(--mut)}
.sa-val{font-size:10px;fill:var(--ink)}
.sa-bar{fill:var(--g);opacity:.85;transition:opacity .15s}
.sa-on{opacity:1}
g:focus-visible .sa-bar{stroke:#000;stroke-width:2}
@media (max-width:640px){.sa-kpis{grid-template-columns:1fr 1fr}.sa-filters label{flex:1 1 40%}}
`;
