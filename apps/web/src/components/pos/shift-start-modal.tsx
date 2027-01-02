'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Banknote,
  Coins,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Calculator,
} from 'lucide-react';
import { shiftsApi, type CashierShiftDto } from '../../lib/api-client';
import { supabase } from '../../lib/supabase';

interface ShiftStartModalProps {
  isOpen: boolean;
  activeShift: CashierShiftDto | null;
  branchName: string;
  cashierName: string;
  onConfirmSuccess: (confirmedOpeningFloat: number) => void;
  isOwner?: boolean;
  phone?: boolean;
}

const SRI_LANKA_DENOMINATIONS = [
  { value: 5000, label: 'Rs. 5,000 Note' },
  { value: 2000, label: 'Rs. 2,000 Note' },
  { value: 1000, label: 'Rs. 1,000 Note' },
  { value: 500, label: 'Rs. 500 Note' },
  { value: 100, label: 'Rs. 100 Note' },
  { value: 50, label: 'Rs. 50 Note' },
  { value: 20, label: 'Rs. 20 Note' },
  { value: 10, label: 'Coins (Rs. 10, 5, 2, 1 Total)' },
];

const PHONE_DENOMINATIONS = [...SRI_LANKA_DENOMINATIONS.slice(0, 7), ...[10, 5, 2, 1].map(value => ({value, label: "Rs. " + value + " coin"}))];

