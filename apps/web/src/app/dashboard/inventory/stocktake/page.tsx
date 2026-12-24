'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  ClipboardCheck,
  Download,
  Printer,
  Upload,
  Plus,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  History,
  ArrowLeft,
} from 'lucide-react';
import { supabase } from '../../../../lib/supabase';
import { useTenantBranch } from '../../../../context/tenant-branch-context';

const LEGACY_NAMES = new Set(['main branch', 'main store']);
const LEGACY_CODES = new Set(['MAIN-01', 'BR-MAIN']);

function isLegacyOrInactive(name?: string | null, code?: string | null, isActive?: boolean | null): boolean {
  if (isActive === false) return true;
  const n = (name || '').trim().toLowerCase();
  const c = (code || '').trim().toUpperCase();
  return LEGACY_NAMES.has(n) || LEGACY_CODES.has(c);
}

interface BranchOption {
  id: string;
  name: string;
  warehouseId: string;
}

interface StocktakeItemRow {
  id: string;
  session_id: string;
  product_id: string;
  batch_id: string | null;
  sku?: string;
  product_name?: string;
  batch_number: string | null;
  expiry_date: string | null;
  cost_price: number;
  selling_price: number;
  system_qty: number;
  counted_qty: number | null;
  send_to_expired: boolean;
  notes: string;
}

