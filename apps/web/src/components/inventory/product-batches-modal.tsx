'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { X, Layers, Edit3, History, AlertTriangle, Loader2, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface ProductBatchesModalProps {
  isOpen: boolean;
  onClose: () => void;
  productId: string;
  productName: string;
  productSku?: string;
  warehouseId: string;
  branchName?: string;
  isOwner: boolean;
  onBatchUpdated?: () => void;
}

interface BatchRow {
  id: string;
  batch_number: string | null;
  expiry_date: string | null;
  cost_price: number;
  selling_price: number;
  quantity_on_hand: number;
  status: string;
  source_type?: string | null;
}

interface BatchAuditRow {
  id: string;
  batch_id: string;
  field_changed?: string | null;
  old_values?: any;
  new_values?: any;
  reason?: string | null;
  changed_by_name?: string | null;
  created_at: string;
}

function getExpiryBadge(expiryDate: string | null, batchNumber: string | null) {
  if (!expiryDate) {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
        {batchNumber === 'OPENING-LEGACY' ? 'Legacy / No Exp' : 'No Expiry'}
      </span>
    );
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(expiryDate);
  const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  const label = exp.toISOString().slice(0, 10);

  if (diffDays < 0) {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200 font-mono">
        {label} (Expired)
      </span>
    );
  }
  if (diffDays <= 30) {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 text-orange-800 border border-orange-200 font-mono">
        {label} ({diffDays}d)
      </span>
    );
  }
  if (diffDays <= 60) {
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 font-mono">
        {label} ({diffDays}d)
      </span>
    );
  }
  return <span className="font-mono text-xs text-slate-700">{label}</span>;
}

