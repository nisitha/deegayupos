'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { X, PackagePlus, AlertCircle, Loader2, CheckCircle2 } from 'lucide-react';
import { CashierShiftDto, shiftsApi, sortSpecialStockItems } from '../../lib/api-client';
import { supabase } from '../../lib/supabase';

interface ModakaItemRow {
  productId: string;
  productName: string;
  openingQty: number;
  currentInQty: number;
  appliedRate: number;
  branchStock: number;
}

interface ModakaStockInModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeShift: CashierShiftDto | null;
  branchId?: string | null;
  cashierId?: string | null;
  cashierName?: string | null;
  isSavingSpecialStockIn?: boolean;
  onSavingChange?: (isSaving: boolean) => void;
  onSuccess: () => void;
}

export function ModakaStockInModal({
  isOpen,
  onClose,
  activeShift,
  branchId,
  cashierId,
  cashierName,
  isSavingSpecialStockIn: externalIsSaving,
  onSavingChange,
  onSuccess,
}: ModakaStockInModalProps) {
  const [items, setItems] = useState<ModakaItemRow[]>([]);
  const [inQuantities, setInQuantities] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [internalIsSaving, setInternalIsSaving] = useState(false);
  const isSavingSpecialStockInRef = useRef(false);
  const isSavingSpecialStockIn = externalIsSaving ?? internalIsSaving;
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resolvedShiftId, setResolvedShiftId] = useState<string | null>(null);

  const setSavingState = useCallback((saving: boolean) => {
    isSavingSpecialStockInRef.current = saving;
    setInternalIsSaving(saving);
    onSavingChange?.(saving);
  }, [onSavingChange]);

  // Load items on modal open
  const loadModalData = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    setInQuantities({});

    try {
      const effectiveBranchId =
        branchId ||
        (typeof window !== 'undefined' ? localStorage.getItem('pixelcraft_selected_branch') : null);
      const effectiveCashierId =
        cashierId ||
        (typeof window !== 'undefined' ? localStorage.getItem('pixelcraft_cashier_id') : null);

      // Query live branch stock levels
      const stockMap = new Map<string, number>();
      if (effectiveBranchId) {
        try {
          const { data: stockLevels } = await supabase
            .from('stock_levels')
            .select('product_id, quantity_on_hand')
            .eq('branch_id', effectiveBranchId);
          (stockLevels || []).forEach((sl: any) => {
            stockMap.set(sl.product_id, Number(sl.quantity_on_hand || 0));
          });
        } catch (e) {
          console.warn('[ModakaStockInModal] stock_levels query error:', e);
        }
      }

      // 1. If activeShift with entries is passed, use it directly
      if (activeShift && activeShift.modakaEntries && activeShift.modakaEntries.length > 0) {
        setResolvedShiftId(activeShift.id);
        setItems(
          sortSpecialStockItems(
            activeShift.modakaEntries.map((e) => {
              const bStock = stockMap.get(e.productId) || 0;
              const open = Number(e.openingQty || 0) === 0 ? bStock : Number(e.openingQty || 0);
              return {
                productId: e.productId,
                productName: e.productName || 'Special Item',
                productSku: e.productSku || '',
                openingQty: open,
                currentInQty: Number(e.inQty || 0),
                appliedRate: Number(e.appliedRate || 250),
                branchStock: bStock,
              };
            })
          )
        );
        setIsLoading(false);
        return;
      }

      // 2. If activeShift is missing, resolve or open shift via API
      if (effectiveBranchId && effectiveCashierId) {
        const shiftRes = await shiftsApi.getOrCreateActiveShift(
          effectiveBranchId,
          effectiveCashierId,
          cashierName || undefined
        );
        if (shiftRes.success && shiftRes.data) {
          setResolvedShiftId(shiftRes.data.id);
          const entries = shiftRes.data.modakaEntries || [];
          if (entries.length > 0) {
            setItems(
              sortSpecialStockItems(
                entries.map((e) => {
                  const bStock = stockMap.get(e.productId) || 0;
                  const open = Number(e.openingQty || 0) === 0 ? bStock : Number(e.openingQty || 0);
                  return {
                    productId: e.productId,
                    productName: e.productName || 'Special Item',
                    productSku: e.productSku || '',
                    openingQty: open,
                    currentInQty: Number(e.inQty || 0),
                    appliedRate: Number(e.appliedRate || 250),
                    branchStock: bStock,
                  };
                })
              )
            );
            setIsLoading(false);
            return;
          }
        }
      }

      // 3. Fallback to active Modaka configs directly from database
      const configsRes = await shiftsApi.getModakaConfigs();
      if (configsRes.success && configsRes.data) {
        const activeConfigs = configsRes.data.filter((c) => c.isActive);
        setItems(
          sortSpecialStockItems(
            activeConfigs.map((c) => {
              const bStock = stockMap.get(c.productId) || 0;
              return {
                productId: c.productId,
                productName: c.productName,
                productSku: c.productSku || '',
                openingQty: bStock,
                currentInQty: 0,
                appliedRate: c.customRate,
                branchStock: bStock,
              };
            })
          )
        );
      }
    } catch (err: any) {
      console.warn('[ModakaStockInModal] load error:', err);
      setErrorMessage('Could not load special items. Please try again.');
    } finally {
      setIsLoading(false);
    }
  }, [activeShift, branchId, cashierId, cashierName]);

  useEffect(() => {
    if (isOpen) {
      loadModalData();
    } else {
      setSavingState(false);
    }
  }, [isOpen, loadModalData, setSavingState]);

  // NEVER silently return null if !activeShift — only return null if !isOpen
  if (!isOpen) return null;

  const handleQtyChange = (productId: string, val: string) => {
    const clean = val.replace(/[^0-9]/g, '');
    setInQuantities((prev) => ({ ...prev, [productId]: clean }));
  };

  const totalInQty = Object.values(inQuantities).reduce(
    (acc, v) => acc + (parseInt(v, 10) || 0) * 25,
    0
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // STRICT SYNCHRONOUS SUBMISSION GUARD:
    // Block immediate re-entry before React state re-renders
    if (isSavingSpecialStockInRef.current || isSavingSpecialStockIn || internalIsSaving) {
      return;
    }

    if (totalInQty <= 0) {
      setErrorMessage('Please enter at least one quantity to add to incoming stock.');
      return;
    }

    // Instantly lock ref & state
    setSavingState(true);
    setErrorMessage(null);

    try {
      let targetShiftId = resolvedShiftId || activeShift?.id;

      // Self-heal: If shiftId is still missing, resolve it now
      if (!targetShiftId) {
        const effectiveBranchId = branchId || (typeof window !== 'undefined' ? localStorage.getItem('pixelcraft_selected_branch') : null);
        const effectiveCashierId = cashierId || (typeof window !== 'undefined' ? localStorage.getItem('pixelcraft_cashier_id') : null);

        if (effectiveBranchId && effectiveCashierId) {
          const shiftRes = await shiftsApi.getOrCreateActiveShift(
            effectiveBranchId,
            effectiveCashierId,
            cashierName || undefined
          );
          if (shiftRes.success && shiftRes.data) {
            targetShiftId = shiftRes.data.id;
            setResolvedShiftId(targetShiftId);
          }
        }
      }

      if (!targetShiftId) {
        setErrorMessage('Cannot save: Active branch or shift session not found. Please re-select branch.');
        setSavingState(false);
        return;
      }

      const updates = Object.entries(inQuantities)
        .map(([productId, qtyStr]) => ({
          productId,
          inQty: Math.max(0, parseInt(qtyStr, 10) || 0) * 25,
        }))
        .filter((u) => u.inQty > 0);

      const res = await shiftsApi.recordModakaStockIn(targetShiftId, updates);

      if (res.success) {
        onSuccess();
        onClose();
      } else {
        setSavingState(false);
        setErrorMessage(res.error?.message || 'Failed to record incoming special stock.');
      }
    } catch (err: any) {
      setSavingState(false);
      setErrorMessage(err.message || 'An unexpected error occurred while saving.');
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-5 bg-slate-900/70 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-100 overflow-hidden flex flex-col h-[100dvh] sm:h-auto sm:max-h-[90vh]">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 bg-gradient-to-r from-rose-500 via-pink-600 to-orange-500 text-white flex items-center justify-between shrink-0 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center font-bold text-white shadow-inner shrink-0">
              <PackagePlus className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-black tracking-tight">
                  Special Stock In (B)
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-white/20 text-white border border-white/20">
                  {activeShift ? (activeShift.cashierName ? `Cashier: ${activeShift.cashierName}` : 'Active Shift') : 'Active Shift'}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-rose-100 font-medium">
                Record incoming Special Stock received during shift
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 sm:w-8 sm:h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-5 h-5 sm:w-4 sm:h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
            {errorMessage && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {isLoading ? (
              <div className="py-16 text-center space-y-3">
                <Loader2 className="w-8 h-8 animate-spin text-rose-600 mx-auto" />
                <p className="text-xs font-bold text-slate-600">Loading Special Items...</p>
              </div>
            ) : items.length === 0 ? (
              <div className="py-12 text-center space-y-2 bg-slate-50 rounded-2xl border border-slate-200">
                <p className="text-xs font-bold text-slate-700">No active special items configured</p>
                <p className="text-[11px] text-slate-400">Configure special items in Admin Finance Ledger</p>
              </div>
            ) : (
              <div className="border border-slate-200 rounded-2xl overflow-x-auto shadow-2xs">
                <table className="w-full min-w-[500px] text-xs text-left">
                  <thead className="bg-slate-100/90 text-slate-700 uppercase font-bold text-[10px] tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-2.5 w-8 text-center">#</th>
                      <th className="py-2.5 px-3 sticky left-0 bg-slate-100 z-10 shadow-[1px_0_3px_rgba(0,0,0,0.05)]">Special Item</th>
                      <th className="py-2.5 px-2 text-center w-24 bg-slate-50 text-slate-700 font-bold">Branch Stock</th>
                      <th className="py-2.5 px-2 text-center w-24">Opening (A)</th>
                      <th className="py-2.5 px-3 text-center w-28 bg-rose-100/70 text-rose-950 font-black">
                        Add In (B)
                      </th>
                      <th className="py-2.5 px-2 text-center w-24">Balance (C)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item, idx) => {
                      const enteringPacks = parseInt(inQuantities[item.productId] || '0', 10) || 0;
                      const enteringUnits = Math.max(0, enteringPacks) * 25;
                      const totalIn = item.currentInQty + enteringUnits;
                      const newTotalAvail = item.openingQty + totalIn;

                      return (
                        <tr key={item.productId} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-2.5 text-center font-bold text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-3 sticky left-0 bg-white z-10 shadow-[1px_0_3px_rgba(0,0,0,0.05)]">
                            <p className="font-bold text-slate-900 text-xs">{item.productName}</p>
                            {item.currentInQty > 0 && (
                              <span className="text-[10px] text-amber-600 font-mono font-medium block">
                                In today: {item.currentInQty}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-2 text-center font-mono font-bold text-slate-700 bg-slate-50/60">
                            {item.branchStock}
                          </td>
                          <td className="py-3 px-2 text-center font-mono font-bold text-slate-600">
                            {item.openingQty}
                          </td>
                          <td className="py-2.5 px-3 text-center bg-rose-50/40">
                            <input
                              type="text"
                              inputMode="numeric"
                              placeholder="0"
                              value={inQuantities[item.productId] || ''}
                              onChange={(e) => handleQtyChange(item.productId, e.target.value)}
                              className="w-16 sm:w-20 h-10 px-2 text-center font-bold font-mono text-base sm:text-sm bg-white border border-rose-300 rounded-xl focus:border-rose-600 focus:ring-2 focus:ring-rose-200 focus:outline-none shadow-2xs"
                            />
                          </td>
                          <td className="py-3 px-2 text-center font-mono font-black text-emerald-700">
                            {newTotalAvail}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Total incoming footer */}
            <div className="flex items-center justify-between p-3.5 sm:p-4 rounded-2xl bg-rose-50/80 border border-rose-200 text-xs">
              <span className="font-bold text-slate-700">Total Additional Units:</span>
              <span className="font-mono text-base sm:text-lg font-black text-rose-600">
                +{totalInQty} units
              </span>
            </div>
          </div>

          {/* Footer buttons */}
          <div className="px-5 sm:px-6 py-3.5 sm:py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSavingSpecialStockIn}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingSpecialStockIn || totalInQty <= 0}
              className="min-h-[44px] px-5 sm:px-6 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 hover:from-rose-600 hover:to-pink-700 text-white text-xs sm:text-sm font-bold shadow-md shadow-rose-500/25 flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
            >
              {isSavingSpecialStockIn ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Save Special Stock In (+{totalInQty})</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