export default function MonthlyStocktakePage() {
  const { isOwner, business, user } = useTenantBranch();
  const [activeTab, setActiveTab] = useState<'session' | 'history'>('session');
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [openShiftCount, setOpenShiftCount] = useState<number>(0);

  const [session, setSession] = useState<any | null>(null);
  const [items, setItems] = useState<StocktakeItemRow[]>([]);
  const [historySessions, setHistorySessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<any | null>(null);
  const [showCommitModal, setShowCommitModal] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [expandedItems, setExpandedItems] = useState<any[]>([]);
  const [loadingExpanded, setLoadingExpanded] = useState(false);

  const handleToggleHistorySession = async (sessionRow: any) => {
    if (expandedSessionId === sessionRow.id) {
      setExpandedSessionId(null);
      setExpandedItems([]);
      return;
    }
    setExpandedSessionId(sessionRow.id);
    setLoadingExpanded(true);
    try {
      const { data } = await supabase
        .from('stocktake_items')
        .select('*, products(sku, name)')
        .eq('session_id', sessionRow.id)
        .order('created_at', { ascending: true });
      setExpandedItems(data || []);
    } finally {
      setLoadingExpanded(false);
    }
  };

  const handleExportHistoryCsv = (sessionRow: any) => {
    const branchName = branches.find((b) => b.id === sessionRow.branch_id)?.name || 'Branch';
    const headers = [
      'SKU',
      'Product',
      'Batch No',
      'Expiry Date',
      'System Qty',
      'Counted Qty',
      'Variance Qty',
      'Variance Value (LKR)',
      'Send to Expired',
      'Notes',
    ];
    const csvRows = expandedItems.map((it: any) => {
      const prod = Array.isArray(it.products) ? it.products[0] : it.products;
      const sysQty = Number(it.system_qty || 0);
      const cntQty = it.counted_qty !== null && it.counted_qty !== undefined ? Number(it.counted_qty) : sysQty;
      const varQty = it.variance_qty !== null && it.variance_qty !== undefined ? Number(it.variance_qty) : cntQty - sysQty;
      const varVal =
        it.variance_value !== null && it.variance_value !== undefined
          ? Number(it.variance_value)
          : varQty * Number(it.cost_price || 0);
      return [
        prod?.sku || '',
        `"${(prod?.name || '').replace(/"/g, '""')}"`,
        it.batch_number || '',
        it.expiry_date ? String(it.expiry_date).slice(0, 10) : '',
        sysQty,
        it.counted_qty ?? '',
        varQty,
        varVal.toFixed(2),
        it.send_to_expired ? 'YES' : 'NO',
        `"${(it.notes || '').replace(/"/g, '""')}"`,
      ];
    });
    const csv = [
      `Branch: ${branchName},Session: ${sessionRow.id.slice(0, 8)},Status: ${sessionRow.status},Committed: ${sessionRow.committed_at || sessionRow.created_at}`,
      headers.join(','),
      ...csvRows.map((r) => r.join(',')),
    ].join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stocktake-variance-${sessionRow.id.slice(0, 8)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const loadBranchesAndHistory = useCallback(async () => {
    const [{ data: bRows }, { data: wRows }, { data: histRows }] = await Promise.all([
      supabase.from('branches').select('id, name, code, is_active').order('name'),
      supabase.from('warehouses').select('id, branch_id, name, code, is_active'),
      supabase
        .from('stocktake_sessions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    const activeB = (bRows || []).filter((b: any) => !isLegacyOrInactive(b.name, b.code, b.is_active));
    const whByBranch = new Map<string, string>();
    for (const w of wRows || []) {
      if (!isLegacyOrInactive(w.name, w.code, w.is_active) && w.branch_id) {
        whByBranch.set(w.branch_id, w.id);
      }
    }
    const opts: BranchOption[] = activeB
      .filter((b: any) => whByBranch.has(b.id))
      .map((b: any) => ({ id: b.id, name: b.name, warehouseId: whByBranch.get(b.id)! }));
    setBranches(opts);
    if (!selectedBranchId && opts.length > 0) setSelectedBranchId(opts[0]!.id);
    setHistorySessions(histRows || []);
  }, [selectedBranchId]);

  useEffect(() => {
    loadBranchesAndHistory();
  }, [loadBranchesAndHistory]);

  useEffect(() => {
    if (!selectedBranchId) return;
    supabase
      .from('cashier_shifts')
      .select('id', { count: 'exact', head: true })
      .eq('branch_id', selectedBranchId)
      .eq('status', 'open')
      .then(({ count }) => setOpenShiftCount(count || 0));
  }, [selectedBranchId]);

  const startDraftSession = async () => {
    const branch = branches.find((b) => b.id === selectedBranchId);
    if (!branch) return;
    setLoading(true);
    setMessage(null);
    setCommitResult(null);
    try {
      const { data: newSession, error: sErr } = await supabase
        .from('stocktake_sessions')
        .insert({
          tenant_id: business?.id || null,
          branch_id: branch.id,
          warehouse_id: branch.warehouseId,
          status: 'DRAFT',
          created_by: user?.id || null,
        })
        .select('*')
        .single();
      if (sErr) throw sErr;

      const [{ data: batchRows }, { data: stockRows }] = await Promise.all([
        supabase
          .from('product_batches')
          .select('id, product_id, batch_number, expiry_date, cost_price, selling_price, quantity_on_hand, status, products(sku, name)')
          .eq('warehouse_id', branch.warehouseId)
          .eq('status', 'ACTIVE')
          .order('expiry_date', { ascending: true, nullsFirst: false }),
        supabase
          .from('stock_levels')
          .select('product_id, quantity_on_hand, products(sku, name, cost_price, price)')
          .eq('warehouse_id', branch.warehouseId)
          .neq('quantity_on_hand', 0),
      ]);

      const batchedProductIds = new Set((batchRows || []).map((b: any) => b.product_id));
      const draftItems = (batchRows || []).map((b: any) => {
        const prod = Array.isArray(b.products) ? b.products[0] : b.products;
        return {
          session_id: newSession.id,
          tenant_id: business?.id || null,
          product_id: b.product_id,
          batch_id: b.id,
          sku: prod?.sku || '',
          product_name: prod?.name || prod?.sku || 'Product',
          batch_number: b.batch_number || 'OPENING-LEGACY',
          expiry_date: b.expiry_date ? String(b.expiry_date).slice(0, 10) : null,
          cost_price: Number(b.cost_price || 0),
          selling_price: Number(b.selling_price || 0),
          system_qty: Number(b.quantity_on_hand || 0),
          counted_qty: null,
          send_to_expired: false,
          notes: '',
        };
      });

      // Include negative or unbatched positive stock_levels rows so they can be fixed/zeroed
      for (const sl of stockRows || []) {
        const qty = Number((sl as any).quantity_on_hand || 0);
        if (qty < 0 || !batchedProductIds.has((sl as any).product_id)) {
          const prod = Array.isArray((sl as any).products) ? (sl as any).products[0] : (sl as any).products;
          draftItems.push({
            session_id: newSession.id,
            tenant_id: business?.id || null,
            product_id: (sl as any).product_id,
            batch_id: null,
            sku: prod?.sku || '',
            product_name: prod?.name || prod?.sku || 'Unbatched Product',
            batch_number: 'UNBATCHED-FIX',
            expiry_date: null,
            cost_price: Number(prod?.cost_price || 0),
            selling_price: Number(prod?.price || 0),
            system_qty: qty,
            counted_qty: null,
            send_to_expired: false,
            notes: qty < 0 ? 'Negative stock_levels row' : 'Unbatched positive stock_levels row',
          });
        }
      }

      if (draftItems.length > 0) {
        const toInsert = draftItems.map(({ sku, product_name, ...rest }) => rest);
        const { data: inserted, error: iErr } = await supabase
          .from('stocktake_items')
          .insert(toInsert)
          .select('id, batch_id');
        if (iErr) throw iErr;
        const idByBatch = new Map((inserted || []).map((r: any) => [r.batch_id, r.id]));
        setItems(
          draftItems.map((d) => ({
            ...d,
            id: idByBatch.get(d.batch_id) || crypto.randomUUID(),
          }))
        );
      } else {
        setItems([]);
      }
      setSession(newSession);
      setMessage(`Started DRAFT stocktake for ${branch.name} with ${draftItems.length} active batch rows.`);
    } catch (err: any) {
      alert(err?.message || 'Failed to start stocktake session.');
    } finally {
      setLoading(false);
    }
  };

  const updateItemField = async (idx: number, patch: Partial<StocktakeItemRow>) => {
    setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
    const row = items[idx];
    if (!row) return;
    await supabase
      .from('stocktake_items')
      .update({
        ...(patch.counted_qty !== undefined ? { counted_qty: patch.counted_qty } : {}),
        ...(patch.expiry_date !== undefined ? { expiry_date: patch.expiry_date } : {}),
        ...(patch.batch_number !== undefined ? { batch_number: patch.batch_number } : {}),
        ...(patch.cost_price !== undefined ? { cost_price: patch.cost_price } : {}),
        ...(patch.selling_price !== undefined ? { selling_price: patch.selling_price } : {}),
        ...(patch.send_to_expired !== undefined ? { send_to_expired: patch.send_to_expired } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      })
      .eq('id', row.id);
  };

  const handleDownloadCsv = () => {
    const headers = [
      'SKU',
      'Product Name',
      'Batch No',
      'Expiry Date',
      'Cost Price',
      'Selling Price',
      'System Qty',
      'Counted Qty',
      'Send to Expired',
      'Notes',
    ];
    const csvRows = items.map((it) => [
      it.sku || '',
      `"${(it.product_name || '').replace(/"/g, '""')}"`,
      it.batch_number || '',
      it.expiry_date || '',
      it.cost_price.toFixed(2),
      it.selling_price.toFixed(2),
      it.system_qty,
      it.counted_qty ?? '',
      it.send_to_expired ? 'YES' : '',
      `"${(it.notes || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stocktake-count-sheet-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      let matched = 0;
      const updated = [...items];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i]!.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
        const sku = cols[0];
        const batchNo = cols[2];
        const countedStr = cols[7];
        const expFlag = (cols[8] || '').toUpperCase() === 'YES';
        const idx = updated.findIndex(
          (r) => (r.sku || '') === sku && (r.batch_number || '') === batchNo
        );
        if (idx >= 0 && countedStr !== '') {
          const val = Number(countedStr);
          if (!Number.isNaN(val)) {
            updated[idx] = { ...updated[idx]!, counted_qty: val, send_to_expired: expFlag };
            matched++;
          }
        }
      }
      setItems(updated);
      setMessage(`Imported ${matched} counted rows from CSV.`);
    };
    reader.readAsText(file);
  };

  const varianceSummary = useMemo(() => {
    let diffUnits = 0;
    let diffValue = 0;
    let expiredCount = 0;
    let countedRows = 0;
    for (const it of items) {
      if (it.counted_qty !== null) {
        countedRows++;
        const diff = it.counted_qty - it.system_qty;
        diffUnits += diff;
        diffValue += diff * it.cost_price;
      }
      if (it.send_to_expired) expiredCount++;
    }
    return { diffUnits, diffValue, expiredCount, countedRows };
  }, [items]);

  const handleCommitSession = async () => {
    if (!isOwner || !session) return;
    setCommitting(true);
    try {
      const { data, error } = await supabase.rpc('commit_stocktake_session', {
        p_session_id: session.id,
      });
      if (error) throw error;
      setCommitResult(data || { committed: true });
      setSession({ ...session, status: 'COMMITTED' });
      setShowCommitModal(false);
      await loadBranchesAndHistory();
    } catch (err: any) {
      alert(err?.message || 'Failed to commit stocktake session.');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/dashboard/inventory" className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="w-5 h-5 text-indigo-600" />
              <span>Closed-Shop Monthly Stocktake</span>
            </h1>
            <p className="text-xs text-slate-500">
              Snapshot active batches, download count sheet, preview variance, and commit as real stock.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('session')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              activeTab === 'session' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            Active Session
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              activeTab === 'history' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>History ({historySessions.length})</span>
          </button>
        </div>
      </div>

      {openShiftCount > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-center gap-2 font-semibold">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            Warning: {openShiftCount} cashier shift{openShiftCount === 1 ? ' is' : 's are'} currently OPEN on this branch. Close shifts before running a closed-shop monthly stocktake.
          </span>
        </div>
      )}

      {message && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {commitResult && (
        <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs space-y-1">
          <div className="font-bold">Stocktake Committed Successfully</div>
          <div className="font-mono text-[11px]">{JSON.stringify(commitResult)}</div>
        </div>
      )}

      {activeTab === 'session' ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={loading || !selectedBranchId}
                onClick={startDraftSession}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Start Draft Stocktake</span>
              </button>
            </div>

            {items.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const newRow: StocktakeItemRow = {
                      id: `found-${Date.now()}`,
                      session_id: session?.id || '',
                      product_id: '',
                      batch_id: null,
                      sku: 'FOUND',
                      product_name: 'Newly Found Batch',
                      batch_number: `FOUND-${new Date().toISOString().slice(0, 10)}`,
                      expiry_date: null,
                      cost_price: 0,
                      selling_price: 0,
                      system_qty: 0,
                      counted_qty: 1,
                      send_to_expired: false,
                      notes: 'Found during physical count',
                    };
                    setItems((prev) => [newRow, ...prev]);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Found Batch</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Count Sheet CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <label className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload CSV</span>
                  <input type="file" accept=".csv" className="hidden" onChange={handleCsvUpload} />
                </label>
                {isOwner && session?.status === 'DRAFT' && (
                  <button
                    type="button"
                    onClick={() => setShowCommitModal(true)}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Commit as Real Stock</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {items.length > 0 && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-slate-500 font-semibold">Rows Counted</div>
                  <div className="text-lg font-extrabold font-mono text-slate-900">
                    {varianceSummary.countedRows} / {items.length}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-slate-500 font-semibold">Net Qty Variance</div>
                  <div className="text-lg font-extrabold font-mono text-indigo-700">
                    {varianceSummary.diffUnits >= 0 ? '+' : ''}
                    {varianceSummary.diffUnits}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-slate-500 font-semibold">Variance Value (Cost)</div>
                  <div className="text-lg font-extrabold font-mono text-amber-700">
                    LKR {varianceSummary.diffValue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3">
                  <div className="text-slate-500 font-semibold">Marked Expired</div>
                  <div className="text-lg font-extrabold font-mono text-rose-700">
                    {varianceSummary.expiredCount}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3">SKU</th>
                      <th className="py-2.5 px-3">Product</th>
                      <th className="py-2.5 px-3">Batch No</th>
                      <th className="py-2.5 px-3">Expiry</th>
                      <th className="py-2.5 px-3 text-right">Sys Qty</th>
                      <th className="py-2.5 px-3 text-right">Counted</th>
                      <th className="py-2.5 px-3 text-center">Expired?</th>
                      <th className="py-2.5 px-3">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((it, idx) => (
                      <tr key={it.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-mono text-slate-600">{it.sku}</td>
                        <td className="py-2 px-3 font-semibold text-slate-800">{it.product_name}</td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={it.batch_number || ''}
                            onChange={(e) => updateItemField(idx, { batch_number: e.target.value })}
                            className="w-28 px-1.5 py-1 border border-slate-200 rounded font-mono text-[11px]"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="date"
                            value={it.expiry_date || ''}
                            onChange={(e) => updateItemField(idx, { expiry_date: e.target.value || null })}
                            className="px-1.5 py-1 border border-amber-300 bg-yellow-50 rounded font-mono text-[11px]"
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-700">{it.system_qty}</td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            value={it.counted_qty ?? ''}
                            onChange={(e) =>
                              updateItemField(idx, {
                                counted_qty: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            className="w-20 px-1.5 py-1 border border-indigo-300 bg-indigo-50/40 rounded font-mono font-bold text-right text-[11px]"
                          />
                        </td>
                        <td className="py-2 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={it.send_to_expired}
                            onChange={(e) => updateItemField(idx, { send_to_expired: e.target.checked })}
                            className="w-4 h-4 accent-rose-600"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={it.notes}
                            onChange={(e) => updateItemField(idx, { notes: e.target.value })}
                            placeholder="Optional"
                            className="w-28 px-1.5 py-1 border border-slate-200 rounded text-[11px]"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
          <div className="p-3 border-b border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={loadBranchesAndHistory}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Refresh</span>
            </button>
          </div>
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Session ID</th>
                <th className="py-2.5 px-4">Branch</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Created</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {historySessions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    No stocktake sessions recorded yet.
                  </td>
                </tr>
              ) : (
                historySessions.map((h) => {
                  const isExp = expandedSessionId === h.id;
                  const bName = branches.find((b) => b.id === h.branch_id)?.name || 'Branch';
                  const totalVarQty = expandedItems.reduce((s: number, it: any) => {
                    const sys = Number(it.system_qty || 0);
                    const cnt = it.counted_qty !== null && it.counted_qty !== undefined ? Number(it.counted_qty) : sys;
                    return s + (it.variance_qty !== null && it.variance_qty !== undefined ? Number(it.variance_qty) : cnt - sys);
                  }, 0);
                  const totalVarVal = expandedItems.reduce((s: number, it: any) => {
                    const sys = Number(it.system_qty || 0);
                    const cnt = it.counted_qty !== null && it.counted_qty !== undefined ? Number(it.counted_qty) : sys;
                    const vq = it.variance_qty !== null && it.variance_qty !== undefined ? Number(it.variance_qty) : cnt - sys;
                    return s + (it.variance_value !== null && it.variance_value !== undefined ? Number(it.variance_value) : vq * Number(it.cost_price || 0));
                  }, 0);
                  return (
                    <React.Fragment key={h.id}>
                      <tr
                        onClick={() => handleToggleHistorySession(h)}
                        className="hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-mono font-bold text-slate-700">{h.id.slice(0, 8)}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-700">{bName}</td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              h.status === 'COMMITTED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {h.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-500">
                          {new Date(h.created_at).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleHistorySession(h);
                            }}
                            className="px-2.5 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold cursor-pointer"
                          >
                            {isExp ? 'Hide Details' : 'View Details'}
                          </button>
                        </td>
                      </tr>
                      {isExp && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={5} className="p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="text-[11px] font-semibold text-slate-700">
                                <span className="font-bold">{bName}</span> • Session{' '}
                                <span className="font-mono">{h.id.slice(0, 8)}</span> • Total Variance:{' '}
                                <span className="font-mono font-bold text-indigo-700">
                                  {totalVarQty >= 0 ? '+' : ''}
                                  {totalVarQty} units (LKR {totalVarVal.toLocaleString('en-LK', { minimumFractionDigits: 2 })})
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleExportHistoryCsv(h)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold cursor-pointer"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Export CSV</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => window.print()}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold cursor-pointer"
                                >
                                  <Printer className="w-3 h-3" />
                                  <span>Print Report</span>
                                </button>
                              </div>
                            </div>
                            {loadingExpanded ? (
                              <div className="py-4 text-center text-slate-500">Loading variance items...</div>
                            ) : (
                              <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
                                <table className="w-full text-left text-[11px] border-collapse">
                                  <thead className="bg-slate-100 text-[10px] uppercase font-bold text-slate-600">
                                    <tr>
                                      <th className="py-2 px-3">SKU / Product</th>
                                      <th className="py-2 px-3">Batch No</th>
                                      <th className="py-2 px-3">Expiry</th>
                                      <th className="py-2 px-3 text-right">Sys Qty</th>
                                      <th className="py-2 px-3 text-right">Counted</th>
                                      <th className="py-2 px-3 text-right">Var Qty</th>
                                      <th className="py-2 px-3 text-right">Var Value</th>
                                      <th className="py-2 px-3 text-center">Expired</th>
                                      <th className="py-2 px-3">Notes</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {expandedItems.map((it: any) => {
                                      const prod = Array.isArray(it.products) ? it.products[0] : it.products;
                                      const sysQty = Number(it.system_qty || 0);
                                      const cntQty =
                                        it.counted_qty !== null && it.counted_qty !== undefined
                                          ? Number(it.counted_qty)
                                          : sysQty;
                                      const varQty =
                                        it.variance_qty !== null && it.variance_qty !== undefined
                                          ? Number(it.variance_qty)
                                          : cntQty - sysQty;
                                      const varVal =
                                        it.variance_value !== null && it.variance_value !== undefined
                                          ? Number(it.variance_value)
                                          : varQty * Number(it.cost_price || 0);
                                      return (
                                        <tr key={it.id}>
                                          <td className="py-1.5 px-3 font-semibold">
                                            {prod?.sku ? `${prod.sku} — ` : ''}
                                            {prod?.name || 'Product'}
                                          </td>
                                          <td className="py-1.5 px-3 font-mono">{it.batch_number || '—'}</td>
                                          <td className="py-1.5 px-3 font-mono">
                                            {it.expiry_date ? String(it.expiry_date).slice(0, 10) : '—'}
                                          </td>
                                          <td className="py-1.5 px-3 text-right font-mono">{sysQty}</td>
                                          <td className="py-1.5 px-3 text-right font-mono">{it.counted_qty ?? '—'}</td>
                                          <td className="py-1.5 px-3 text-right font-mono font-bold text-indigo-700">
                                            {varQty >= 0 ? '+' : ''}
                                            {varQty}
                                          </td>
                                          <td className="py-1.5 px-3 text-right font-mono">
                                            LKR {varVal.toFixed(2)}
                                          </td>
                                          <td className="py-1.5 px-3 text-center">
                                            {it.send_to_expired ? 'YES' : '—'}
                                          </td>
                                          <td className="py-1.5 px-3 text-slate-500">{it.notes || '—'}</td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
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
          </table>
        </div>
      )}

      {showCommitModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs">
            <h3 className="text-sm font-extrabold text-slate-900">Confirm Commit Stocktake</h3>
            <p className="text-slate-600">
              This will update live branch batches and stock levels from your counted quantities and move any items marked <strong>Expired</strong> to the Dambadeniya quarantine queue.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCommitModal(false)}
                className="px-4 py-2 rounded-lg bg-slate-100 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={committing}
                onClick={handleCommitSession}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {committing ? 'Committing...' : 'Confirm & Commit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