export function ShiftStartModal({
  isOpen,
  activeShift,
  branchName,
  cashierName,
  onConfirmSuccess,
  isOwner,
  phone = false,
}: ShiftStartModalProps) {
  const [countedCashInput, setCountedCashInput] = useState<string>('');
  const [showDenomCounter, setShowDenomCounter] = useState<boolean>(false);
  const [denomCounts, setDenomCounts] = useState<Record<number, number>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when modal opens and ensure cross-date closing_float carry-forward prefill
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    let isCancelled = false;
    const prefillFloat = activeShift?.openingFloat ? Number(activeShift.openingFloat) : 0;
    if (phone) {
      setCountedCashInput('');
    } else if (prefillFloat > 0) {
      setCountedCashInput(prefillFloat.toString());
    } else if (activeShift?.branchId) {
      // Cross-date carry-forward: fetch the branch's most recently closed shift ordered by ended_at DESC NULLS LAST, created_at DESC LIMIT 1
      (async () => {
        try {
          const { data: prev } = await supabase
            .from('cashier_shifts')
            .select('closing_float, closing_drawer_float, counted_remaining_drawer_cash')
            .eq('branch_id', activeShift.branchId)
            .eq('status', 'closed')
            .order('ended_at', { ascending: false, nullsFirst: false })
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (!isCancelled && prev) {
            const carry = Number(
              prev.closing_float ?? prev.counted_remaining_drawer_cash ?? prev.closing_drawer_float ?? 0
            );
            if (carry > 0) {
              setCountedCashInput(carry.toString());
            }
          }
        } catch { }
      })();
    } else {
      setCountedCashInput('');
    }
    setDenomCounts({});
    setShowDenomCounter(false);
    setErrorMsg(null);
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 150);
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, activeShift?.id, activeShift?.branchId, activeShift?.openingFloat]);

  const denominations = phone ? PHONE_DENOMINATIONS : SRI_LANKA_DENOMINATIONS;

  const denomSum = useMemo(() => {
    return denominations.reduce((acc, d) => {
      const count = denomCounts[d.value] || 0;
      return acc + (d.value * count);
    }, 0);
  }, [denomCounts, denominations]);

  const handleDenomChange = (val: number, countStr: string) => {
    const count = parseInt(countStr, 10) || 0;
    const nextCounts = { ...denomCounts, [val]: Math.max(0, count) };
    setDenomCounts(nextCounts);

    const newTotal = denominations.reduce((acc, d) => {
      const c = nextCounts[d.value] || 0;
      return acc + (d.value * c);
    }, 0);

    setCountedCashInput(newTotal > 0 ? newTotal.toString() : '');
  };

  const parsedCash = parseFloat(countedCashInput);
  const isValidAmount = countedCashInput.trim() !== '' && !isNaN(parsedCash) && parsedCash >= 0;

  const handleConfirm = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isValidAmount || !activeShift?.id || isSubmitting) return;

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const breakdown: Record<string, number> = {};
      Object.entries(denomCounts).forEach(([k, v]) => {
        if (v > 0) breakdown[k] = v;
      });

      const res = await shiftsApi.confirmShiftOpeningCount(
        activeShift.id,
        parsedCash,
        Object.keys(breakdown).length > 0 ? breakdown : undefined,
        activeShift.branchId
      );

      if (res.success) {
        onConfirmSuccess(parsedCash);
      } else {
        setErrorMsg(res.error?.message || 'Failed to confirm opening float. Please try again.');
      }
    } catch (err: any) {
      console.error('[ShiftStartModal] Confirmation failed:', err);
      setErrorMsg(err.message || 'An unexpected error occurred. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen || !activeShift || isOwner) return null;

  if (phone) {
    const money = (v: number) => v.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (
      <div data-testid="phone-shift-start" role="dialog" aria-modal="true" aria-labelledby="phone-shift-start-title"
        className="fixed inset-x-0 top-0 z-[100] flex h-[100dvh] flex-col overflow-hidden bg-[#f5f4fa] text-[#211c42]">
        <header className="shrink-0 bg-[#191637] px-4 pb-4 pt-[max(1rem,env(safe-area-inset-top))] text-white">
          <div className="mx-auto max-w-xl">
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-100">{branchName || 'Branch terminal'}</p>
            <h2 id="phone-shift-start-title" className="mt-1 text-2xl font-extrabold">Start shift</h2>
            <p className="mt-1 text-xs text-indigo-100">{cashierName}</p>
          </div>
        </header>
        <form onSubmit={handleConfirm} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto max-w-xl space-y-3 px-4 py-4">
              <p className="text-sm text-slate-600">Count what’s physically in the drawer before you start selling. Enter zero if it’s empty.</p>
              <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-[#e6e4f0]">
                <label className="grid gap-1.5 text-sm font-bold">Opening cash counted (LKR)
                  <input type="number" inputMode="decimal" step="0.01" min="0" placeholder="0.00" value={countedCashInput} disabled={isSubmitting}
                    onChange={e => { setCountedCashInput(e.target.value); setDenomCounts({}); }}
                    className="h-14 min-w-0 rounded-xl border border-[#dedbeb] bg-[#f7f6fc] px-3 text-2xl font-extrabold tabular-nums outline-indigo-600" />
                </label>
                {Number(activeShift.openingFloat) > 0 && (
                  <p className="text-xs text-slate-600">Previous shift left <strong>LKR {money(Number(activeShift.openingFloat))}</strong>. Verify it against the physical count.</p>
                )}
              </div>
              <section className="overflow-hidden rounded-2xl bg-white ring-1 ring-[#e6e4f0]">
                <button type="button" onClick={() => setShowDenomCounter(v => !v)} aria-expanded={showDenomCounter} aria-controls="phone-open-cash-counter"
                  className="flex min-h-14 w-full items-center gap-2 px-4 text-left text-sm font-bold">
                  <Calculator className="size-5 text-indigo-700" aria-hidden="true" /><span className="flex-1">Count by denomination</span>
                  {showDenomCounter ? <ChevronUp className="size-4" aria-hidden="true" /> : <ChevronDown className="size-4" aria-hidden="true" />}
                </button>
                {showDenomCounter && (
                  <div id="phone-open-cash-counter" className="divide-y divide-slate-100 px-4">
                    {denominations.map(d => (
                      <label key={d.value} className="grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-3 py-2 text-sm font-semibold">
                        <span>{d.label}</span>
                        <input type="number" inputMode="numeric" min="0" step="1" placeholder="0" disabled={isSubmitting} value={denomCounts[d.value] || ''}
                          onChange={e => handleDenomChange(d.value,e.target.value)}
                          className="h-12 w-full min-w-0 rounded-xl border border-[#dedbeb] bg-[#f7f6fc] px-2 text-center text-base outline-indigo-600" />
                      </label>
                    ))}
                  </div>
                )}
              </section>
              {errorMsg && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-800">{errorMsg}</p>}
            </div>
          </div>
          <footer className="shrink-0 border-t border-[#e6e4f0] bg-white px-4 pt-2 pb-[max(.625rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto max-w-xl">
              <button type="submit" disabled={!isValidAmount || isSubmitting} className="min-h-12 w-full rounded-2xl bg-[#3b2b96] px-4 text-sm font-bold text-white active:bg-[#2e207c] disabled:opacity-45">
                {isSubmitting ? 'Opening your shift…' : 'Confirm count and start selling'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shift-start-modal-title"
    >
      <div
        className="w-full max-w-xl bg-white border border-slate-200/90 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)] animate-scaleUp text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header (No close button - strictly non-dismissible) */}
        <div className="px-6 py-5 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between border-b border-indigo-900/40">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 flex items-center justify-center shadow-inner">
              <Banknote className="w-6 h-6 text-indigo-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 id="shift-start-modal-title" className="text-base font-bold text-white tracking-tight">
                  Start Shift for {cashierName} — Opening Drawer Cash Count
                </h3>
              </div>
              <div className="flex items-center gap-2 text-xs text-indigo-200/80 mt-0.5">
                <span className="font-semibold">{branchName || 'Branch Terminal'}</span>
                <span>•</span>
                <span>Cashier: <strong className="text-white font-medium">{cashierName}</strong></span>
              </div>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
            Mandatory Count
          </span>
        </div>

        {/* Content Area */}
        <form onSubmit={handleConfirm} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-6 space-y-5">
          {/* Security Notice Pill */}
          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-indigo-50/80 border border-indigo-100 text-indigo-950 text-xs">
            <ShieldCheck className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-indigo-950">Blind Cash Verification Policy</div>
              <p className="text-indigo-800/90 mt-0.5 leading-relaxed">
                Please physically count all notes and coins in the cash drawer before starting POS operations. Enter the exact total below to initialize your shift session.
              </p>
            </div>
          </div>

          {/* Carried Forward Opening Float Banner */}
          {Number(activeShift?.openingFloat || 0) > 0 && (
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 flex items-center justify-center font-bold text-emerald-700 shrink-0">
                  <Banknote className="w-4 h-4" />
                </div>
                <div>
                  <span className="font-bold text-slate-800 block">
                    Carried Forward from Previous Shift
                  </span>
                  <span className="text-[11px] text-emerald-700">
                    Previous shift closing drawer float was verified at this amount
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="font-mono text-base font-black text-emerald-800 tabular-nums block">
                  LKR {Number(activeShift.openingFloat).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">
                  Auto-Carried Float
                </span>
              </div>
            </div>
          )}

          {/* Primary Numeric Input */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
              Physical Cash Counted in Drawer (LKR) <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                <span className="font-bold text-sm text-slate-400 font-mono">LKR</span>
              </div>
              <input
                ref={inputRef}
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={countedCashInput}
                onChange={(e) => setCountedCashInput(e.target.value)}
                disabled={isSubmitting}
                className="w-full h-14 pl-16 pr-4 text-2xl font-black font-mono text-slate-900 bg-white border-2 border-slate-300 rounded-xl focus:border-indigo-600 focus:ring-4 focus:ring-indigo-500/15 focus:outline-none transition-all placeholder:text-slate-300 tabular-nums shadow-sm"
              />
            </div>
            <p className="text-xs text-slate-500 flex items-center justify-between">
              <span>Count physical cash in the drawer at shift commencement and enter exact total.</span>
              <span className="text-[11px] text-slate-400">Accepts 0.00 if drawer starts empty</span>
            </p>
          </div>

          {/* Collapsible Quick Note & Coin Counter */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/60 transition-all">
            <button
              type="button"
              onClick={() => setShowDenomCounter(!showDenomCounter)}
              className="w-full px-4 py-3 flex items-center justify-between text-left text-xs font-bold text-slate-700 hover:bg-slate-100/80 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-indigo-600" />
                <span>Quick Note & Coin Counter (Optional Breakdown)</span>
                {denomSum > 0 && (
                  <span className="ml-1 px-2 py-0.5 text-[10px] font-mono font-bold bg-indigo-100 text-indigo-800 rounded-md">
                    Total: LKR {denomSum.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 text-slate-400">
                <span className="text-[11px] font-normal">{showDenomCounter ? 'Collapse' : 'Expand'}</span>
                {showDenomCounter ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </button>

            {showDenomCounter && (
              <div className="p-4 pt-2 border-t border-slate-200/90 bg-white space-y-3">
                <div className="text-[11px] text-slate-500 flex items-center gap-1.5 pb-1">
                  <Coins className="w-3.5 h-3.5 text-amber-500" />
                  <span>Enter quantity of each bill or coin denomination to auto-populate the counted total:</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {SRI_LANKA_DENOMINATIONS.map((d) => (
                    <div key={d.value} className="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                      <div className="text-[10px] font-bold text-slate-600 truncate" title={d.label}>
                        {d.label}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-400 font-bold font-mono">×</span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          placeholder="0"
                          value={denomCounts[d.value] || ''}
                          onChange={(e) => handleDenomChange(d.value, e.target.value)}
                          disabled={isSubmitting}
                          className="w-full h-8 px-2 text-right font-mono text-xs font-bold bg-white border border-slate-300 rounded focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div className="text-[10px] text-right font-mono text-slate-500 font-semibold truncate">
                        LKR {((denomCounts[d.value] || 0) * d.value).toLocaleString('en-US')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Error Message */}
          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="font-medium leading-relaxed">{errorMsg}</div>
            </div>
          )}

          {/* Action Button */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={!isValidAmount || isSubmitting}
              className={`w-full h-12 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer ${isValidAmount && !isSubmitting
                ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-600/25 hover:shadow-indigo-600/35 active:scale-[0.99]'
                : 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
                }`}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>Verifying & Opening Terminal...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-white" />
                  <span>Confirm Opening Float & Open POS Terminal</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
