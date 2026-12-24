'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowUpRight, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';

const LEGACY_NAMES = new Set(['main branch', 'main store']);
const LEGACY_CODES = new Set(['MAIN-01', 'BR-MAIN']);

function isLegacyOrInactive(name?: string | null, code?: string | null, isActive?: boolean | null): boolean {
  if (isActive === false) return true;
  const n = (name || '').trim().toLowerCase();
  const c = (code || '').trim().toUpperCase();
  return LEGACY_NAMES.has(n) || LEGACY_CODES.has(c);
}

const SPECIAL_SKUS = [
  'SKU-1805',
  'SKU-108',
  'SKU-3268',
  'SKU-105',
  'SKU-3252',
  'SKU-3325',
  'SKU-3377',
];

interface LowStockRow {
  branchId: string;
  branchName: string;
  sku: string;
  name: string;
  qty: number;
}

export function SpecialStockLowAlertBanner({ activeBranchId }: { activeBranchId?: string | null }) {
  const [alerts, setAlerts] = useState<LowStockRow[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAlerts = async () => {
    setLoading(true);
    try {
      const [{ data: branchRows }, { data: whRows }] = await Promise.all([
        supabase.from('branches').select('id, name, code, is_active'),
        supabase.from('warehouses').select('id, branch_id, name, code, is_active'),
      ]);

      const activeBranches = new Map<string, string>();
      for (const b of branchRows || []) {
        if (!isLegacyOrInactive(b.name, b.code, b.is_active)) {
          activeBranches.set(b.id, b.name);
        }
      }

      const activeWarehouses = (whRows || [])
        .filter((w: any) => !isLegacyOrInactive(w.name, w.code, w.is_active) && w.branch_id && activeBranches.has(w.branch_id))
        .map((w: any) => ({
          id: w.id,
          branchId: w.branch_id,
          branchName: activeBranches.get(w.branch_id) || w.name || 'Branch',
        }));

      const targetWarehouses =
        activeBranchId && activeBranchId !== 'ALL'
          ? activeWarehouses.filter((w) => w.branchId === activeBranchId)
          : activeWarehouses;

      if (targetWarehouses.length === 0) {
        setAlerts([]);
        return;
      }

      const whMap = new Map(targetWarehouses.map((w) => [w.id, w]));
      const { data } = await supabase
        .from('stock_levels')
        .select('warehouse_id, quantity_on_hand, products!inner(sku, name)')
        .in(
          'warehouse_id',
          targetWarehouses.map((w) => w.id)
        )
        .in('products.sku', SPECIAL_SKUS)
        .lte('quantity_on_hand', 50);

      const mapped: LowStockRow[] = (data || []).map((r: any) => {
        const wh = whMap.get(r.warehouse_id);
        const prod = Array.isArray(r.products) ? r.products[0] : r.products;
        return {
          branchId: wh?.branchId || '',
          branchName: wh?.branchName || 'Branch',
          sku: prod?.sku || '',
          name: prod?.name || prod?.sku || 'Special Stock',
          qty: Number(r.quantity_on_hand || 0),
        };
      });

      mapped.sort((a, b) => a.qty - b.qty || a.branchName.localeCompare(b.branchName));
      setAlerts(mapped);
    } catch (err) {
      console.warn('[SpecialStockLowAlert] load note:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAlerts();
  }, [activeBranchId]);

  if (loading || alerts.length === 0) return null;

  return (
    <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
            Special Stock Low Alert (&le; 50 Units) — {alerts.length} item{alerts.length === 1 ? '' : 's'}
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAlerts}
            className="p-1 rounded-lg bg-white border border-amber-200 text-slate-600 hover:text-slate-900 cursor-pointer"
            title="Refresh alerts"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <Link
            href="/dashboard/finance/modaka/report"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold hover:bg-slate-800"
          >
            <span>Special Stock Report</span>
            <ArrowUpRight className="w-3 h-3" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {alerts.map((a) => {
          const isOut = a.qty <= 0;
          return (
            <div
              key={`${a.branchId}-${a.sku}`}
              className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 border text-xs ${
                isOut
                  ? 'bg-rose-100/80 border-rose-300 text-rose-900'
                  : 'bg-white border-amber-200 text-slate-800'
              }`}
            >
              <div className="min-w-0">
                <span className="font-extrabold">{a.branchName}</span>
                <span className="text-slate-500"> — </span>
                <span className="font-semibold truncate">{a.name}</span>
              </div>
              <span
                className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold font-mono tabular-nums ${
                  isOut ? 'bg-rose-600 text-white' : 'bg-amber-200 text-amber-900'
                }`}
              >
                {isOut ? 'OUT (0)' : `${a.qty} left`}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
