'use client';

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { AlertTriangle, Calendar, Clock, Package, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';

export interface ExpiringBatchItem {
  id: string;
  productId: string;
  productName: string;
  productSku: string;
  batchNumber: string;
  branchId: string;
  branchName: string;
  remainingQty: number;
  expiryDate: string; // YYYY-MM-DD
  daysLeft: number;
  status: 'EXPIRED' | 'CRITICAL' | 'WARNING';
}

const BRANCH_LIST = [
  { id: '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54', name: 'Alawwa', warehouseId: '42f1fe9d-7e44-48eb-8eb0-10a6439b5619' },
  { id: 'fa68e4a0-a515-44c8-a082-5b5590366658', name: 'Dambadeniya', warehouseId: '6e8904dd-b753-434e-a22d-2d8e428f0a02' },
  { id: '197693d6-4247-48df-b614-6fcde9e34f7d', name: 'Giriulla', warehouseId: '5f0f4a53-75d7-411e-be5c-337ff170da50' },
];

const BRANCH_NAME_MAP: Record<string, string> = Object.fromEntries(BRANCH_LIST.map((b) => [b.id, b.name]));
const BRANCH_TO_WAREHOUSE: Record<string, string> = Object.fromEntries(BRANCH_LIST.map((b) => [b.id, b.warehouseId]));

export function computeDaysLeft(expiryIso: string): number {
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const d = new Date(expiryIso);
  const expUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((expUtc - todayUtc) / 86400000);
}

export function getExpiryStatus(daysLeft: number): 'EXPIRED' | 'CRITICAL' | 'WARNING' {
  if (daysLeft < 0) return 'EXPIRED';
  if (daysLeft <= 7) return 'CRITICAL';
  return 'WARNING';
}

interface ExpiringStockWidgetProps {
  isOwner: boolean;
  activeBranchId?: string | null;
}

export function ExpiringStockWidget({ isOwner, activeBranchId }: ExpiringStockWidgetProps) {
  const [items, setItems] = useState<ExpiringBatchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [branchFilter, setBranchFilter] = useState<string>('ALL');

  const fetchExpiringBatches = useCallback(async () => {
    setLoading(true);
    try {
      const targetBranchIds = isOwner
        ? BRANCH_LIST.map((b) => b.id)
        : activeBranchId
        ? [activeBranchId]
        : [];

      if (targetBranchIds.length === 0) {
        setItems([]);
        return;
      }

      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() + 30);
      const cutoffIso = cutoffDate.toISOString();

      const { data: grnItems, error } = await supabase
        .from('goods_received_note_items')
        .select(`
          id,
          product_id,
          batch_number,
          expiry_date,
          received_quantity,
          goods_received_notes!inner (
            branch_id
          ),
          products (
            id,
            name,
            sku
          )
        `)
        .not('expiry_date', 'is', null)
        .lte('expiry_date', cutoffIso)
        .in('goods_received_notes.branch_id', targetBranchIds)
        .order('expiry_date', { ascending: true })
        .limit(200);

      if (error || !grnItems) {
        setItems([]);
        return;
      }

      // Fetch current stock_levels for the relevant warehouses & products
      const warehouseIds = targetBranchIds.map((bId) => BRANCH_TO_WAREHOUSE[bId]).filter(Boolean);
      const productIds = Array.from(new Set(grnItems.map((r: any) => r.product_id).filter(Boolean)));

      const stockMap: Record<string, number> = {};
      if (warehouseIds.length > 0 && productIds.length > 0) {
        const { data: stocks } = await supabase
          .from('stock_levels')
          .select('warehouse_id, product_id, quantity_on_hand')
          .in('warehouse_id', warehouseIds)
          .in('product_id', productIds);

        (stocks || []).forEach((s: any) => {
          stockMap[`${s.warehouse_id}:${s.product_id}`] = Number(s.quantity_on_hand || 0);
        });
      }

      const mapped: ExpiringBatchItem[] = [];
      for (const row of grnItems as any[]) {
        const grnRel = Array.isArray(row.goods_received_notes)
          ? row.goods_received_notes[0]
          : row.goods_received_notes;
        const prodRel = Array.isArray(row.products) ? row.products[0] : row.products;
        const branchId = grnRel?.branch_id;
        if (!branchId || !row.expiry_date) continue;

        const warehouseId = BRANCH_TO_WAREHOUSE[branchId];
        const remainingQty = stockMap[`${warehouseId}:${row.product_id}`] ?? 0;
        if (remainingQty <= 0) continue;

        const daysLeft = computeDaysLeft(row.expiry_date);
        if (daysLeft > 30) continue;

        mapped.push({
          id: row.id,
          productId: row.product_id,
          productName: prodRel?.name || 'Unknown Product',
          productSku: prodRel?.sku || '-',
          batchNumber: row.batch_number || 'DEFAULT',
          branchId,
          branchName: BRANCH_NAME_MAP[branchId] || 'Branch',
          remainingQty,
          expiryDate: String(row.expiry_date).slice(0, 10),
          daysLeft,
          status: getExpiryStatus(daysLeft),
        });
      }

      mapped.sort((a, b) => a.daysLeft - b.daysLeft);
      setItems(mapped);
    } catch (err) {
      console.warn('[ExpiringStockWidget] fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [isOwner, activeBranchId]);

  useEffect(() => {
    fetchExpiringBatches();
  }, [fetchExpiringBatches]);

  const filteredItems = useMemo(() => {
    if (!isOwner || branchFilter === 'ALL') return items;
    return items.filter((item) => item.branchId === branchFilter);
  }, [items, isOwner, branchFilter]);

  const counts = useMemo(() => {
    return {
      expired: filteredItems.filter((i) => i.status === 'EXPIRED').length,
      critical: filteredItems.filter((i) => i.status === 'CRITICAL').length,
      warning: filteredItems.filter((i) => i.status === 'WARNING').length,
    };
  }, [filteredItems]);

  return (
    <section
      id="expiring-stock-widget"
      className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Near-Expiry &amp; Expired Inventory
            </h3>
            <p className="text-[11px] text-slate-500">
              {isOwner
                ? 'Active batches (Qty > 0) expiring within 30 days or already expired across all branches'
                : `Active batches (Qty > 0) expiring within 30 days in ${BRANCH_NAME_MAP[activeBranchId || ''] || 'your branch'}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {counts.expired > 0 && (
            <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-rose-100 text-rose-700 border border-rose-200">
              {counts.expired} Expired
            </span>
          )}
          {counts.critical > 0 && (
            <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-amber-100 text-amber-800 border border-amber-200">
              {counts.critical} ≤ 7 Days
            </span>
          )}
          {counts.warning > 0 && (
            <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-yellow-100 text-yellow-800 border border-yellow-200">
              {counts.warning} ≤ 30 Days
            </span>
          )}

          {isOwner && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-amber-500"
            >
              <option value="ALL">All Branches</option>
              {BRANCH_LIST.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={fetchExpiringBatches}
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50 cursor-pointer"
            title="Refresh expiring batches"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-6 text-center text-xs text-slate-400">Loading expiring stock batches...</div>
      ) : filteredItems.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-400 flex flex-col items-center gap-1.5">
          <Package className="w-5 h-5 text-emerald-500" />
          <span>No active stock batches expiring within the next 30 days.</span>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100 text-[11px] font-semibold text-slate-500">
                <th className="py-2 px-3">Product Name</th>
                <th className="py-2 px-3">SKU / Batch</th>
                {isOwner && <th className="py-2 px-3">Branch</th>}
                <th className="py-2 px-3 text-right">Remaining Qty</th>
                <th className="py-2 px-3">Expiry Date</th>
                <th className="py-2 px-3">Days Left</th>
                <th className="py-2 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-2 px-3 font-semibold text-slate-900">{item.productName}</td>
                  <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                    {item.productSku} • {item.batchNumber}
                  </td>
                  {isOwner && (
                    <td className="py-2 px-3 font-medium text-slate-700">{item.branchName}</td>
                  )}
                  <td className="py-2 px-3 text-right font-mono font-bold text-slate-800">
                    {item.remainingQty}
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-700 flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-slate-400" />
                    {item.expiryDate}
                  </td>
                  <td className="py-2 px-3 font-mono font-bold">
                    {item.daysLeft < 0 ? (
                      <span className="text-rose-600">{Math.abs(item.daysLeft)}d overdue</span>
                    ) : item.daysLeft === 0 ? (
                      <span className="text-rose-600">Today</span>
                    ) : (
                      <span className="text-slate-700 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {item.daysLeft}d
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3">
                    {item.status === 'EXPIRED' && (
                      <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-100 text-rose-700 border border-rose-200">
                        Expired
                      </span>
                    )}
                    {item.status === 'CRITICAL' && (
                      <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                        Critical — ≤ 7 Days
                      </span>
                    )}
                    {item.status === 'WARNING' && (
                      <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-yellow-100 text-yellow-800 border border-yellow-200">
                        Warning — ≤ 30 Days
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
