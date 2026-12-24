'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  RotateCcw,
  ArrowLeft,
  CheckCircle2,
  Printer,
  Download,
  RefreshCw,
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

export default function ExpiredReturnsPage() {
  const { isOwner } = useTenantBranch();
  const [tab, setTab] = useState<'send' | 'quarantine' | 'claims' | 'report'>('send');
  const [branches, setBranches] = useState<{ id: string; name: string; warehouseId: string }[]>([]);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [claims, setClaims] = useState<any[]>([]);
  const [creditBalances, setCreditBalances] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // Send Expired Form
  const [sourceBranchId, setSourceBranchId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [branchBatches, setBranchBatches] = useState<any[]>([]);
  const [selectedBatchQtys, setSelectedBatchQtys] = useState<Record<string, string>>({});
  const [sendNotes, setSendNotes] = useState('');

  // Claim settlement modal
  const [settlingClaim, setSettlingClaim] = useState<any | null>(null);
  const [creditAmount, setCreditAmount] = useState('0');
  const [settleNotes, setSettleNotes] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: bRows }, { data: wRows }, { data: sRows }, { data: tRows }, { data: cRows }, { data: cbRows }] =
        await Promise.all([
          supabase.from('branches').select('id, name, code, is_active').order('name'),
          supabase.from('warehouses').select('id, branch_id, name, code, is_active'),
          supabase.from('suppliers').select('id, name').order('name'),
          supabase.from('expired_return_transfers').select('*').order('created_at', { ascending: false }).limit(50),
          supabase.from('supplier_credit_claims').select('*').order('created_at', { ascending: false }).limit(50),
          supabase.from('v_supplier_return_credit_balances').select('*'),
        ]);

      const whByBranch = new Map<string, string>();
      for (const w of wRows || []) {
        if (!isLegacyOrInactive(w.name, w.code, w.is_active) && w.branch_id) whByBranch.set(w.branch_id, w.id);
      }
      const activeB = (bRows || [])
        .filter((b: any) => !isLegacyOrInactive(b.name, b.code, b.is_active) && whByBranch.has(b.id))
        .map((b: any) => ({ id: b.id, name: b.name, warehouseId: whByBranch.get(b.id)! }));
      setBranches(activeB);
      if (!sourceBranchId && activeB.length > 0) setSourceBranchId(activeB[0]!.id);
      setSuppliers(sRows || []);
      setTransfers(tRows || []);
      setClaims(cRows || []);
      setCreditBalances(cbRows || []);
    } finally {
      setLoading(false);
    }
  }, [sourceBranchId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const b = branches.find((x) => x.id === sourceBranchId);
    if (!b) return;
    supabase
      .from('product_batches')
      .select('id, batch_number, expiry_date, quantity_on_hand, status, products(sku, name)')
      .eq('warehouse_id', b.warehouseId)
      .gt('quantity_on_hand', 0)
      .order('expiry_date', { ascending: true, nullsFirst: false })
      .limit(100)
      .then(({ data }) => setBranchBatches(data || []));
  }, [sourceBranchId, branches]);

  const handleSendExpired = async () => {
    const items = Object.entries(selectedBatchQtys)
      .map(([batch_id, q]) => ({ batch_id, quantity: Number(q) || 0 }))
      .filter((i) => i.quantity > 0);
    if (items.length === 0) {
      alert('Select at least one batch with quantity > 0.');
      return;
    }
    const { error } = await supabase.rpc('move_batch_to_expired_return', {
      p_source_branch_id: sourceBranchId,
      p_supplier_id: supplierId || null,
      p_items: items,
      p_notes: sendNotes.trim() || null,
    });
    if (error) {
      alert(error.message);
      return;
    }
    setSelectedBatchQtys({});
    setSendNotes('');
    await loadAll();
    alert('Expired stock queued for Dambadeniya quarantine.');
  };

  const handleReceiveDambadeniya = async (transferId: string) => {
    const { error } = await supabase.rpc('receive_expired_return_dambadeniya', {
      p_transfer_id: transferId,
      p_notes: 'Received into Dambadeniya Quarantine',
    });
    if (error) {
      alert(error.message);
      return;
    }
    await loadAll();
  };

  const handleSettleClaim = async () => {
    if (!settlingClaim) return;
    const { error } = await supabase.rpc('settle_supplier_claim', {
      p_claim_id: settlingClaim.id,
      p_replacements: [],
      p_credit_amount: Number(creditAmount) || 0,
      p_notes: settleNotes.trim() || null,
    });
    if (error) {
      alert(error.message);
      return;
    }
    setSettlingClaim(null);
    setCreditAmount('0');
    setSettleNotes('');
    await loadAll();
  };

  const handleExportReport = () => {
    const headers = ['Supplier ID', 'Available Credit (LKR)'];
    const csvRows = creditBalances.map((c) => [c.supplier_id, Number(c.available_credit || 0).toFixed(2)]);
    const csv = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expired-returns-credit-balances-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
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
              <RotateCcw className="w-5 h-5 text-rose-600" />
              <span>Expired Returns &amp; Supplier Credit Ledger</span>
            </h1>
            <p className="text-xs text-slate-500">
              Branch → Dambadeniya Quarantine → Company Claim → Replacement or Supplier Bill Credit (isolated from cash drawer).
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { key: 'send', label: 'A. Send Expired Stock' },
          { key: 'quarantine', label: 'B. Dambadeniya Quarantine' },
          { key: 'claims', label: 'C. Company Claims' },
          { key: 'report', label: 'D. Report & Credit Balances' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as any)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              tab === t.key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'send' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={sourceBranchId}
              onChange={(e) => setSourceBranchId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  Source: {b.name}
                </option>
              ))}
            </select>
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
            >
              <option value="">Supplier (optional)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Notes (optional)"
              value={sendNotes}
              onChange={(e) => setSendNotes(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-96 overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 text-[10px] uppercase font-bold text-slate-600 sticky top-0">
                <tr>
                  <th className="py-2 px-3">Product</th>
                  <th className="py-2 px-3">Batch</th>
                  <th className="py-2 px-3">Expiry</th>
                  <th className="py-2 px-3 text-right">Available</th>
                  <th className="py-2 px-3 text-right">Return Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {branchBatches.map((b) => {
                  const prod = Array.isArray(b.products) ? b.products[0] : b.products;
                  return (
                    <tr key={b.id}>
                      <td className="py-2 px-3 font-semibold">{prod?.name || prod?.sku || 'Product'}</td>
                      <td className="py-2 px-3 font-mono">{b.batch_number}</td>
                      <td className="py-2 px-3 font-mono">{b.expiry_date ? String(b.expiry_date).slice(0, 10) : '—'}</td>
                      <td className="py-2 px-3 text-right font-mono">{b.quantity_on_hand}</td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min="0"
                          max={b.quantity_on_hand}
                          value={selectedBatchQtys[b.id] || ''}
                          onChange={(e) =>
                            setSelectedBatchQtys((prev) => ({ ...prev, [b.id]: e.target.value }))
                          }
                          className="w-20 px-1.5 py-1 border border-rose-300 bg-rose-50/40 rounded font-mono text-right"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSendExpired}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
            >
              Send to Dambadeniya Quarantine
            </button>
          </div>
        </div>
      )}

      {tab === 'quarantine' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto text-xs">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Transfer</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Created</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transfers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-400">
                    No expired return transfers recorded.
                  </td>
                </tr>
              ) : (
                transfers.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 px-4 font-mono">{t.id.slice(0, 8)}</td>
                    <td className="py-2.5 px-4">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                        {t.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">
                      {new Date(t.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {t.status === 'PENDING_HANDOVER' && (
                        <button
                          type="button"
                          onClick={() => handleReceiveDambadeniya(t.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white font-bold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Receive into Quarantine</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'claims' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto text-xs">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Claim</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Created</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {claims.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-400">
                    No company claims recorded yet.
                  </td>
                </tr>
              ) : (
                claims.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 px-4 font-mono">{c.id.slice(0, 8)}</td>
                    <td className="py-2.5 px-4">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                        {c.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">
                      {new Date(c.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {isOwner && c.status !== 'SETTLED' && (
                        <button
                          type="button"
                          onClick={() => setSettlingClaim(c)}
                          className="px-2.5 py-1 rounded bg-indigo-600 text-white font-bold cursor-pointer"
                        >
                          Settle Claim
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'report' && (
        <div className="space-y-3 text-xs">
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={handleExportReport}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 font-bold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-600">
                <tr>
                  <th className="py-2.5 px-4">Supplier</th>
                  <th className="py-2.5 px-4 text-right">Available Return Credit (LKR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {creditBalances.length === 0 ? (
                  <tr>
                    <td colSpan={2} className="py-8 text-center text-slate-400">
                      No supplier return credit balances yet.
                    </td>
                  </tr>
                ) : (
                  creditBalances.map((cb) => {
                    const s = suppliers.find((x) => x.id === cb.supplier_id);
                    return (
                      <tr key={cb.supplier_id}>
                        <td className="py-2.5 px-4 font-semibold">{s?.name || cb.supplier_id}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700">
                          LKR {Number(cb.available_credit || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {settlingClaim && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs">
            <h3 className="text-sm font-extrabold text-slate-900">Settle Company Claim</h3>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Supplier Bill Credit (LKR)</label>
              <input
                type="number"
                step="0.01"
                value={creditAmount}
                onChange={(e) => setCreditAmount(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Notes</label>
              <input
                type="text"
                value={settleNotes}
                onChange={(e) => setSettleNotes(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettlingClaim(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSettleClaim}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
              >
                Settle Claim
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
