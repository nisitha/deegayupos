'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  ChevronDown,
  X,
  BarChart3,
  Building2,
  ChevronRight,
  CreditCard,
  PackageCheck,
  ReceiptText,
  RefreshCw,
  ShoppingBag,
  Store,
  UserRoundCheck,
} from 'lucide-react';

const QUICK_PERIODS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7days', label: 'Last 7 days' },
] as const;

type QuickPeriod = (typeof QUICK_PERIODS)[number]['id'];
type LoadStatus = 'loading' | 'unavailable' | 'ready';

interface OverviewProps {
  branches: ReadonlyArray<{ id: string; name: string }>;
  branch: string;
  branchLabel: string;
  onBranchChange: (branch: string) => void;
  period: string;
  periodLabel: string;
  onPeriodChange: (period: QuickPeriod) => void;
  hasDetailsFilters: boolean;
  salesStatus: LoadStatus;
  salesTotal: string;
  hasSales: boolean;
  billCount: number;
  profit: string | null;
  stockStatus: LoadStatus;
  lowStockCount: number | null;
  checkStatus: LoadStatus;
  dueChequeCount: number;
  pendingAccessCount: number;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenDetails: (section?: 'cheques' | 'access') => void;
}

const ICON_ACTIONS = [
  { label: 'Open POS', href: '/dashboard/pos', icon: Store, color: 'bg-indigo-100 text-indigo-700' },
  { label: 'Sales & receipts', href: '/dashboard/orders', icon: ReceiptText, color: 'bg-sky-100 text-sky-800' },
  { label: 'Purchases', href: '/dashboard/purchases', icon: ShoppingBag, color: 'bg-emerald-100 text-emerald-800' },
] as const;

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';
const alertRow = 'flex min-h-16 w-full items-center gap-3 border-b border-slate-100 px-3 py-3 text-left last:border-0 active:bg-slate-50 ' + focusRing;

