'use client';

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import Link from 'next/link';
import {
  Calendar,
  Download,
  Printer,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  ArrowLeft,
  FileSpreadsheet,
} from 'lucide-react';
import { supabase } from '../../../../../lib/supabase';

const BRANCHES = [
  { id: '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54', name: 'Alawwa' },
  { id: 'fa68e4a0-a515-44c8-a082-5b5590366658', name: 'Dambadeniya' },
  { id: '197693d6-4247-48df-b614-6fcde9e34f7d', name: 'Giriulla' },
];
const BRANCH_IDS = BRANCHES.map((b) => b.id);
const BRANCH_NAME_MAP: Record<string, string> = Object.fromEntries(BRANCHES.map((b) => [b.id, b.name]));

const SPECIAL_SKUS = [
  'SKU-1805',
  'SKU-108',
  'SKU-3268',
  'SKU-105',
  'SKU-3252',
  'SKU-3325',
  'SKU-3377',
];

function getColomboToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
}

function addDays(iso: string, delta: number): string {
  const [y = 2026, m = 12, d = 14] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function enumerateDatesDesc(fromIso: string, toIso: string): string[] {
  const dates: string[] = [];
  let cur = toIso;
  let guard = 0;
  while (cur >= fromIso && guard < 120) {
    dates.push(cur);
    cur = addDays(cur, -1);
    guard++;
  }
  return dates;
}

function fmtLkr(val: number): string {
  if (!val || val <= 0) return '-';
  return `LKR ${val.toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

interface DayItemBreakdown {
  sku: string;
  name: string;
  qty: number;
  amount: number;
}

interface DaySummaryRow {
  date: string; // YYYY-MM-DD
  Alawwa: number;
  Dambadeniya: number;
  Giriulla: number;
  total: number;
  units: number;
  items: DayItemBreakdown[];
}

export default function SpecialStockSalesReportPage() {
  const today = useMemo(() => getColomboToday(), []);
  const [preset, setPreset] = useState<'today' | 'yesterday' | '7days' | 'month' | 'custom'>('7days');
  const [fromDate, setFromDate] = useState<string>(() => addDays(getColomboToday(), -6));
  const [toDate, setToDate] = useState<string>(() => getColomboToday());
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [rows, setRows] = useState<DaySummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedDate, setExpandedDate] = useState<string | null>(null);

  const applyPreset = (p: 'today' | 'yesterday' | '7days' | 'month') => {
    setPreset(p);
    if (p === 'today') {
      setFromDate(today);
      setToDate(today);
    } else if (p === 'yesterday') {
      const y = addDays(today, -1);
      setFromDate(y);
      setToDate(y);
    } else if (p === '7days') {
      setFromDate(addDays(today, -6));
      setToDate(today);
    } else if (p === 'month') {
      setFromDate(`${today.slice(0, 7)}-01`);
      setToDate(today);
    }
  };

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const targetBranchIds = branchFilter === 'ALL' ? BRANCH_IDS : [branchFilter];
      const { data: shifts } = await supabase
        .from('cashier_shifts')
        .select('id, shift_date, branch_id, modaka_total_amount, status, started_at')
        .in('branch_id', targetBranchIds)
        .gte('shift_date', fromDate)
        .lte('shift_date', toDate)
        .order('shift_date', { ascending: false });

      const shiftList = shifts || [];
      const shiftIds = shiftList.map((s: any) => s.id);

      // Fetch shift_modaka_entries for expandable per-day item breakdown
      const entriesByShift = new Map<string, any[]>();
      if (shiftIds.length > 0) {
        const { data: entries } = await supabase
          .from('shift_modaka_entries')
          .select('shift_id, sold_qty, unit_rate, products(sku, name)')
          .in('shift_id', shiftIds);
        for (const e of entries || []) {
          const list = entriesByShift.get(e.shift_id) || [];
          list.push(e);
          entriesByShift.set(e.shift_id, list);
        }
      }

      // Live POS sale_items for any OPEN shift on today's date
      const openTodayShifts = shiftList.filter(
        (s: any) => s.status === 'open' && String(s.shift_date).slice(0, 10) === today
      );
      const liveOpenAmountByShift = new Map<string, number>();
      for (const os of openTodayShifts) {
        const { data: liveSales } = await supabase
          .from('sale_items')
          .select('quantity, unit_price, products!inner(sku), sales!inner(branch_id, created_at, status)')
          .eq('sales.branch_id', os.branch_id)
          .gte('sales.created_at', os.started_at)
          .neq('sales.status', 'VOIDED')
          .in('products.sku', SPECIAL_SKUS);

        const sum = (liveSales || []).reduce(
          (acc: number, it: any) => acc + Number(it.quantity || 0) * Number(it.unit_price || 0),
          0
        );
        liveOpenAmountByShift.set(os.id, sum);
      }

      const dateList = enumerateDatesDesc(fromDate, toDate);
      const dayMap = new Map<string, DaySummaryRow>();
      for (const d of dateList) {
        dayMap.set(d, {
          date: d,
          Alawwa: 0,
          Dambadeniya: 0,
          Giriulla: 0,
          total: 0,
          units: 0,
          items: [],
        });
      }

      const itemAggByDate = new Map<string, Map<string, DayItemBreakdown>>();

      for (const s of shiftList as any[]) {
        const dStr = String(s.shift_date).slice(0, 10);
        const row = dayMap.get(dStr);
        if (!row) continue;

        const bName = BRANCH_NAME_MAP[s.branch_id] as 'Alawwa' | 'Dambadeniya' | 'Giriulla' | undefined;
        const amt =
          s.status === 'open' && liveOpenAmountByShift.has(s.id)
            ? Number(s.modaka_total_amount || 0) || liveOpenAmountByShift.get(s.id) || 0
            : Number(s.modaka_total_amount || 0);

        if (bName) row[bName] += amt;
        row.total += amt;

        const shiftEntries = entriesByShift.get(s.id) || [];
        if (!itemAggByDate.has(dStr)) itemAggByDate.set(dStr, new Map());
        const dItems = itemAggByDate.get(dStr)!;

        for (const e of shiftEntries) {
          const prod = Array.isArray(e.products) ? e.products[0] : e.products;
          const sku = prod?.sku || 'SPECIAL';
          const name = prod?.name || sku;
          const qty = Number(e.sold_qty || 0);
          const lineAmt = qty * Number(e.unit_rate || 0);
          row.units += qty;

          const cur = dItems.get(sku) || { sku, name, qty: 0, amount: 0 };
          cur.qty += qty;
          cur.amount += lineAmt;
          dItems.set(sku, cur);
        }
      }

      for (const [dStr, dItems] of itemAggByDate.entries()) {
        const row = dayMap.get(dStr);
        if (row) {
          row.items = Array.from(dItems.values()).sort((a, b) => b.amount - a.amount);
        }
      }

      setRows(Array.from(dayMap.values()));
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, branchFilter, today]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const subTotals = useMemo(() => {
    return rows.reduce(
      (acc, r) => ({
        Alawwa: acc.Alawwa + r.Alawwa,
        Dambadeniya: acc.Dambadeniya + r.Dambadeniya,
        Giriulla: acc.Giriulla + r.Giriulla,
        total: acc.total + r.total,
        units: acc.units + r.units,
      }),
      { Alawwa: 0, Dambadeniya: 0, Giriulla: 0, total: 0, units: 0 }
    );
  }, [rows]);

  const handleExportCsv = () => {
    const headers =
      branchFilter === 'ALL'
        ? ['Date', 'Alawwa (LKR)', 'Dambadeniya (LKR)', 'Giriulla (LKR)', 'Daily Total (LKR)']
        : ['Date', 'Units Sold', 'Special Stock Sales (LKR)'];
    const csvRows = rows.map((r) =>
      branchFilter === 'ALL'
        ? [r.date.replace(/-/g, '/'), r.Alawwa, r.Dambadeniya, r.Giriulla, r.total]
        : [r.date.replace(/-/g, '/'), r.units, r.total]
    );
    csvRows.push(
      branchFilter === 'ALL'
        ? ['Sub Total', subTotals.Alawwa, subTotals.Dambadeniya, subTotals.Giriulla, subTotals.total]
        : ['Sub Total', subTotals.units, subTotals.total]
    );
    const csv = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `deegayu-special-stock-sales-${fromDate}-to-${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-6 space-y-5">
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #special-stock-report-printable,
          #special-stock-report-printable * {
            visibility: visible !important;
            color: #0f172a !important;
            background: #ffffff !important;
          }
          #special-stock-report-printable {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      <div id="special-stock-report-printable" className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900/90 border border-slate-800 rounded-2xl p-5">
          <div>
            <div className="no-print mb-2">
              <Link
                href="/dashboard/finance/modaka"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-400 hover:text-indigo-300"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Special Sales &amp; Stock</span>
              </Link>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2.5">
              <FileSpreadsheet className="w-6 h-6 text-amber-400" />
              <span>Special Stock Sales Report</span>
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Deegayu Weda Madhura • Period: {fromDate.replace(/-/g, '/')} – {toDate.replace(/-/g, '/')}
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadReport}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Report</span>
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-slate-900/70 border border-slate-800 rounded-2xl p-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['7days', '7 Days'],
                ['month', 'This Month'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  preset === key
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setPreset('custom');
                  setFromDate(e.target.value);
                }}
                className="bg-transparent text-slate-100 font-mono focus:outline-none"
              />
              <span className="text-slate-500">–</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setPreset('custom');
                  setToDate(e.target.value);
                }}
                className="bg-transparent text-slate-100 font-mono focus:outline-none"
              />
            </div>

            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="bg-slate-800 border border-slate-700 text-slate-100 rounded-lg px-3 py-1.5 font-semibold focus:outline-none"
            >
              <option value="ALL">All Branches</option>
              {BRANCHES.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Descending Date Table */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-950/80 border-b border-slate-800 text-[11px] font-bold text-slate-400 uppercase">
                  <th className="py-3 px-4">Date</th>
                  {branchFilter === 'ALL' ? (
                    <>
                      <th className="py-3 px-4 text-right">Alawwa (LKR)</th>
                      <th className="py-3 px-4 text-right">Dambadeniya (LKR)</th>
                      <th className="py-3 px-4 text-right">Giriulla (LKR)</th>
                      <th className="py-3 px-4 text-right">Daily Total (LKR)</th>
                    </>
                  ) : (
                    <>
                      <th className="py-3 px-4 text-right">Units Sold</th>
                      <th className="py-3 px-4 text-right">Special Stock Sales (LKR)</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      Loading Special Stock sales...
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => {
                    const isExpanded = expandedDate === r.date;
                    return (
                      <React.Fragment key={r.date}>
                        <tr
                          onClick={() => setExpandedDate(isExpanded ? null : r.date)}
                          className="hover:bg-slate-800/50 transition-colors cursor-pointer"
                        >
                          <td className="py-3 px-4 font-mono font-bold text-slate-200 flex items-center gap-2">
                            <span className="no-print text-slate-500">
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </span>
                            {r.date.replace(/-/g, '/')}
                          </td>
                          {branchFilter === 'ALL' ? (
                            <>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                                {fmtLkr(r.Alawwa)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                                {fmtLkr(r.Dambadeniya)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                                {fmtLkr(r.Giriulla)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-amber-400">
                                {fmtLkr(r.total)}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                                {r.units > 0 ? r.units : '-'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-amber-400">
                                {fmtLkr(r.total)}
                              </td>
                            </>
                          )}
                        </tr>
                        {isExpanded && (
                          <tr className="bg-slate-950/60">
                            <td colSpan={5} className="px-6 py-3">
                              {r.items.length === 0 ? (
                                <div className="text-[11px] text-slate-500">
                                  No itemized Special Stock entries recorded for this date.
                                </div>
                              ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                  {r.items.map((it) => (
                                    <div
                                      key={it.sku}
                                      className="flex items-center justify-between bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-[11px]"
                                    >
                                      <span className="truncate text-slate-300 pr-2">{it.name}</span>
                                      <span className="font-mono font-bold text-amber-300 shrink-0">
                                        {it.qty}u • {fmtLkr(it.amount)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="bg-slate-950 border-t-2 border-slate-700 font-bold text-slate-100">
                  <td className="py-3.5 px-4 uppercase tracking-wider text-xs">Sub Total</td>
                  {branchFilter === 'ALL' ? (
                    <>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        {fmtLkr(subTotals.Alawwa)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        {fmtLkr(subTotals.Dambadeniya)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        {fmtLkr(subTotals.Giriulla)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-emerald-400 text-sm">
                        {fmtLkr(subTotals.total)}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        {subTotals.units}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-emerald-400 text-sm">
                        {fmtLkr(subTotals.total)}
                      </td>
                    </>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