export function ProductBatchesModal({
  isOpen,
  onClose,
  productId,
  productName,
  productSku,
  warehouseId,
  branchName,
  isOwner,
  onBatchUpdated,
}: ProductBatchesModalProps) {
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<BatchAuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    batch_number: '',
    expiry_date: '',
    cost_price: '',
    selling_price: '',
    quantity_on_hand: '',
    status: 'ACTIVE',
    reason: '',
  });
  const [saving, setSaving] = useState(false);

  const loadBatches = useCallback(async () => {
    if (!productId || !warehouseId) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: bErr } = await supabase
        .from('product_batches')
        .select('id, batch_number, expiry_date, cost_price, selling_price, quantity_on_hand, status, source_type')
        .eq('warehouse_id', warehouseId)
        .eq('product_id', productId)
        .order('expiry_date', { ascending: true, nullsFirst: false });

      if (bErr) throw bErr;
      const list = (data || []) as BatchRow[];
      setBatches(list);

      if (isOwner && list.length > 0) {
        const { data: logs } = await supabase
          .from('product_batch_audit_logs')
          .select('id, batch_id, old_values, new_values, reason, changed_by_name, created_at')
          .in(
            'batch_id',
            list.map((b) => b.id)
          )
          .order('created_at', { ascending: false })
          .limit(30);
        setAuditLogs((logs || []) as BatchAuditRow[]);
      } else {
        setAuditLogs([]);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load batches.');
    } finally {
      setLoading(false);
    }
  }, [productId, warehouseId, isOwner]);

  useEffect(() => {
    if (isOpen) {
      loadBatches();
      setEditingId(null);
    }
  }, [isOpen, loadBatches]);

  if (!isOpen) return null;

  const startEdit = (b: BatchRow) => {
    setEditingId(b.id);
    setEditForm({
      batch_number: b.batch_number || '',
      expiry_date: b.expiry_date ? b.expiry_date.slice(0, 10) : '',
      cost_price: String(b.cost_price ?? 0),
      selling_price: String(b.selling_price ?? 0),
      quantity_on_hand: String(b.quantity_on_hand ?? 0),
      status: b.status || 'ACTIVE',
      reason: '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !editingId) return;
    if (!editForm.reason.trim()) {
      alert('Please enter a reason for editing this batch.');
      return;
    }
    setSaving(true);
    try {
      const { error: rpcErr } = await supabase.rpc('owner_edit_product_batch', {
        p_batch_id: editingId,
        p_batch_number: editForm.batch_number.trim() || null,
        p_expiry_date: editForm.expiry_date || null,
        p_cost_price: Number(editForm.cost_price) || 0,
        p_selling_price: Number(editForm.selling_price) || 0,
        p_quantity_on_hand: Number(editForm.quantity_on_hand) || 0,
        p_status: editForm.status,
        p_reason: editForm.reason.trim(),
      });
      if (rpcErr) throw rpcErr;
      setEditingId(null);
      await loadBatches();
      onBatchUpdated?.();
    } catch (err: any) {
      alert(err?.message || 'Failed to update batch.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-indigo-600" />
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Batches &amp; Expiry — {productName}
              </h3>
              <p className="text-[11px] text-slate-500 font-mono">
                {productSku || productId} {branchName ? `• ${branchName}` : ''}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Loading batches...</span>
            </div>
          ) : batches.length === 0 ? (
            <div className="py-10 text-center bg-slate-50 rounded-xl border border-slate-200 text-slate-500">
              No batches recorded for this product in this branch warehouse yet.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-100 text-[10px] uppercase font-bold text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3">Batch No</th>
                    <th className="py-2.5 px-3">Expiry Date</th>
                    <th className="py-2.5 px-3 text-right">Cost (LKR)</th>
                    <th className="py-2.5 px-3 text-right">Selling (LKR)</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3">Status</th>
                    {isOwner && <th className="py-2.5 px-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {batches.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-800">
                        {b.batch_number || '—'}
                      </td>
                      <td className="py-2.5 px-3">{getExpiryBadge(b.expiry_date, b.batch_number)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {Number(b.cost_price || 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {Number(b.selling_price || 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums">
                        {Number(b.quantity_on_hand || 0)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            b.status === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800'
                              : b.status === 'QUARANTINE'
                                ? 'bg-amber-100 text-amber-800'
                                : b.status === 'EXPIRED'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {b.status}
                        </span>
                      </td>
                      {isOwner && (
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => startEdit(b)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit Batch</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Owner-Only Edit Batch Form */}
          {isOwner && editingId && (
            <form onSubmit={handleSaveEdit} className="p-4 rounded-xl bg-amber-50/70 border border-amber-300 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-slate-900 text-xs">Edit Batch (Owner Only — Logged to Audit History)</h4>
                <button type="button" onClick={() => setEditingId(null)} className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer">
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Batch No</label>
                  <input
                    type="text"
                    value={editForm.batch_number}
                    onChange={(e) => setEditForm({ ...editForm, batch_number: e.target.value })}
                    className="w-full px-2 py-1.5 rounded border border-slate-300 bg-white font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Expiry Date</label>
                  <input
                    type="date"
                    value={editForm.expiry_date}
                    onChange={(e) => setEditForm({ ...editForm, expiry_date: e.target.value })}
                    className="w-full px-2 py-1.5 rounded border border-amber-300 bg-yellow-50 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Status</label>
                  <select
                    value={editForm.status}
                    onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                    className="w-full px-2 py-1.5 rounded border border-slate-300 bg-white text-xs"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="QUARANTINE">QUARANTINE</option>
                    <option value="EXPIRED">EXPIRED</option>
                    <option value="DEPLETED">DEPLETED</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Cost Price (LKR)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editForm.cost_price}
                    onChange={(e) => setEditForm({ ...editForm, cost_price: e.target.value })}
                    className="w-full px-2 py-1.5 rounded border border-amber-300 bg-yellow-50 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Selling Price (LKR)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editForm.selling_price}
                    onChange={(e) => setEditForm({ ...editForm, selling_price: e.target.value })}
                    className="w-full px-2 py-1.5 rounded border border-amber-300 bg-yellow-50 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Qty On Hand</label>
                  <input
                    type="number"
                    step="1"
                    value={editForm.quantity_on_hand}
                    onChange={(e) => setEditForm({ ...editForm, quantity_on_hand: e.target.value })}
                    className="w-full px-2 py-1.5 rounded border border-slate-300 bg-white font-mono text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-700 mb-0.5">Reason (Required) *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Corrected expiry date from supplier invoice"
                  value={editForm.reason}
                  onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>Save Batch Edit</span>
                </button>
              </div>
            </form>
          )}

          {/* Owner-Only Batch Audit History */}
          {isOwner && auditLogs.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-slate-700 font-bold text-xs">
                <History className="w-3.5 h-3.5 text-indigo-600" />
                <span>Batch Audit History (Read-Only)</span>
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {auditLogs.map((log) => (
                  <div key={log.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="font-bold text-slate-800">{log.changed_by_name || 'Owner'}</span>
                      <span className="font-mono">{new Date(log.created_at).toLocaleString()}</span>
                    </div>
                    {log.reason && <p className="text-slate-700 font-medium">Reason: {log.reason}</p>}
                    <div className="font-mono text-[10px] text-slate-500 break-all">
                      {log.old_values ? `Old: ${JSON.stringify(log.old_values)}` : ''}
                      {log.new_values ? ` → New: ${JSON.stringify(log.new_values)}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