export function MobileOwnerOverview(props: OverviewProps) {
  const filterSheet = useRef<HTMLDialogElement>(null);
  const [attention, setAttention] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const statusTrigger = useRef<HTMLButtonElement>(null);
  const showAttention = () => {
    setAttention(true);
    requestAnimationFrame(() => heading.current?.focus());
  };
  const returnHome = () => {
    setAttention(false);
    requestAnimationFrame(() => statusTrigger.current?.focus());
  };
  const stockText = props.stockStatus === 'loading' ? 'Checking stock…'
    : props.stockStatus === 'unavailable' ? 'Stock status unavailable'
    : props.lowStockCount === null ? 'No stock records for this branch'
    : props.lowStockCount > 0 ? props.lowStockCount + ' items at or below their stock threshold'
    : 'No low-stock warnings';
  const chequeText = props.checkStatus === 'loading' ? 'Checking cheque dates…'
    : props.checkStatus === 'unavailable' ? 'Cheque status unavailable'
    : props.dueChequeCount > 0 ? props.dueChequeCount + ' due today or overdue' : 'None due today or overdue';
  const notifications = (props.stockStatus === 'ready' ? props.lowStockCount ?? 0 : 0)
    + (props.checkStatus === 'ready' ? props.dueChequeCount : 0) + props.pendingAccessCount;
  const notificationsLabel = notifications === 1 ? '1 item' : notifications + ' items';

  return (
    <div data-testid="owner-mobile-overview" className="min-w-0 bg-[#F6F5FC] text-[#181634]">
      <div className="relative overflow-hidden bg-[#191637] text-white">
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-20 size-64 rounded-full bg-indigo-500/20" />
        <div className="relative mx-auto w-full max-w-lg px-4 pb-5 pt-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#b7a8ff] text-[#251b52]"><Store className="size-[18px]" aria-hidden="true" /></span>
              <span className="truncate text-sm font-bold">Deegayu POS</span>
            </div>
            <div className="flex items-center gap-1">
              <button ref={statusTrigger} type="button" onClick={attention ? returnHome : showAttention}
                aria-label={attention ? 'Back to home' : 'Needs attention' + (notifications ? ': ' + notificationsLabel : '')}
                className={'relative grid size-11 place-items-center rounded-2xl bg-white/10 active:bg-white/20 ' + focusRing}>
                {attention ? <ArrowLeft className="size-5" aria-hidden="true" /> : <Bell className="size-5" aria-hidden="true" />}
                {!attention && notifications > 0 && <span aria-hidden="true" className="absolute right-2.5 top-2.5 size-2 rounded-full bg-amber-300 ring-2 ring-[#191637]" />}
              </button>
              <button type="button" onClick={props.onRefresh} disabled={props.refreshing} aria-label="Refresh overview"
                className={'grid size-11 place-items-center rounded-2xl bg-white/10 disabled:opacity-50 ' + focusRing}>
                <RefreshCw aria-hidden="true" className={'size-[18px] ' + (props.refreshing ? 'motion-safe:animate-spin' : '')} />
              </button>
            </div>
          </div>

          <h1 id="owner-mobile-heading" ref={heading} tabIndex={-1} className="mt-5 text-3xl font-extrabold leading-tight tracking-tight focus:outline-none">
            {attention ? 'Needs attention' : 'Business home'}
          </h1>
          {attention ? (
            <p className="mt-2 text-sm text-indigo-100">Alerts for {props.branchLabel.toLowerCase()}.</p>
          ) : (
            <button type="button" aria-haspopup="dialog" aria-label="Change branch and period"
              onClick={() => filterSheet.current?.showModal()}
              className={'mt-3 flex min-h-11 max-w-full items-center gap-2 rounded-full bg-white/10 px-3 text-left text-sm font-semibold text-indigo-50 active:bg-white/20 ' + focusRing}>
              <Building2 className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate">{props.branchLabel} · {props.periodLabel}</span>
              <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
            </button>
          )}

          {!attention && (
            <div role="status" aria-live="polite" aria-atomic="true" className="mt-5">
              <p className="text-sm font-medium text-indigo-100">Gross sales</p>
              {props.salesStatus === 'loading' ? (
                <p className="mt-2 text-lg font-semibold">Loading sales…</p>
              ) : props.salesStatus === 'unavailable' ? (
                <div className="mt-2 flex flex-wrap items-center gap-x-3">
                  <p className="text-sm font-semibold">Sales data is unavailable.</p>
                  <button type="button" onClick={props.onRefresh} disabled={props.refreshing} className="min-h-11 px-2 text-sm font-bold underline">Try again</button>
                </div>
              ) : (
                <>
                  <p data-testid="owner-mobile-sales-total" className="mt-1 break-words text-[clamp(1.75rem,8.8vw,2.7rem)] font-extrabold leading-tight tracking-tight tabular-nums">
                    {props.salesTotal}
                  </p>
                  {!props.hasSales && <p className="mt-1 text-xs text-indigo-100">No sales were recorded in this period.</p>}
                  <dl className="mt-3 grid grid-cols-[1fr_1.3fr] gap-3 border-t border-white/15 pt-3">
                    <div>
                      <dt className="text-xs text-indigo-100">POS bills</dt>
                      <dd className="mt-0.5 text-lg font-bold tabular-nums">{props.billCount.toLocaleString('en-LK')}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs text-indigo-100">Profit after product costs</dt>
                      <dd className="mt-0.5 text-lg font-bold tabular-nums [overflow-wrap:anywhere]">{props.profit ?? 'Unavailable'}</dd>
                    </div>
                  </dl>
                </>
              )}
              {props.hasDetailsFilters && <p className="mt-3 text-xs text-indigo-100">Extra filters from Detailed analytics are still applied.</p>}
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto w-full max-w-lg space-y-4 px-4 pb-5 pt-4">
        {attention ? (
          <section aria-label="Attention items" className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
            {props.pendingAccessCount > 0 && (
              <button type="button" onClick={() => props.onOpenDetails('access')} className={alertRow}>
                <UserRoundCheck className="size-5 shrink-0 text-indigo-700" aria-hidden="true" />
                <span className="min-w-0 flex-1"><span className="block text-sm font-bold">Branch access requests</span>
                  <span className="block text-xs text-slate-600">{props.pendingAccessCount} awaiting approval across all branches</span></span>
                <ChevronRight className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
              </button>
            )}
            <Link href="/dashboard/alerts" prefetch={false} className={alertRow}>
              <PackageCheck className="size-5 shrink-0 text-amber-700" aria-hidden="true" />
              <span className="min-w-0 flex-1"><span className="block text-sm font-bold">Stock alerts</span>
                <span className="block text-xs text-slate-600">{stockText}</span></span>
              <ChevronRight className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
            </Link>
            <button type="button" onClick={() => props.onOpenDetails('cheques')} className={alertRow}>
              <CreditCard className="size-5 shrink-0 text-sky-700" aria-hidden="true" />
              <span className="min-w-0 flex-1"><span className="block text-sm font-bold">Supplier cheques</span>
                <span className="block text-xs text-slate-600">{chequeText}</span></span>
              <ChevronRight className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
            </button>
          </section>
        ) : (
          <>
            <section aria-label="Quick actions" className="grid grid-cols-3 gap-2">
              {ICON_ACTIONS.map(({ label, href, icon: Icon, color }) => (
                <Link key={href} href={href} prefetch={false}
                  className={'flex min-h-20 min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl bg-white px-1 py-2 text-center text-xs font-bold shadow-sm ring-1 ring-slate-200/70 active:bg-indigo-50 ' + focusRing}>
                  <span className={'grid size-9 place-items-center rounded-xl ' + color}><Icon className="size-[18px]" aria-hidden="true" /></span>
                  {label}
                </Link>
              ))}
            </section>
            <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
              <button type="button" onClick={showAttention} className={alertRow}>
                <Bell className="size-5 shrink-0 text-amber-700" aria-hidden="true" />
                <span className="min-w-0 flex-1"><span className="block text-sm font-bold">Needs attention</span>
                  <span className="block text-xs text-slate-600">{notifications ? notificationsLabel : 'Stock, cheques and access requests'}</span></span>
                <ChevronRight className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
              </button>
              <button type="button" data-testid="owner-open-analytics" onClick={() => props.onOpenDetails()} className={alertRow}>
                <BarChart3 className="size-5 shrink-0 text-indigo-700" aria-hidden="true" />
                <span className="min-w-0 flex-1"><span className="block text-sm font-bold">Detailed analytics</span>
                  <span className="block text-xs text-slate-600">Reports, custom dates and filters</span></span>
                <ArrowRight className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </div>

      <dialog ref={filterSheet} aria-labelledby="owner-filter-title" onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientY < bounds.top || event.clientX < bounds.left || event.clientX > bounds.right) event.currentTarget.close();
      }} className="fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 max-h-[88dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-[#181634] shadow-2xl backdrop:bg-slate-950/55">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="owner-filter-title" className="text-lg font-extrabold">Branch and period</h2>
          <button type="button" aria-label="Close filters" onClick={() => filterSheet.current?.close()} className="grid size-11 place-items-center rounded-2xl bg-slate-100"><X className="size-5" aria-hidden="true" /></button>
        </div>
        <div role="group" aria-label="Branch" className="grid grid-cols-2 gap-2">
          {props.branches.map(({ id, name }) => (
            <button key={id} type="button" aria-pressed={props.branch === id} onClick={() => props.onBranchChange(id)}
              className={'min-h-11 rounded-xl px-1.5 py-2 text-sm font-bold ' + focusRing + (props.branch === id ? ' bg-indigo-100 text-indigo-900' : ' bg-slate-100 text-slate-800')}>{name}</button>
          ))}
        </div>
        <div role="group" aria-label="Sales period" className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
          {QUICK_PERIODS.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={props.period === id} onClick={() => props.onPeriodChange(id)}
              className={'min-h-11 rounded-lg px-1 text-xs font-bold ' + focusRing + (props.period === id ? ' bg-white text-indigo-900 shadow-sm' : ' text-slate-700')}>{label}</button>
          ))}
        </div>
        <button type="button" onClick={() => filterSheet.current?.close()} className="mt-4 min-h-12 w-full rounded-2xl bg-[#38259b] px-4 font-bold text-white">Done</button>
      </dialog>
    </div>
  );
}
