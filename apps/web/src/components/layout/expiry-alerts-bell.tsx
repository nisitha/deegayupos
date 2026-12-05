'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import Link from 'next/link';
import { Bell, BellRing, CheckCircle2, AlertTriangle, ExternalLink } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  computeDaysLeft,
  getExpiryStatus,
  type ExpiringBatchItem,
} from '../dashboard/expiring-stock-widget';

const BRANCH_LIST = [
  { id: '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54', name: 'Alawwa', warehouseId: '42f1fe9d-7e44-48eb-8eb0-10a6439b5619' },
  { id: 'fa68e4a0-a515-44c8-a082-5b5590366658', name: 'Dambadeniya', warehouseId: '6e8904dd-b753-434e-a22d-2d8e428f0a02' },
  { id: '197693d6-4247-48df-b614-6fcde9e34f7d', name: 'Giriulla', warehouseId: '5f0f4a53-75d7-411e-be5c-337ff170da50' },
];
const BRANCH_NAME_MAP: Record<string, string> = Object.fromEntries(BRANCH_LIST.map((b) => [b.id, b.name]));
const BRANCH_TO_WAREHOUSE: Record<string, string> = Object.fromEntries(BRANCH_LIST.map((b) => [b.id, b.warehouseId]));

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

interface ExpiryAlertsBellProps {
  userId?: string | null;
  role?: string | null;
  isOwner: boolean;
  activeBranchId?: string | null;
}

export function ExpiryAlertsBell({
  userId,
  role,
  isOwner,
  activeBranchId,
}: ExpiryAlertsBellProps) {
  const [open, setOpen] = useState(false);
  const [alerts, setAlerts] = useState<ExpiringBatchItem[]>([]);
  const [pushStatus, setPushStatus] = useState<'default' | 'granted' | 'denied' | 'unsupported'>('default');
  const [subscribing, setSubscribing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPushStatus('unsupported');
      return;
    }
    setPushStatus(Notification.permission as 'default' | 'granted' | 'denied');

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('[SW] registration note:', err);
      });
    }
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const fetchAlerts = useCallback(async () => {
    try {
      const targetBranchIds = isOwner
        ? BRANCH_LIST.map((b) => b.id)
        : activeBranchId
        ? [activeBranchId]
        : [];
      if (targetBranchIds.length === 0) return;

      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() + 30);

      const { data: grnItems } = await supabase
        .from('goods_received_note_items')
        .select(`
          id,
          product_id,
          batch_number,
          expiry_date,
          goods_received_notes!inner ( branch_id ),
          products ( id, name, sku )
        `)
        .not('expiry_date', 'is', null)
        .lte('expiry_date', cutoffDate.toISOString())
        .in('goods_received_notes.branch_id', targetBranchIds)
        .order('expiry_date', { ascending: true })
        .limit(50);

      if (!grnItems) return;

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

        const remainingQty = stockMap[`${BRANCH_TO_WAREHOUSE[branchId]}:${row.product_id}`] ?? 0;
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
      setAlerts(mapped);
    } catch {
      // ignore silent background refresh errors
    }
  }, [isOwner, activeBranchId]);

  useEffect(() => {
    fetchAlerts();
  }, [fetchAlerts]);

  const handleEnablePush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    setSubscribing(true);
    try {
      const permission = await Notification.requestPermission();
      setPushStatus(permission as 'default' | 'granted' | 'denied');
      if (permission !== 'granted') return;

      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.ready;
        const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
        let endpoint = `local-sw://${userId || 'anon'}`;
        let keys: Record<string, string> = {};

        if (vapidKey) {
          const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidKey) as unknown as BufferSource,
          });
          const json = subscription.toJSON();
          endpoint = json.endpoint || endpoint;
          keys = (json.keys as Record<string, string>) || {};
        }

        await supabase.from('push_subscriptions').upsert(
          {
            user_id: userId || 'anonymous',
            role: role || (isOwner ? 'OWNER' : 'CASHIER'),
            branch_id: isOwner ? null : activeBranchId || null,
            endpoint,
            keys,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'endpoint' }
        );
      }
    } catch (err) {
      console.warn('[Push] subscription note:', err);
    } finally {
      setSubscribing(false);
    }
  };

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="relative h-8 w-8 rounded-lg border border-slate-200/80 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600 hover:text-slate-900 transition-colors shrink-0 cursor-pointer"
        title="Expiry Alerts"
      >
        <Bell className="w-4 h-4" />
        {alerts.length > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
            {alerts.length > 99 ? '99+' : alerts.length}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-slate-200 shadow-xl z-50 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <span className="text-xs font-bold text-slate-900">
                Expiry Alerts ({alerts.length})
              </span>
            </div>

            {pushStatus !== 'granted' && pushStatus !== 'unsupported' ? (
              <button
                type="button"
                onClick={handleEnablePush}
                disabled={subscribing}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#005BD3] hover:bg-[#004BB0] text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
              >
                <BellRing className="w-3 h-3" />
                <span>{subscribing ? 'Enabling...' : 'Enable Expiry Push Alerts'}</span>
              </button>
            ) : pushStatus === 'granted' ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                <CheckCircle2 className="w-3 h-3" />
                Push Active
              </span>
            ) : null}
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
            {alerts.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400">
                No batches expiring within 30 days.
              </div>
            ) : (
              alerts.slice(0, 15).map((item) => (
                <Link
                  key={item.id}
                  href="/dashboard/#expiring-stock-widget"
                  onClick={() => setOpen(false)}
                  className="block px-3.5 py-2.5 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {item.productName}
                      </p>
                      <p className="text-[10px] text-slate-500 font-mono">
                        {isOwner ? `${item.branchName} • ` : ''}
                        Qty: {item.remainingQty} • Exp: {item.expiryDate}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 text-[10px] font-bold rounded-full border ${
                        item.status === 'EXPIRED'
                          ? 'bg-rose-100 text-rose-700 border-rose-200'
                          : item.status === 'CRITICAL'
                          ? 'bg-amber-100 text-amber-800 border-amber-200'
                          : 'bg-yellow-100 text-yellow-800 border-yellow-200'
                      }`}
                    >
                      {item.daysLeft < 0 ? 'Expired' : `${item.daysLeft}d`}
                    </span>
                  </div>
                </Link>
              ))
            )}
          </div>

          <div className="px-3.5 py-2 border-t border-slate-100 bg-slate-50/60 flex justify-end">
            <Link
              href="/dashboard/#expiring-stock-widget"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#005BD3] hover:underline"
            >
              <span>View All Expiring Stock</span>
              <ExternalLink className="w-3 h-3" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
