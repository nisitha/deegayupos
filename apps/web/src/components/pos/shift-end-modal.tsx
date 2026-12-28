'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Package,
  X,
  CheckCircle2,
  AlertTriangle,
  Coins,
  Receipt,
  FileSpreadsheet,
  ArrowRight,
  ArrowLeft,
  Loader2,
  LogOut,
  Layers,
  Banknote,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Lock,
} from 'lucide-react';
import {
  CashierShiftDto,
  EndShiftPayload,
  shiftsApi,
  ShiftCashBillItem,
  sortSpecialStockItems,
} from '../../lib/api-client';
import { supabase } from '../../lib/supabase';

interface ShiftEndModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeShift: CashierShiftDto | null;
  branchName: string;
  cashierName: string;
  onConfirmEndShift: (closedShift: CashierShiftDto) => void;
  branchId?: string | null;
  cashierId?: string | null;
  isOwner?: boolean;
  phone?: boolean;
}

const DENOMINATIONS = [5000, 2000, 1000, 500, 100, 50, 20, 10, 5, 2, 1] as const;

const getDenomBadgeCls = (d: number) => {
  switch (d) {
    case 5000:
      return 'bg-amber-100 text-amber-900 border-amber-300';
    case 2000:
      return 'bg-orange-100 text-orange-900 border-orange-300';
    case 1000:
      return 'bg-emerald-100 text-emerald-900 border-emerald-300';
    case 500:
      return 'bg-purple-100 text-purple-900 border-purple-300';
    case 100:
      return 'bg-rose-100 text-rose-900 border-rose-300';
    case 50:
      return 'bg-sky-100 text-sky-900 border-sky-300';
    case 20:
      return 'bg-red-100 text-red-900 border-red-300';
    default:
      return 'bg-slate-100 text-slate-800 border-slate-300';
  }
};

export function ShiftEndModal({
  isOpen,
  onClose,
  activeShift,
  branchName,
  cashierName,
  onConfirmEndShift: _onConfirmEndShift,
  branchId,
  cashierId,
  isOwner = false,
  phone = false,
}: ShiftEndModalProps) {
  const [activeTab, setActiveTab] = useState<'MODAKA' | 'DENOMINATIONS' | 'SUMMARY'>('MODAKA');
  const [localShift, setLocalShift] = useState<CashierShiftDto | null>(activeShift);
  const [isLoadingShift, setIsLoadingShift] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConfirmLockOpen, setIsConfirmLockOpen] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [logoutCountdown, setLogoutCountdown] = useState<number>(10);
  const [shortageToast, setShortageToast] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Read-only lock if the shift is closed and user is not OWNER
  const isClosedLocked = Boolean((activeShift?.status === 'closed' || localShift?.status === 'closed') && !isOwner);

  // Bank accounts
  const [bankAccounts, setBankAccounts] = useState<
    { id: string; bankName: string; accountNumber: string; accountName: string; branchName?: string }[]
  >([]);

  // Section 1: Modaka entries state
  const [modakaRows, setModakaRows] = useState<
    {
      productId: string;
      productName: string;
      productSku?: string;
      openingQty: number;
      inQty: number;
      soldQty: number;
      appliedRate: number;
    }[]
  >([]);

  // Section 2: Denomination counts state (including 2000 LKR notes)
  const [counts, setCounts] = useState<Record<number, number>>({
    5000: 0,
    2000: 0,
    1000: 0,
    500: 0,
    100: 0,
    50: 0,
    20: 0,
    10: 0,
    5: 0,
    2: 0,
    1: 0,
  });

  // Section 3: Shift Cash & Expense Summary state
  const [openingFloat, setOpeningFloat] = useState<number>(0);
  const [declaredShiftSale, setDeclaredShiftSale] = useState<number>(0);
  const [posBulkSpecialSalesTotal, setPosBulkSpecialSalesTotal] = useState<number>(0);
  const [posBulkSpecialUnitsMap, setPosBulkSpecialUnitsMap] = useState<Record<string, { packs: number; units: number; amount: number }>>({});
  const [livePosBillCount, setLivePosBillCount] = useState<number>(0);
  const [liveCashBills, setLiveCashBills] = useState<ShiftCashBillItem[]>([]);
  const [isCashBillsExpanded, setIsCashBillsExpanded] = useState<boolean>(false);
  const [isRefreshingSales, setIsRefreshingSales] = useState<boolean>(false);
  const [goodsPurchasedPaid, setGoodsPurchasedPaid] = useState<number>(0);
  const [shiftCashGrns, setShiftCashGrns] = useState<
    Array<{
      id: string;
      grnNumber: string;
      supplierInvoiceNo?: string;
      supplierName: string;
      totalCost: number;
      createdAt: string;
    }>
  >([]);
  const [otherExpenses, setOtherExpenses] = useState<number>(0);
  const [expenseCategories, setExpenseCategories] = useState<{ id: string; name: string }[]>([
    { id: 'default-stationery', name: 'Stationery' },
    { id: 'default-electricity', name: 'Electricity Bill' },
    { id: 'default-water', name: 'Water Bill' },
    { id: 'default-rental', name: 'Shop Rental' },
  ]);
  const [expenseItems, setExpenseItems] = useState<
    { id: string; categoryId: string | null; categoryName: string; amount: number; notes: string }[]
  >([]);
  const [selectedExpenseCategoryId, setSelectedExpenseCategoryId] = useState<string>('');
  const [newExpenseCategoryName, setNewExpenseCategoryName] = useState<string>('');
  const [newExpenseAmount, setNewExpenseAmount] = useState<string>('');
  const [newExpenseNotes, setNewExpenseNotes] = useState<string>('');
  const [isAddingCategory, setIsAddingCategory] = useState<boolean>(false);
  const [bankDepositAmountInput, setBankDepositAmountInput] = useState<string>('');
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [customBankDetails, setCustomBankDetails] = useState<string>('');
  const [handoverNotes, setHandoverNotes] = useState<string>('');
  const openingMetadataRef = useRef<Record<string, any> | null>(null);

  // Step 02 Drawer Cash Count: Sum of all physical notes & coins counted in drawer
  const totalDrawerCashCounted = useMemo(() => {
    return DENOMINATIONS.reduce((acc, d) => acc + d * (counts[d] || 0), 0);
  }, [counts]);


  // Step 03 Manual Bank Deposit Amount (Entered by cashier)
  const bankDepositAmount = useMemo(() => {
    const trimmed = bankDepositAmountInput.trim();
    if (!trimmed) return 0;
    const num = parseFloat(trimmed);
    return !isNaN(num) && num >= 0 ? Math.round(num * 100) / 100 : 0;
  }, [bankDepositAmountInput]);

  const isBankDepositExceeding = useMemo(() => {
    return bankDepositAmount > totalDrawerCashCounted;
  }, [bankDepositAmount, totalDrawerCashCounted]);

  const isBankDepositValid = useMemo(() => {
    const trimmed = bankDepositAmountInput.trim();
    if (!trimmed) return true;
    const num = parseFloat(trimmed);
    return !isNaN(num) && num >= 0 && num <= totalDrawerCashCounted;
  }, [bankDepositAmountInput, totalDrawerCashCounted]);

  // Step 03 Auto-Calculated Remaining Cash Left in Drawer (Total Drawer Cash − Bank Deposit)
  const remainingDrawerCash = useMemo(() => {
    return Math.max(0, Math.round((totalDrawerCashCounted - bankDepositAmount) * 100) / 100);
  }, [totalDrawerCashCounted, bankDepositAmount]);


  useEffect(() => {
    if (activeShift) {
      setLocalShift(activeShift);
    }
  }, [activeShift]);

  // Initialize data on modal open
  useEffect(() => {
    if (!isOpen) return;

    setActiveTab('MODAKA');
    setIsSubmitting(false);
    setIsSuccess(false);
    setErrorMessage(null);
    setBankDepositAmountInput('');

    const initShift = async () => {
      let shift = activeShift;
      const effectiveBranchId =
        branchId ||
        (typeof window !== 'undefined' ? localStorage.getItem('pixelcraft_selected_branch') : null);
      const effectiveCashierId =
        cashierId ||
        (typeof window !== 'undefined' ? localStorage.getItem('pixelcraft_cashier_id') : null);

      // Query live branch stock levels via warehouses -> stock_levels
      const stockMap = new Map<string, number>();
      if (effectiveBranchId) {
        try {
          const { data: wh } = await supabase
            .from('warehouses')
            .select('id')
            .eq('branch_id', effectiveBranchId)
            .limit(1)
            .maybeSingle();

          if (wh?.id) {
            const { data: stockLevels } = await supabase
              .from('stock_levels')
              .select('product_id, quantity_on_hand')
              .eq('warehouse_id', wh.id);
            (stockLevels || []).forEach((sl: any) => {
              stockMap.set(sl.product_id, Number(sl.quantity_on_hand || 0));
            });
          }
        } catch (e) {
          console.warn('[ShiftEndModal] stock_levels query error:', e);
        }
      }

      if (!shift) {
        setIsLoadingShift(true);
        if (effectiveBranchId && effectiveCashierId) {
          const shiftRes = await shiftsApi.getOrCreateActiveShift(
            effectiveBranchId,
            effectiveCashierId,
            cashierName
          );
          if (shiftRes.success && shiftRes.data) {
            shift = shiftRes.data;
            setLocalShift(shift);
          }
        }
        setIsLoadingShift(false);
      } else {
        setLocalShift(shift);
      }

      if (shift) {
        // Initialize Modaka rows directly from shift entries
        let rows = (shift.modakaEntries || []).map((e) => {
          const open = Number(e.openingQty ?? 0);
          return {
            productId: e.productId,
            productName: e.productName || 'Special Item',
            productSku: e.productSku || '',
            openingQty: open,
            inQty: Number(e.inQty || 0) > 0 ? Math.round(Number(e.inQty || 0) / 25) : 0,
            soldQty: Number(e.soldQty || 0),
            appliedRate: Number(e.appliedRate || 250),
          };
        });

        if (rows.length === 0) {
          try {
            const configsRes = await shiftsApi.getModakaConfigs();
            if (configsRes.success && configsRes.data) {
              const activeConfigs = configsRes.data.filter((c) => c.isActive);
              rows = activeConfigs.map((c) => {
                const bStock = stockMap.get(c.productId) || 0;
                return {
                  productId: c.productId,
                  productName: c.productName,
                  productSku: '',
                  openingQty: bStock,
                  inQty: 0,
                  soldQty: 0,
                  appliedRate: c.customRate,
                };
              });
            }
          } catch (e) {
            console.warn('[ShiftEndModal] configs query error:', e);
          }
        }

        setModakaRows(sortSpecialStockItems(rows));

        // Initialize denominations from JSON or 0 (including 2000 LKR notes)
        const initialCounts: Record<number, number> = {
          5000: 0,
          2000: 0,
          1000: 0,
          500: 0,
          100: 0,
          50: 0,
          20: 0,
          10: 0,
          5: 0,
          2: 0,
          1: 0,
        };
        if (shift.denominationsJson && typeof shift.denominationsJson === 'object') {
          DENOMINATIONS.forEach((d) => {
            if (d in (shift.denominationsJson as any)) {
              initialCounts[d] = Number((shift.denominationsJson as any)[d] || 0);
            }
          });
        }
        setCounts(initialCounts);

        // Initialize expenses & float
        setOpeningFloat(Number(shift.openingFloat || 0));

        // Auto-pull live completed POS cash sales strictly for this same-day active shift window
        try {
          const liveSalesRes = await shiftsApi.getLiveShiftPosSales(
            effectiveBranchId || shift.branchId,
            shift.id,
            shift.startedAt || (shift as any)?.started_at,
            shift.cashierId || effectiveCashierId,
            shift.cashierName || cashierName
          );
          if (liveSalesRes.success && liveSalesRes.data) {
            setDeclaredShiftSale(Number(liveSalesRes.data.posCashSales || 0));
            setLivePosBillCount(Number(liveSalesRes.data.posBills || 0));
            setLiveCashBills(liveSalesRes.data.bills || []);
            setPosBulkSpecialSalesTotal(Number(liveSalesRes.data.posBulkSpecialSalesTotal || 0));
            setPosBulkSpecialUnitsMap(liveSalesRes.data.posBulkSpecialUnitsMap || {});
          } else {
            setDeclaredShiftSale(0);
            setLivePosBillCount(0);
            setLiveCashBills([]);
            setPosBulkSpecialSalesTotal(0);
            setPosBulkSpecialUnitsMap({});
          }
        } catch {
          setDeclaredShiftSale(0);
          setLivePosBillCount(0);
          setLiveCashBills([]);
          setPosBulkSpecialSalesTotal(0);
          setPosBulkSpecialUnitsMap({});
        }

        setGoodsPurchasedPaid(Number(shift.goodsPurchasedPaid || 0));

        // Auto-fetch Cash GRNs paid out during this shift
        if (shift.branchId) {
          shiftsApi.getShiftCashGrns(
            shift.branchId,
            shift.id,
            shift.startedAt || (shift as any).openedAt
          ).then((res) => {
            if (res.success && res.data) {
              setShiftCashGrns(res.data.grns);
              if (res.data.totalAmount > 0 && !shift.goodsPurchasedPaid) {
                setGoodsPurchasedPaid(res.data.totalAmount);
              }
            }
          }).catch((err) => {
            console.warn('[ShiftEndModal] Auto-fetch Cash GRNs error:', err);
          });
        }
        setOtherExpenses(Number(shift.otherExpenses || 0));

        // Cleanly separate system JSON opening metadata from cashier human remarks
        const rawNotes = (shift as any)?.notes || shift?.handoverNotes || '';
        let cleanHumanRemarks = '';
        let parsedOpeningMeta: Record<string, any> | null = null;

        if (rawNotes) {
          let content = String(rawNotes).trim();
          if (content.includes('[PENDING_OPENING_COUNT]')) {
            content = content.replace('[PENDING_OPENING_COUNT]', '').trim();
          }

          const jsonStart = content.indexOf('{');
          const jsonEnd = content.lastIndexOf('}');
          if (jsonStart !== -1 && jsonEnd !== -1 && jsonEnd > jsonStart) {
            try {
              const jsonStr = content.slice(jsonStart, jsonEnd + 1);
              parsedOpeningMeta = JSON.parse(jsonStr);
              if (parsedOpeningMeta?.remarks) {
                cleanHumanRemarks = String(parsedOpeningMeta.remarks).trim();
              } else if (parsedOpeningMeta?.cashier_remarks) {
                cleanHumanRemarks = String(parsedOpeningMeta.cashier_remarks).trim();
              } else {
                const before = content.slice(0, jsonStart).trim();
                const after = content.slice(jsonEnd + 1).trim();
                cleanHumanRemarks = [before, after].filter(Boolean).join(' ').trim();
              }
            } catch {
              if (!content.startsWith('{')) {
                cleanHumanRemarks = content;
              }
            }
          } else if (!content.startsWith('{')) {
            cleanHumanRemarks = content;
          }
        }

        openingMetadataRef.current = parsedOpeningMeta;
        setHandoverNotes(cleanHumanRemarks);
      }

      // Fetch company bank accounts
      shiftsApi.getCompanyBankAccounts().then((res) => {
        if (res.success && res.data && res.data.length > 0) {
          setBankAccounts(res.data);
          if (res.data[0]?.id) {
            setSelectedBankId(res.data[0].id);
          }
        }
      });
    };

    initShift();
  }, [isOpen, activeShift, branchId, cashierId, cashierName]);

  // Modaka calculations
  const modakaTotals = useMemo(() => {
    let sumA = 0;
    let sumB = 0;
    let sumC = 0;
    let sumD = 0;
    let sumE = 0;
    let sumF = 0;

    modakaRows.forEach((r) => {
      const actualStockInUnits = Math.max(0, Math.floor(Number(r.inQty) || 0)) * 25;
      const c = r.openingQty + actualStockInUnits;
      const e = Math.max(0, c - r.soldQty);
      const f = r.soldQty * r.appliedRate;

      sumA += r.openingQty;
      sumB += actualStockInUnits;
      sumC += c;
      sumD += r.soldQty;
      sumE += e;
      sumF += f;
    });

    return { sumA, sumB, sumC, sumD, sumE, sumF };
  }, [modakaRows]);

  const modakaUnitsTotal = modakaTotals.sumD;
  const modakaSalesTotal = modakaTotals.sumF;

  // Step 02 & 03 Math: totalDrawerCashCounted, bankDepositAmount, remainingDrawerCash defined at component top

  // Removed erroneous posBulkSpecialSalesTotal subtraction (already reconciled cleanly with modakaSalesTotal)
  const counterRetailSpecialSales = useMemo(() => {
    return Math.max(0, Math.round(modakaSalesTotal * 100) / 100);
  }, [modakaSalesTotal]);

  // 1. Total Cash Inflow = openingFloat + declaredShiftSale (POS cash) + counterRetailSpecialSales (Manual counter special stock sales)
  const totalCashInflow = useMemo(() => {
    return Math.round((openingFloat + declaredShiftSale + counterRetailSpecialSales) * 100) / 100;
  }, [openingFloat, declaredShiftSale, counterRetailSpecialSales]);

  // 2. Expected Drawer Cash = totalCashInflow - goodsPurchasedPaid - otherExpenses
  const expectedCash = useMemo(() => {
    return Math.max(0, Math.round((totalCashInflow - goodsPurchasedPaid - otherExpenses) * 100) / 100);
  }, [totalCashInflow, goodsPurchasedPaid, otherExpenses]);

  const [confirmZeroBillClose, setConfirmZeroBillClose] = useState(false);
  const isZeroBillShift = declaredShiftSale === 0 && modakaSalesTotal === 0;

  // 3. Cash Variance = Counted Drawer Cash - Expected Drawer Cash (Negative = Shortage, Positive = Excess)
  const cashVariance = useMemo(() => {
    return Math.round((totalDrawerCashCounted - expectedCash) * 100) / 100;
  }, [totalDrawerCashCounted, expectedCash]);

  // Note: POS-sold special items are kept separate from manual modakaRows[i].soldQty
  // so counter stock counts (e.g., 9 or 23) are never overwritten by POS 25-pack bulk sales.

  useEffect(() => {
    if (isOpen) {
      supabase
        .from('expense_categories')
        .select('id, name')
        .eq('is_active', true)
        .order('created_at', { ascending: true })
        .then(({ data, error }) => {
          if (error) {
            console.warn('[ShiftEndModal] expense_categories load warning:', error.message);
            return;
          }
          if (data && data.length > 0) {
            setExpenseCategories(data);
            setSelectedExpenseCategoryId((prev) => prev || data[0]!.id);
          }
        });

      const targetId = activeShift?.id || localShift?.id;
      if (targetId) {
        supabase
          .from('expenses')
          .select('id, category_id, category_name, amount, notes')
          .eq('shift_id', targetId)
          .order('created_at', { ascending: true })
          .then(({ data, error }) => {
            if (error) {
              console.warn('[ShiftEndModal] expenses hydrate warning:', error.message);
              return;
            }
            if (data && data.length > 0) {
              const hydrated = data.map((r: any) => ({
                id: r.id,
                categoryId: r.category_id || null,
                categoryName: r.category_name || 'Other',
                amount: Number(r.amount || 0),
                notes: r.notes || '',
              }));
              setExpenseItems(hydrated);
              setOtherExpenses(Math.round(hydrated.reduce((s, it) => s + it.amount, 0) * 100) / 100);
            } else {
              const existingAmt = Number(activeShift?.otherExpenses || localShift?.otherExpenses || 0);
              if (existingAmt > 0) {
                setExpenseItems([
                  {
                    id: 'baseline-existing',
                    categoryId: null,
                    categoryName: 'Other',
                    amount: existingAmt,
                    notes: 'Existing shift expense',
                  },
                ]);
              } else {
                setExpenseItems([]);
              }
            }
          });
      }
    }
  }, [isOpen, activeShift?.id, localShift?.id, activeShift?.otherExpenses, localShift?.otherExpenses]);

  const handleAddExpenseCategory = async () => {
    const trimmed = newExpenseCategoryName.trim();
    if (!trimmed) return;
    setIsAddingCategory(true);
    setErrorMessage(null);
    try {
      const { data, error } = await supabase
        .from('expense_categories')
        .upsert({ name: trimmed, is_active: true }, { onConflict: 'name' })
        .select('id, name')
        .single();
      if (error) {
        setErrorMessage(`Failed to save expense category: ${error.message}`);
        return;
      }
      if (data) {
        setExpenseCategories((prev) => {
          const exists = prev.some((c) => c.id === data.id || c.name.toLowerCase() === data.name.toLowerCase());
          return exists ? prev : [...prev, data];
        });
        setSelectedExpenseCategoryId(data.id);
        setNewExpenseCategoryName('');
      }
    } finally {
      setIsAddingCategory(false);
    }
  };

  const handleAddExpenseItem = () => {
    const amt = parseFloat(newExpenseAmount);
    if (isNaN(amt) || amt <= 0) return;
    const cat = expenseCategories.find((c) => c.id === selectedExpenseCategoryId) || expenseCategories[0];
    const catId = cat && !cat.id.startsWith('default-') ? cat.id : null;
    const catName = cat?.name || 'Other';

    const nextItems = [
      ...expenseItems,
      {
        id: crypto.randomUUID(),
        categoryId: catId,
        categoryName: catName,
        amount: Math.round(amt * 100) / 100,
        notes: newExpenseNotes.trim(),
      },
    ];
    setExpenseItems(nextItems);
    setOtherExpenses(Math.round(nextItems.reduce((s, it) => s + it.amount, 0) * 100) / 100);
    setNewExpenseAmount('');
    setNewExpenseNotes('');
  };

  const handleRemoveExpenseItem = (id: string) => {
    const nextItems = expenseItems.filter((it) => it.id !== id);
    setExpenseItems(nextItems);
    setOtherExpenses(Math.round(nextItems.reduce((s, it) => s + it.amount, 0) * 100) / 100);
  };

  const completeLogoutRedirect = React.useCallback(
    () => {
      onClose();
      if (typeof window !== 'undefined') {
        localStorage.removeItem('pixelcraft_auth_token');
        localStorage.removeItem('pixelcraft_user');
        localStorage.removeItem('pixelcraft_active_cashier');
        window.location.href = '/login';
      }
    },
    [onClose]
  );

  useEffect(() => {
    if (!isSuccess) return;
    setLogoutCountdown(10);
    const interval = setInterval(() => {
      setLogoutCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          completeLogoutRedirect();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [isSuccess, completeLogoutRedirect]);

  const currentShift = activeShift || localShift;

  const formattedShiftStartTime = useMemo(() => {
    const rawTime =
      currentShift?.startedAt ||
      (currentShift as any)?.started_at ||
      localShift?.startedAt ||
      (localShift as any)?.started_at ||
      activeShift?.startedAt ||
      (activeShift as any)?.started_at;
    if (!rawTime) return null;
    try {
      const d = new Date(rawTime);
      if (isNaN(d.getTime())) return null;
      return new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Colombo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(d);
    } catch {
      return null;
    }
  }, [
    currentShift?.startedAt,
    (currentShift as any)?.started_at,
    localShift?.startedAt,
    (localShift as any)?.started_at,
    activeShift?.startedAt,
    (activeShift as any)?.started_at,
  ]);

  const phoneBodyRef = useRef<HTMLDivElement>(null);
  const phoneHeadingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!phone || !isOpen) return;
    phoneBodyRef.current?.scrollTo({ top: 0 });
    phoneHeadingRef.current?.focus({ preventScroll: true });
  }, [phone, isOpen, activeTab, isConfirmLockOpen, isSuccess]);

  if (!isOpen) return null;

  const refreshLiveSales = async () => {
    const targetShift = activeShift || localShift;
    if (!targetShift) return;
    setIsRefreshingSales(true);
    try {
      const effectiveBranchId =
        branchId || targetShift.branchId ||
        (typeof window !== 'undefined' ? localStorage.getItem('pixelcraft_selected_branch') : null);
      const effectiveCashierId =
        cashierId || targetShift.cashierId ||
        (typeof window !== 'undefined' ? localStorage.getItem('pixelcraft_cashier_id') : null);

      const liveSalesRes = await shiftsApi.getLiveShiftPosSales(
        effectiveBranchId || targetShift.branchId,
        targetShift.id,
        targetShift.startedAt || (targetShift as any)?.started_at,
        effectiveCashierId,
        cashierName
      );
      if (liveSalesRes.success && liveSalesRes.data) {
        setDeclaredShiftSale(Number(liveSalesRes.data.posCashSales || 0));
        setLivePosBillCount(Number(liveSalesRes.data.posBills || 0));
        setLiveCashBills(liveSalesRes.data.bills || []);
        setPosBulkSpecialSalesTotal(Number(liveSalesRes.data.posBulkSpecialSalesTotal || 0));
        setPosBulkSpecialUnitsMap(liveSalesRes.data.posBulkSpecialUnitsMap || {});
      }
    } catch (err) {
      console.warn('[ShiftEndModal] refreshLiveSales error:', err);
    } finally {
      setIsRefreshingSales(false);
    }
  };

  // Handlers
  const handleModakaChange = (index: number, field: 'inQty' | 'soldQty', valueStr: string) => {
    const val = parseInt(valueStr.replace(/[^0-9]/g, ''), 10) || 0;
    setModakaRows((prev) =>
      prev.map((r, i) => (i === index ? { ...r, [field]: val } : r))
    );
  };

  const handleCountChange = (denom: number, countStr: string) => {
    const clean = parseInt(countStr.replace(/[^0-9]/g, ''), 10) || 0;
    setCounts((prev) => ({ ...prev, [denom]: clean }));
  };

  const handleClearDenominations = () => {
    const cleared: Record<number, number> = {};
    DENOMINATIONS.forEach((d) => (cleared[d] = 0));
    setCounts(cleared);
  };

  const handleFinalSubmit = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);

    const targetShift = activeShift || localShift;
    if (!targetShift) {
      setErrorMessage('No active shift found to complete handover.');
      setIsSubmitting(false);
      return;
    }

    if (isClosedLocked) {
      setErrorMessage('This shift has already been closed and locked. Only the Owner can modify closed shift records.');
      setIsSubmitting(false);
      return;
    }

    if (isBankDepositExceeding) {
      setErrorMessage('Bank deposit cannot exceed total counted drawer cash.');
      setIsSubmitting(false);
      return;
    }

    if (!isBankDepositValid) {
      setErrorMessage('Please enter a valid numeric amount for Bank Deposit.');
      setIsSubmitting(false);
      return;
    }

    let selectedBankStr = '';
    if (bankDepositAmount > 0) {
      const foundBank = bankAccounts.find((b) => b.id === selectedBankId);
      if (foundBank) {
        selectedBankStr = `${foundBank.bankName} (${foundBank.accountNumber} - ${foundBank.accountName}${foundBank.branchName ? ` • ${foundBank.branchName}` : ''
          })`;
      } else if (customBankDetails.trim()) {
        selectedBankStr = customBankDetails.trim();
      }
    }

    // Cleanly merge human remarks with preserved opening metadata
    const userRemark = handoverNotes.trim();
    let finalHandoverNotes = userRemark;
    if (openingMetadataRef.current) {
      finalHandoverNotes = JSON.stringify({
        ...openingMetadataRef.current,
        remarks: userRemark || undefined,
      });
    }

    const payload: EndShiftPayload = {
      shiftId: targetShift.id,
      branchId: targetShift.branchId,
      cashierId: targetShift.cashierId,
      employeeName: cashierName,
      openingFloat,
      declaredShiftSale,
      goodsPurchasedPaid,
      otherExpenses,
      bankedAmount: bankDepositAmount,
      bankAccountDetails: selectedBankStr,
      countedDrawerCash: totalDrawerCashCounted,
      countedRemainingDrawerCash: remainingDrawerCash,
      closingDrawerFloat: remainingDrawerCash,
      denominationsJson: counts,
      handoverNotes: finalHandoverNotes,
      posBulkSpecialSalesTotal,
      modakaEntries: modakaRows.map((r) => ({
        productId: r.productId,
        openingQty: r.openingQty,
        inQty: Math.max(0, Math.floor(Number(r.inQty) || 0)) * 25,
        soldQty: r.soldQty,
        appliedRate: r.appliedRate,
      })),
    };

    const res = await shiftsApi.closeShiftHandover(payload, { isOwner });
    setIsSubmitting(false);

    if (res.success && res.data) {
      const itemsToPersist = expenseItems.filter((it) => it.id !== 'baseline-existing');
      if (itemsToPersist.length > 0) {
        const shiftDateStr = targetShift.shiftDate
          ? String(targetShift.shiftDate).slice(0, 10)
          : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());

        await supabase.from('expenses').delete().eq('shift_id', targetShift.id);
        const { error: expErr } = await supabase.from('expenses').insert(
          itemsToPersist.map((it) => ({
            branch_id: targetShift.branchId,
            shift_id: targetShift.id,
            category_id: it.categoryId,
            category_name: it.categoryName,
            amount: it.amount,
            notes: it.notes || null,
            recorded_by: targetShift.cashierId || null,
            expense_date: shiftDateStr,
          }))
        );
        if (expErr) {
          setIsConfirmLockOpen(false);
          setErrorMessage(`Shift closed, but failed to save itemized expenses: ${expErr.message}`);
          return;
        }
      }
      setIsConfirmLockOpen(false);
      // Mark signing out so POS page never auto-opens ShiftStartModal during the 10s summary
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('pos_signing_out', '1');
        localStorage.removeItem('pixelcraft_auth_token');
        localStorage.removeItem('pixelcraft_user');
        localStorage.removeItem('pixelcraft_active_cashier');
      }
      setIsSuccess(true);
      if (cashVariance < 0) {
        const formattedShortage = Math.abs(cashVariance).toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
        setShortageToast(`Shift Closed & Locked • Cash Shortage: -LKR ${formattedShortage}`);
      }
    } else {
      setIsConfirmLockOpen(false);
      setErrorMessage(res.error?.message || 'Failed to complete Shift Handover.');
    }
  };


  if (phone) {
    const amount = (value: number) => value.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const step = activeTab === 'MODAKA' ? 1 : activeTab === 'DENOMINATIONS' ? 2 : 3;
    const reviewing = isConfirmLockOpen && !isSuccess;
    const back = () => {
      if (isSubmitting) return;
      if (reviewing) setIsConfirmLockOpen(false);
      else if (step === 3) setActiveTab('DENOMINATIONS');
      else if (step === 2) setActiveTab('MODAKA');
      else onClose();
    };
    const ready = !isLoadingShift && Boolean(currentShift);
    const title = isSuccess ? 'Shift closed' : reviewing ? 'Review and close' : ['Special stock', 'Count cash', 'Reconcile cash'][step - 1];
    const intro = ['Record special stock received and sold during this shift.', 'Enter how many notes and coins are in the drawer, before taking anything out.', 'Record cash taken out for the bank. The app calculates what stays in the drawer.'][step - 1];
    const surface = 'rounded-2xl bg-white p-3.5 ring-1 ring-[#e6e4f0]';
    const field = 'w-full min-w-0 min-h-12 rounded-xl border border-[#dedbeb] bg-[#f7f6fc] px-3 text-base font-bold text-[#211c42] outline-indigo-600 disabled:opacity-60';
    const primary = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#3b2b96] px-3 text-center text-sm font-bold text-white active:bg-[#2e207c] disabled:opacity-45';
    const totals = (
      <dl className="divide-y divide-slate-100">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2"><dt className="text-sm text-slate-600">Counted in drawer</dt><dd className="font-bold tabular-nums">LKR {amount(totalDrawerCashCounted)}</dd></div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2"><dt className="text-sm text-slate-600">Taken out for bank</dt><dd className="font-bold tabular-nums">LKR {amount(bankDepositAmount)}</dd></div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pt-2"><dt className="text-sm font-bold text-[#312379]">Stays in drawer for next shift</dt><dd className="font-extrabold tabular-nums text-[#312379]">LKR {amount(remainingDrawerCash)}</dd></div>
      </dl>
    );

    return (
      <div role="dialog" aria-modal="true" aria-labelledby="phone-shift-title" data-testid="phone-shift-flow"
        className="fixed inset-x-0 top-0 z-[100] flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-[#f5f4fa] text-[#211c42]">
        <header className="shrink-0 bg-[#191637] px-4 pb-3 pt-[max(.75rem,env(safe-area-inset-top))] text-white">
          <div className="mx-auto max-w-xl">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-indigo-100">End shift {isSuccess || reviewing ? '' : '· ' + step + ' of 3'}</p>
              {!isSuccess && <span className="truncate text-right text-xs text-indigo-100">{branchName}</span>}
            </div>
            <h2 id="phone-shift-title" tabIndex={-1} ref={phoneHeadingRef} className="mt-1 text-2xl font-extrabold tracking-tight focus:outline-none">{title}</h2>
            {!isSuccess && !reviewing && (
              <div aria-hidden="true" className="mt-2.5 grid grid-cols-3 gap-1.5">
                {[1, 2, 3].map(n => <span key={n} className={'h-1 rounded-full ' + (n <= step ? 'bg-[#b7a8ff]' : 'bg-white/15')} />)}
              </div>
            )}
          </div>
        </header>

        <div ref={phoneBodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <main className="mx-auto max-w-xl min-w-0 space-y-3 px-4 py-4">
            {isClosedLocked && <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">This shift is closed and read-only.</p>}
            {errorMessage && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-900">{errorMessage}</p>}
            {isSuccess ? (
              <div role="status" className={surface + ' space-y-3'}>
                <CheckCircle2 className="size-9 text-emerald-700" aria-hidden="true" />
                <div><p className="text-lg font-extrabold">Handover saved and locked</p>
                  <p className={'mt-1 text-sm font-medium ' + (cashVariance < 0 ? 'text-rose-800' : 'text-emerald-800')}>
                    {cashVariance < 0 ? 'Cash shortage: LKR ' + amount(-cashVariance) + '. Notify the owner.'
                      : cashVariance > 0 ? 'Cash excess: LKR ' + amount(cashVariance) : 'Drawer balanced.'}
                  </p>
                  {cashVariance !== 0 && <p className="mt-1 text-xs text-slate-600">Expected drawer cash: LKR {amount(expectedCash)}</p>}
                </div>
                {totals}
                <p className="text-sm text-slate-600">Signing out in {logoutCountdown}s.</p>
              </div>
            ) : !ready ? (
              <p role="status" className={surface + ' flex items-center gap-2 text-sm'}>
                <Loader2 className="size-5 motion-safe:animate-spin" aria-hidden="true" /> Loading your shift…
              </p>
            ) : reviewing ? (
              <section className={surface + ' space-y-3'}>
                {totals}
                <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Closing locks the shift and signs you out. Check the amounts before confirming.</p>
              </section>
            ) : (
              <>
                <p className="text-sm leading-snug text-slate-600">{intro}</p>
                {step === 1 && (
                  <>
                    {modakaRows.length === 0 && <p className={surface + ' text-sm font-semibold'}>No special stock items for this shift. You can continue to cash count.</p>}
                    {modakaRows.map((row, i) => {
                      const available = row.openingQty + row.inQty * 25;
                      return (
                        <article key={row.productId} className={surface + ' space-y-3'}>
                          <div><h3 className="break-words font-bold">{row.productName}</h3>
                            <p className="text-xs text-slate-600">Opened with {row.openingQty} · Available {available} · LKR {amount(row.appliedRate)} each</p>
                            {posBulkSpecialUnitsMap[row.productId] && <p className="mt-1 text-xs text-slate-600">POS bulk: {posBulkSpecialUnitsMap[row.productId]?.units} units</p>}
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="grid gap-1 text-sm font-semibold">Packs received<span className="text-xs font-normal text-slate-600">25 units per pack</span>
                              <input aria-label={row.productName + ' packs received'} inputMode="numeric" type="text" placeholder="0" disabled={isClosedLocked} value={row.inQty || ''} onChange={e => handleModakaChange(i, 'inQty', e.target.value)} className={field} />
                            </label>
                            <label className="grid gap-1 text-sm font-semibold">Units sold<span className="text-xs font-normal text-slate-600">This shift</span>
                              <input aria-label={row.productName + ' units sold'} inputMode="numeric" type="text" placeholder="0" disabled={isClosedLocked} value={row.soldQty || ''} onChange={e => handleModakaChange(i, 'soldQty', e.target.value)} className={field} />
                            </label>
                          </div>
                          <p className="text-sm font-semibold text-[#312379]">{Math.max(0, available - row.soldQty)} left · LKR {amount(row.soldQty * row.appliedRate)} sold</p>
                        </article>
                      );
                    })}
                  </>
                )}
                {step === 2 && (
                  <section aria-label="Cash denominations" className={surface + ' divide-y divide-slate-100'}>
                    {DENOMINATIONS.map(d => (
                      <label key={d} className="grid grid-cols-[minmax(0,1fr)_4.5rem_auto] items-center gap-2 py-2 first:pt-0">
                        <span className="text-sm font-bold">LKR {d.toLocaleString('en-LK')}</span>
                        <input aria-label={'Number of LKR ' + d} inputMode="numeric" type="text" placeholder="0" disabled={isClosedLocked} value={counts[d] || ''} onChange={e => handleCountChange(d, e.target.value)} className={field + ' px-2 text-center'} />
                        <span className="text-right text-xs font-semibold tabular-nums text-slate-600">{(d * (counts[d] || 0)).toLocaleString('en-LK')}</span>
                      </label>
                    ))}
                    {!isClosedLocked && totalDrawerCashCounted > 0 && <button type="button" onClick={handleClearDenominations} className="min-h-11 text-sm font-bold text-rose-700">Clear cash count</button>}
                  </section>
                )}
                {step === 3 && (
                  <>
                    <section className={surface + ' space-y-2.5'}>
                      <label htmlFor="phone-shift-bank-amount" className="block text-sm font-bold">Cash taken out for bank (LKR)</label>
                      <input id="phone-shift-bank-amount" type="number" step="0.01" min="0" max={totalDrawerCashCounted} inputMode="decimal" placeholder="0.00"
                        disabled={isClosedLocked} value={bankDepositAmountInput} onChange={e => setBankDepositAmountInput(e.target.value)}
                        aria-invalid={isBankDepositExceeding || !isBankDepositValid} className={field} />
                      {isBankDepositExceeding && <p role="alert" className="text-sm font-semibold text-rose-800">Bank cash cannot exceed counted cash (LKR {amount(totalDrawerCashCounted)}).</p>}
                      {!isBankDepositValid && !isBankDepositExceeding && <p role="alert" className="text-sm font-semibold text-rose-800">Enter a valid non-negative amount.</p>}
                      {bankDepositAmount > 0 && !isBankDepositExceeding && (
                        <div className="space-y-2">
                          <label className="grid gap-1 text-sm font-semibold">Deposit bank account
                            <select value={selectedBankId || (bankAccounts.length === 0 ? "custom" : "")} disabled={isClosedLocked} onChange={e => setSelectedBankId(e.target.value)} className={field}>
                              {bankAccounts.map(b => <option key={b.id} value={b.id}>{b.bankName} - {b.accountNumber} ({b.accountName})</option>)}
                              <option value="custom">Other / Custom Account</option>
                            </select>
                          </label>
                          {(selectedBankId === 'custom' || bankAccounts.length === 0) && <label className="grid gap-1 text-sm font-semibold">Bank and slip reference
                            <input type="text" value={customBankDetails} disabled={isClosedLocked} onChange={e => setCustomBankDetails(e.target.value)} className={field} />
                          </label>}
                        </div>
                      )}
                      <div className="rounded-xl bg-[#f5f3fc] px-3 pb-2">{totals}</div>
                    </section>
                    <details className={surface + ' space-y-3'}>
                      <summary className="min-h-11 cursor-pointer py-2 font-bold">Purchases and other expenses</summary>
                      <label className="grid gap-1 text-sm font-semibold">Cash paid to suppliers (LKR)
                        <input type="number" step="0.01" inputMode="decimal" value={goodsPurchasedPaid || ''} disabled={isClosedLocked} onChange={e => setGoodsPurchasedPaid(parseFloat(e.target.value) || 0)} className={field} />
                      </label>
                      <div className="space-y-2 [&_input]:min-h-11 [&_input]:min-w-0 [&_input]:text-base [&_select]:min-h-11 [&_select]:min-w-0 [&_select]:text-base [&_button]:min-h-11">
                        {/* Itemized Cash GRNs Breakdown Card */}
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-800 flex items-center gap-1.5">
                            <Package className="w-3.5 h-3.5 text-rose-600" />
                            <span>Cash GRN Payouts Included ({shiftCashGrns.length})</span>
                          </span>
                          <span className="font-mono font-bold text-rose-700">
                            LKR {shiftCashGrns.reduce((sum, g) => sum + g.totalCost, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>

                        {shiftCashGrns.length > 0 ? (
                          <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                            {shiftCashGrns.map((grn) => (
                              <div
                                key={grn.id}
                                className="flex items-center justify-between text-[11px] py-1.5 px-2 rounded-lg bg-white border border-slate-200/80 shadow-2xs font-mono"
                              >
                                <div className="flex items-center gap-2 text-slate-700 truncate">
                                  <span className="font-bold text-slate-900 shrink-0">{grn.grnNumber}</span>
                                  <span className="text-slate-300">•</span>
                                  <span className="text-slate-600 truncate">{grn.supplierName}</span>
                                  {grn.supplierInvoiceNo && (
                                    <span className="text-slate-400 text-[10px] hidden sm:inline truncate">({grn.supplierInvoiceNo})</span>
                                  )}
                                </div>
                                <span className="font-bold text-rose-700 shrink-0 ml-2">
                                  LKR {grn.totalCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-400 italic py-1 text-center">
                            No Cash GRN payouts during this shift.
                          </div>
                        )}

                        <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-200/60 leading-tight">
                          Cheque, Credit, and Bank Transfer GRNs are automatically excluded from drawer cash.
                        </div>
                      </div>

                      {/* Other Expenses (Itemized Category Dropdown + Enter-to-Add) */}
                      <div className="pt-2 space-y-3 border-t border-slate-100">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <span className="font-semibold text-[15px] text-slate-900 block">
                              Other Expenses
                            </span>
                            <span className="text-xs text-slate-500 block mt-0.5">
                              Select a category or type a new one and press Enter
                            </span>
                          </div>
                          <div className="text-right font-mono text-base font-bold text-rose-700">
                            - LKR {otherExpenses.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                        </div>

                        {!isClosedLocked && (
                          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                              <select
                                aria-label="Expense category"
                                value={selectedExpenseCategoryId || expenseCategories[0]?.id || ''}
                                onChange={(e) => setSelectedExpenseCategoryId(e.target.value)}
                                className="sm:col-span-4 px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 font-medium focus:outline-none focus:border-indigo-500"
                              >
                                {expenseCategories.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                inputMode="decimal"
                                aria-label="Expense amount (LKR)"
                                placeholder="Amount (LKR)"
                                value={newExpenseAmount}
                                onChange={(e) => setNewExpenseAmount(e.target.value)}
                                className="sm:col-span-3 px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white font-mono font-bold text-slate-900 focus:outline-none focus:border-indigo-500"
                              />
                              <input
                                type="text"
                                placeholder="Note (optional)"
                                value={newExpenseNotes}
                                onChange={(e) => setNewExpenseNotes(e.target.value)}
                                className="sm:col-span-3 px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-indigo-500"
                              />
                              <button
                                type="button"
                                onClick={handleAddExpenseItem}
                                disabled={!newExpenseAmount || parseFloat(newExpenseAmount) <= 0}
                                className="sm:col-span-2 px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                              >
                                Add
                              </button>
                            </div>

                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="text"
                                placeholder="Add New Category (e.g. Transport, Cleaning) & press Enter..."
                                value={newExpenseCategoryName}
                                onChange={(e) => setNewExpenseCategoryName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddExpenseCategory();
                                  }
                                }}
                                className="min-w-0 flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-indigo-500"
                              />
                              <button
                                type="button"
                                disabled={isAddingCategory || !newExpenseCategoryName.trim()}
                                onClick={handleAddExpenseCategory}
                                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                              >
                                {isAddingCategory ? 'Saving...' : 'Save Category'}
                              </button>
                            </div>
                          </div>
                        )}

                        {expenseItems.length > 0 && (
                          <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden bg-white text-xs">
                            {expenseItems.map((it) => (
                              <div key={it.id} className="px-3 py-2 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="font-bold text-slate-800">{it.categoryName}</span>
                                  {it.notes && <span className="text-slate-400 ml-2">({it.notes})</span>}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-mono font-bold text-rose-700">
                                    LKR {it.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                  {!isClosedLocked && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveExpenseItem(it.id)}
                                      className="text-slate-400 hover:text-rose-600 font-bold px-1 cursor-pointer"
                                      title="Remove expense"
                                    >
                                      ×
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>


                      </div>
                    </details>
                    {isOwner && (
                      <details className={surface + ' space-y-3'}>
                        <summary className="min-h-11 cursor-pointer py-2 font-bold">Shift sales and cash inflows</summary>
                        <div className="[&_.w-36]:w-24 [&_.justify-between]:flex-wrap [&_button]:min-h-11">
                          {/* LEFT COLUMN: CASH INFLOWS (OWNER ONLY) */}
                    {isOwner && (
                      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4 shadow-xs">
                        <div className="pb-3 border-b border-slate-100 flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                            1. Cash Inflows (Shift Sales &amp; Float)
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">
                            All amounts in LKR
                          </span>
                        </div>

                        {/* 1. Opening Drawer Float */}
                        <div className="flex items-center justify-between gap-3 pt-1">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-[15px] text-slate-900 block">
                                Opening Float
                              </span>
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-700 border border-emerald-300 flex items-center gap-1">
                                <span>🔒</span> Confirmed at Shift Start
                              </span>
                            </div>
                            <span className="text-xs text-slate-500 block mt-0.5">
                              Physical drawer cash verified and confirmed at shift commencement
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-bold text-slate-400">LKR</span>
                            <input
                              type="number"
                              readOnly
                              disabled
                              value={openingFloat || 0}
                              className="w-36 h-11 px-3 text-right font-mono text-lg font-bold tabular-nums rounded-lg bg-slate-100 text-slate-700 border border-slate-300 cursor-not-allowed select-none"
                            />
                          </div>
                        </div>

                        {/* 2. POS Cash Sales */}
                        <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-[15px] text-slate-900 block">
                                  POS Cash Sales
                                </span>
                                {livePosBillCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setIsCashBillsExpanded((prev) => !prev)}
                                    className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 bg-indigo-100/80 hover:bg-indigo-200/80 px-2 py-0.5 rounded transition-colors inline-flex items-center gap-1 cursor-pointer"
                                    title="Toggle cash bills breakdown"
                                  >
                                    {isCashBillsExpanded ? (
                                      <>
                                        <span>Hide bills</span>
                                        <ChevronUp className="w-3 h-3" />
                                      </>
                                    ) : (
                                      <>
                                        <span>View {livePosBillCount} bill{livePosBillCount > 1 ? 's' : ''}</span>
                                        <ChevronDown className="w-3 h-3" />
                                      </>
                                    )}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={refreshLiveSales}
                                  disabled={isRefreshingSales}
                                  className="text-slate-400 hover:text-indigo-600 transition-colors p-0.5 rounded cursor-pointer disabled:opacity-50"
                                  title="Refresh shift sales"
                                >
                                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingSales ? 'animate-spin text-indigo-600' : ''}`} />
                                </button>
                              </div>
                              <span className="text-xs text-slate-500 block mt-0.5">
                                {livePosBillCount > 0
                                  ? `Auto-pulled from ${livePosBillCount} cash bill${livePosBillCount > 1 ? 's' : ''} in this shift${formattedShiftStartTime ? ` (since ${formattedShiftStartTime})` : ''}`
                                  : `Auto-pulled from completed cash bills in this shift${formattedShiftStartTime ? ` (since ${formattedShiftStartTime})` : ''}`}
                              </span>
                              {Number(currentShift?.shiftNumber || localShift?.shiftNumber || 1) > 1 && (
                                <span className="text-[11px] text-amber-700/90 block mt-0.5 font-medium">
                                  Earlier bills from today belong to previous cashier handover and are accounted for in that handover.
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs font-bold text-slate-400">LKR</span>
                              <span className="w-36 h-11 px-3 flex items-center justify-end font-mono text-lg font-bold tabular-nums rounded-lg bg-indigo-50 text-indigo-900 border border-indigo-200">
                                {declaredShiftSale.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>
                          </div>

                          {posBulkSpecialSalesTotal > 0 && (
                            <div className="mt-2 rounded-lg bg-indigo-50/60 border border-indigo-200/80 px-3 py-2 text-[11px] space-y-1">
                              <div className="flex items-center justify-between text-slate-700 font-semibold">
                                <span>POS Regular Cash:</span>
                                <span className="font-mono tabular-nums">
                                  LKR {Math.max(0, Math.round((declaredShiftSale - posBulkSpecialSalesTotal) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-indigo-900 font-bold">
                                <span>POS Special Items (Cash, net after bill discounts):</span>
                                <span className="font-mono tabular-nums">
                                  LKR {posBulkSpecialSalesTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-purple-900 font-semibold border-t border-indigo-200/60 pt-1">
                                <span>Counter Special Stock (Modaka):</span>
                                <span className="font-mono tabular-nums">
                                  LKR {modakaSalesTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            </div>
                          )}

                          {/* Owner Bills Notice in Step 03 */}
                          {(() => {
                            const ownerBills = liveCashBills.filter((b) => b.isOwner);
                            const ownerBillsTotal = ownerBills.reduce((sum, b) => sum + (b.cashAmount || 0), 0);
                            if (ownerBills.length === 0) return null;
                            return (
                              <div className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200/90 px-2.5 py-1.5 rounded-lg shadow-2xs">
                                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                <span>
                                  Includes {ownerBills.length} Owner-issued bill(s): LKR {ownerBillsTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            );
                          })()}

                          {/* Expandable Breakdown of Included Cash Invoices */}
                          {isCashBillsExpanded && liveCashBills.length > 0 && (
                            <div className="mt-2.5 pt-2.5 border-t border-indigo-100/80 space-y-1.5 max-h-48 overflow-y-auto pr-1">
                              {liveCashBills.map((b) => {
                                const timeStr = (() => {
                                  try {
                                    return new Intl.DateTimeFormat('en-US', {
                                      timeZone: 'Asia/Colombo',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      hour12: true,
                                    }).format(new Date(b.soldAt));
                                  } catch {
                                    return '';
                                  }
                                })();

                                return (
                                  <div
                                    key={b.id}
                                    className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded-lg bg-white/90 border border-indigo-100 shadow-2xs font-mono"
                                  >
                                    <div className="flex items-center gap-2 text-slate-700">
                                      <span className="font-semibold text-slate-900">{b.invoiceNumber}</span>
                                      <span className="text-slate-300">•</span>
                                      <span className="text-slate-500 text-[11px]">{timeStr}</span>
                                      {b.isOwner && (
                                        <span className="bg-amber-500 text-slate-950 text-[10px] font-sans px-1.5 py-0.5 rounded font-extrabold border border-amber-600">
                                          Owner Bill
                                        </span>
                                      )}
                                      {b.isSplit && (
                                        <span className="bg-amber-100 text-amber-800 text-[10px] font-sans px-1.5 py-0.5 rounded font-medium">
                                          Split Cash
                                        </span>
                                      )}
                                    </div>
                                    <span className="font-bold text-slate-900">
                                      LKR {b.cashAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* 3. Special Stock Sales */}
                        <div className="p-3.5 rounded-xl bg-purple-50/70 border border-purple-200 space-y-1.5">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <span className="font-bold text-[15px] text-purple-950 block">
                                Special Stock Sales
                              </span>
                              <span className="text-xs text-purple-700 block mt-0.5">
                                Total Special Stock sold: {modakaUnitsTotal} units (LKR {modakaSalesTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                              </span>
                            </div>
                            <span className="font-mono text-lg font-bold text-purple-900 shrink-0">
                              + LKR {counterRetailSpecialSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                          {posBulkSpecialSalesTotal > 0 && (
                            <div className="text-[11px] text-purple-800 bg-purple-100/70 p-2 rounded-lg font-medium">
                              Note: LKR {posBulkSpecialSalesTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} of Special Stock was sold via POS Bulk and is already counted in POS Cash Sales above. Adding LKR {counterRetailSpecialSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} counter retail.
                            </div>
                          )}
                        </div>

                        {/* Subtotal: Total Shift Cash Hero Box */}
                        <div className="p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between shadow-sm">
                          <div>
                            <span className="text-sm font-bold text-white block">
                              Total Shift Cash Inflow
                            </span>
                            <span className="text-xs text-slate-400 block mt-0.5">
                              Opening Float + POS Cash + Special Sales
                            </span>
                          </div>
                          <span className="font-mono text-2xl font-extrabold text-emerald-400 tabular-nums">
                            LKR {totalCashInflow.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                      </div>
                    )}


                        </div>
                      </details>
                    )}
                    <label className={surface + ' grid gap-1 text-sm font-semibold'}>Notes for the owner <span className="text-xs font-normal text-slate-600">Optional</span>
                      <textarea rows={2} disabled={isClosedLocked} value={handoverNotes} onChange={e => setHandoverNotes(e.target.value)} className={field + ' py-2 font-normal'} />
                    </label>
                  </>
                )}
              </>
            )}
          </main>
        </div>

        <footer className="shrink-0 border-t border-[#e6e4f0] bg-white px-4 pt-2 pb-[max(.625rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto max-w-xl">
            {!isSuccess && !reviewing && ready && step === 2 && (
              <p aria-live="polite" className="pb-1 text-center text-sm font-bold tabular-nums">Counted: LKR {amount(totalDrawerCashCounted)}</p>
            )}
            {!isSuccess && !reviewing && ready && step === 1 && modakaRows.length > 0 && (
              <p aria-live="polite" className="pb-1 text-center text-sm font-bold tabular-nums">{modakaUnitsTotal} sold · LKR {amount(modakaSalesTotal)}</p>
            )}
            <div className={'grid items-stretch gap-2 ' + (isSuccess ? 'grid-cols-1' : 'grid-cols-[auto_minmax(0,1fr)]')}>
              {!isSuccess && <button type="button" disabled={isSubmitting} onClick={back} className="min-h-12 min-w-24 rounded-2xl bg-[#f1eff8] px-4 text-sm font-bold text-[#312379] disabled:opacity-45">{step === 1 && !reviewing ? 'Cancel' : 'Back'}</button>}
              {isSuccess ? (
                <button type="button" onClick={completeLogoutRedirect} className={primary}>Sign out now</button>
              ) : reviewing ? (
                <button type="button" disabled={isSubmitting} onClick={handleFinalSubmit} className={primary}>{isSubmitting ? 'Closing shift…' : 'Confirm and lock shift'}</button>
              ) : ready && (
                <button type="button" disabled={step === 3 && (isClosedLocked || isSubmitting || isBankDepositExceeding || !isBankDepositValid)}
                  onClick={() => step === 1 ? setActiveTab('DENOMINATIONS') : step === 2 ? setActiveTab('SUMMARY') : setIsConfirmLockOpen(true)} className={primary}>
                  {step === 1 ? 'Continue to cash count' : step === 2 ? 'Review cash and deposit' : isClosedLocked ? 'Already closed' : 'Review handover'}
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </footer>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      {shortageToast && (
        <div className="fixed top-5 right-5 z-[110] max-w-md bg-red-600 text-white border-2 border-red-400 rounded-xl px-4 py-3 shadow-2xl flex items-center gap-3 animate-in slide-in-from-top-3 duration-200">
          <AlertTriangle className="w-5 h-5 shrink-0 text-white" />
          <span className="text-xs sm:text-sm font-bold">{shortageToast}</span>
        </div>
      )}
      <div className="max-w-6xl w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] flex flex-col bg-[#F8FAFC] border border-slate-200/90 rounded-2xl shadow-2xl overflow-x-hidden overflow-y-auto overscroll-contain lg:overflow-hidden">
        {/* Refined Deep-Slate Executive Header */}
        <div className="bg-[#0F172A] px-3 sm:px-6 py-3 sm:py-4 text-white flex items-start sm:items-center justify-between gap-2 shrink-0 shadow-sm">
          <div className="flex items-start sm:items-center gap-2 sm:gap-3.5 min-w-0">
            <div className="hidden sm:flex w-10 h-10 rounded-xl bg-white/10 border border-white/15 items-center justify-center font-bold text-white shrink-0">
              <Layers className="w-5 h-5 text-indigo-400" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <h3 className="text-base sm:text-xl font-bold tracking-tight text-white">
                  End Shift Handover
                </h3>
                <span className="hidden md:inline bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 text-xs font-bold px-2.5 py-0.5 rounded-full">
                  Cashier: {cashierName}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5 [overflow-wrap:anywhere]">
                {branchName} • Cashier: <strong className="text-slate-200 font-semibold">{cashierName}</strong>
                {formattedShiftStartTime && (
                  <span className="text-slate-400 font-normal">
                    {' '}• Shift started at <strong className="text-indigo-300 font-semibold">{formattedShiftStartTime}</strong> (Asia/Colombo)
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Step Guided Architectural Stepper */}
        <div className="bg-white border-b border-slate-200/90 px-2.5 sm:px-6 py-2.5 shrink-0">
          <div className="grid grid-cols-3 gap-1.5 sm:gap-3">
            {[
              {
                id: 'MODAKA',
                stepNum: '01',
                label: 'Special Stock',
                badge: `${modakaUnitsTotal} units • LKR ${modakaSalesTotal.toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
                icon: FileSpreadsheet,
              },
              {
                id: 'DENOMINATIONS',
                stepNum: '02',
                label: 'Drawer Cash Count',
                badge: `LKR ${totalDrawerCashCounted.toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
                icon: Banknote,
              },
              {
                id: 'SUMMARY',
                stepNum: '03',
                label: 'Cash & Reconciliation',
                badge: `Next Float: LKR ${remainingDrawerCash.toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
                icon: Receipt,
              },
            ].map((step) => {
              const isActive = activeTab === step.id;
              const Icon = step.icon;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setActiveTab(step.id as any)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`min-w-0 flex items-center justify-between p-1.5 sm:p-2.5 rounded-xl border text-left transition-all cursor-pointer ${isActive
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/90'
                    }`}
                >
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-1 sm:gap-2.5 min-w-0">
                    <span
                      className={`w-5 h-5 sm:w-6 sm:h-6 rounded-md flex items-center justify-center font-bold text-[10px] sm:text-xs shrink-0 ${isActive ? 'bg-indigo-500 text-white' : 'bg-slate-200 text-slate-700'
                        }`}
                    >
                      {step.stepNum}
                    </span>
                    <div className="min-w-0">
                      <span className="font-bold text-[11px] sm:text-sm block leading-tight [overflow-wrap:anywhere]">
                        {step.label}
                      </span>
                      <span
                        className={`text-[10px] sm:text-[11px] font-mono block leading-tight [overflow-wrap:anywhere] ${isActive ? 'text-indigo-200' : 'text-slate-500'
                          }`}
                      >
                        {step.badge}
                      </span>
                    </div>
                  </div>
                  <Icon
                    className={`w-4 h-4 shrink-0 hidden md:block ${isActive ? 'text-indigo-400' : 'text-slate-400'
                      }`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Modal Body */}
        <div className="shrink-0 lg:shrink lg:flex-1 lg:min-h-0 lg:overflow-y-auto px-3 sm:px-6 py-4 sm:py-5 bg-[#F8FAFC]">
          {isClosedLocked && (
            <div className="mb-4 p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-sm flex items-center gap-3 shadow-xs">
              <Lock className="w-5 h-5 shrink-0 text-amber-600" />
              <div>
                <span className="font-bold block">Closed Shift — Read-Only Mode</span>
                <span className="text-xs text-amber-700">This shift has already been closed and locked. Only the Owner can modify closed shift records.</span>
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="mb-4 p-4 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-sm flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600" />
              <span className="font-semibold">{errorMessage}</span>
            </div>
          )}

          {isLoadingShift || !currentShift ? (
            <div className="py-24 flex flex-col items-center justify-center gap-3.5">
              <Loader2 className="w-10 h-10 text-indigo-600 animate-spin" />
              <span className="text-base font-semibold text-slate-600">Loading active shift information...</span>
            </div>
          ) : isSuccess ? (
            <div className="py-10 px-4 text-center space-y-6 max-w-xl mx-auto">
              {cashVariance < 0 ? (
                <div className="bg-red-600 text-white border-2 border-red-500 rounded-2xl p-6 shadow-xl space-y-3 text-left">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-red-100 block">
                        Shift Handover Completed &amp; Locked
                      </span>
                      <h4 className="text-lg sm:text-xl font-black tracking-tight text-white">
                        SHIFT CLOSED &amp; LOCKED — CASH SHORTAGE: -LKR{' '}
                        {Math.abs(cashVariance).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </h4>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-red-500/80 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-mono text-red-50">
                    <span>
                      Expected Drawer Cash:{' '}
                      <strong className="text-white font-bold">
                        LKR {expectedCash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </span>
                    <span>
                      Counted Cash:{' '}
                      <strong className="text-white font-bold">
                        LKR {totalDrawerCashCounted.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </span>
                  </div>
                  <div className="pt-2 border-t border-red-500/80 text-xs font-bold text-red-100 flex items-center gap-2">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>This shift is permanently locked and cannot be edited. Please notify the Owner.</span>
                  </div>
                </div>
              ) : cashVariance === 0 ? (
                <div className="bg-emerald-50 border-2 border-emerald-400 text-emerald-900 rounded-2xl p-6 shadow-sm space-y-2.5">
                  <CheckCircle2 className="w-14 h-14 text-emerald-600 mx-auto" />
                  <h4 className="text-lg sm:text-xl font-extrabold text-emerald-950">
                    SHIFT CLOSED &amp; LOCKED — DRAWER BALANCED (LKR 0.00 Variance)
                  </h4>
                  <div className="pt-2 border-t border-emerald-200 flex flex-wrap items-center justify-center gap-4 text-xs sm:text-sm font-mono text-emerald-800">
                    <span>
                      Expected:{' '}
                      <strong>
                        LKR {expectedCash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </span>
                    <span>
                      Counted:{' '}
                      <strong>
                        LKR {totalDrawerCashCounted.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </span>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-50 border-2 border-amber-400 text-amber-900 rounded-2xl p-6 shadow-sm space-y-2.5">
                  <CheckCircle2 className="w-14 h-14 text-amber-600 mx-auto" />
                  <h4 className="text-lg sm:text-xl font-extrabold text-amber-950">
                    SHIFT CLOSED &amp; LOCKED — CASH EXCESS: +LKR{' '}
                    {cashVariance.toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </h4>
                  <div className="pt-2 border-t border-amber-200 flex flex-wrap items-center justify-center gap-4 text-xs sm:text-sm font-mono text-amber-800">
                    <span>
                      Expected:{' '}
                      <strong>
                        LKR {expectedCash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </span>
                    <span>
                      Counted:{' '}
                      <strong>
                        LKR {totalDrawerCashCounted.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <p className="text-xs sm:text-sm text-slate-600">
                  Shift for <strong className="text-slate-900 font-bold">{cashierName}</strong> ({branchName}) has been closed. Signing out to login in{' '}
                  <strong className="font-mono text-slate-900">{logoutCountdown}s</strong>...
                </p>
                <button
                  type="button"
                  onClick={() => completeLogoutRedirect()}
                  className="px-6 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold shadow-md transition-all cursor-pointer inline-flex items-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out to Login</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* TAB 1: SPECIAL STOCK LEDGER */}
              {activeTab === 'MODAKA' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-lg font-bold text-slate-900">
                        Special Stock &amp; Sales Summary
                      </h4>
                      <p className="text-sm text-slate-500 mt-0.5">
                        Opening stock carries forward automatically from previous closed shift. Enter incoming stock (B) and shift sales (D).
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 bg-white p-3 rounded-xl border border-slate-200/90 shadow-2xs">
                      <div>
                        <span className="text-xs font-semibold text-slate-500 block">Total Sold Units</span>
                        <span className="text-sm font-bold font-mono text-indigo-600">
                          {modakaUnitsTotal} units
                        </span>
                      </div>
                      <div className="w-px h-8 bg-slate-200" />
                      <div>
                        <span className="text-xs font-semibold text-slate-500 block">Total Special Revenue</span>
                        <span className="text-base font-extrabold font-mono text-emerald-700">
                          LKR {modakaSalesTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Single-Screen Table Card */}
                  <div className="border border-slate-200/90 bg-white rounded-xl overflow-x-auto shadow-2xs">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="py-3 px-3">SPECIAL ITEM</th>
                          <th className="py-3 px-2 text-center w-24">OPENING (A)</th>
                          <th className="py-3 px-2 text-center w-26 bg-amber-50/60 text-amber-800 border-x border-amber-200/80">
                            STOCK IN (B)
                          </th>
                          <th className="py-3 px-2 text-center w-24">AVAILABLE (C)</th>
                          <th className="py-3 px-2 text-center w-26 bg-indigo-50/60 text-indigo-800 border-x border-indigo-200/80">
                            SHIFT SALE (D)
                          </th>
                          <th className="py-3 px-2 text-center w-24 text-emerald-700 font-bold">
                            CLOSING (E)
                          </th>
                          <th className="py-3 px-3 text-right w-28 text-slate-600">
                            RATE (LKR)
                          </th>
                          <th className="py-3 px-3 text-right w-32 font-bold text-slate-900">
                            TOTAL (LKR)
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {modakaRows.map((row, idx) => {
                          const actualStockInUnits = Math.max(0, Math.floor(Number(row.inQty) || 0)) * 25;
                          const totalAvail = row.openingQty + actualStockInUnits;
                          const closing = Math.max(0, totalAvail - row.soldQty);
                          const lineSales = row.soldQty * row.appliedRate;
                          const bulkInfo = posBulkSpecialUnitsMap[row.productId];
                          return (
                            <tr key={row.productId} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2">
                                  <span className="w-5 text-center font-bold text-xs text-slate-400 shrink-0">
                                    {idx + 1}
                                  </span>
                                  <div className="min-w-0">
                                    <span
                                      className="font-semibold text-[15px] text-slate-900 block truncate"
                                      title={row.productName}
                                    >
                                      {row.productName}
                                    </span>
                                    <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                      <span className="font-mono text-[11px] text-slate-500">
                                        {row.productSku || `SKU-337${idx + 1}`}
                                      </span>
                                      {bulkInfo && bulkInfo.units > 0 && (
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                                          POS Bulk Sold: {bulkInfo.packs} pk ({bulkInfo.units} u)
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-sm font-bold text-slate-700">
                                {row.openingQty}
                              </td>
                              <td className="py-2 px-2 text-center bg-amber-50/30 border-x border-amber-100">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  placeholder="0"
                                  disabled={isClosedLocked}
                                  value={row.inQty || ''}
                                  onChange={(e) => handleModakaChange(idx, 'inQty', e.target.value)}
                                  className="w-20 h-10 px-2 text-center font-bold font-mono text-base bg-amber-50/50 text-amber-900 border border-amber-300/80 rounded-lg focus:border-amber-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/15 disabled:opacity-60 disabled:cursor-not-allowed"
                                />
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-sm font-bold text-slate-700 bg-slate-50/40">
                                {totalAvail}
                              </td>
                              <td className="py-2 px-2 text-center bg-indigo-50/30 border-x border-indigo-100">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  placeholder="0"
                                  disabled={isClosedLocked}
                                  value={row.soldQty || ''}
                                  onChange={(e) => handleModakaChange(idx, 'soldQty', e.target.value)}
                                  className="w-20 h-10 px-2 text-center font-bold font-mono text-base bg-indigo-50/50 text-indigo-900 border border-indigo-300/80 rounded-lg focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 disabled:cursor-not-allowed"
                                />
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-sm font-bold text-emerald-700 bg-emerald-50/20">
                                {closing}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-sm text-slate-600 tabular-nums">
                                {row.appliedRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-sm font-bold text-slate-900 tabular-nums">
                                {lineSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="bg-slate-50/90 font-mono font-bold text-slate-900 text-sm border-t border-slate-200">
                        <tr>
                          <td className="py-3 px-3 uppercase text-xs tracking-wider text-slate-500 font-sans">
                            Total Units &amp; Revenue
                          </td>
                          <td className="py-3 px-2 text-center font-bold text-slate-700">{modakaTotals.sumA}</td>
                          <td className="py-3 px-2 text-center font-bold text-amber-800">+{modakaTotals.sumB}</td>
                          <td className="py-3 px-2 text-center font-bold text-slate-800">{modakaTotals.sumC}</td>
                          <td className="py-3 px-2 text-center font-bold text-indigo-800">{modakaTotals.sumD}</td>
                          <td className="py-3 px-2 text-center font-bold text-emerald-700">{modakaTotals.sumE}</td>
                          <td className="py-3 px-3 text-right text-slate-400 font-normal">-</td>
                          <td className="py-3 px-3 text-right text-emerald-700 font-extrabold text-base">
                            LKR {modakaSalesTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('DENOMINATIONS')}
                      className="min-h-[44px] px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer w-full sm:w-auto"
                    >
                      <span>Proceed to Drawer Cash Count</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: DENOMINATIONS COUNTER */}
              {activeTab === 'DENOMINATIONS' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-lg font-bold text-slate-900">
                        Drawer Cash Count (Total Cash in Drawer)
                      </h4>
                      <p className="text-sm text-slate-500 mt-0.5">
                        Count all physical notes and coins currently inside the cash drawer. Enter the quantity of each denomination below.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isClosedLocked}
                      onClick={handleClearDenominations}
                      className="text-xs sm:text-sm font-semibold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:no-underline"
                    >
                      Clear All Counts
                    </button>
                  </div>

                  {/* Denominations Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {DENOMINATIONS.map((d) => {
                      const count = counts[d] || 0;
                      const lineTotal = d * count;
                      const badgeCls = getDenomBadgeCls(d);
                      return (
                        <div
                          key={d}
                          className="flex items-center justify-between p-3 rounded-xl bg-white border border-slate-200/90 shadow-2xs hover:border-indigo-400/60 transition-all"
                        >
                          <div className="flex items-center gap-3">
                            <span
                              className={`w-20 text-center py-1 rounded-lg text-sm font-black font-mono tracking-tight border ${badgeCls}`}
                            >
                              {d >= 1000 ? `LKR ${d.toLocaleString()}` : `${d} LKR`}
                            </span>
                            <span className="text-sm font-bold text-slate-400">×</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              placeholder="0"
                              disabled={isClosedLocked}
                              value={count > 0 ? count : ''}
                              onChange={(e) => handleCountChange(d, e.target.value)}
                              className="w-20 h-10 px-2 text-center font-mono font-bold text-base bg-slate-50 hover:bg-white focus:bg-white text-slate-900 border border-slate-200 focus:border-indigo-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 disabled:cursor-not-allowed"
                            />
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                              Subtotal
                            </span>
                            <span className="font-mono font-bold text-base text-slate-900 tabular-nums">
                              LKR {lineTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Big Total Box */}
                  <div className="p-4 rounded-xl bg-slate-900 text-white border border-slate-800 flex items-center justify-between shadow-sm">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                        <Coins className="w-5 h-5" />
                      </div>
                      <div>
                        <h5 className="text-xs sm:text-sm font-bold text-white uppercase tracking-wider">
                          Total Cash Counted in Drawer
                        </h5>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Total physical drawer cash counted before any bank deposits.
                        </p>
                      </div>
                    </div>
                    <span className="text-2xl sm:text-3xl font-black font-mono text-emerald-400 tabular-nums">
                      LKR {totalDrawerCashCounted.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('MODAKA')}
                      className="min-h-[44px] px-5 py-2.5 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer border border-slate-200/90 shadow-2xs"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back to Special Stock</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('SUMMARY')}
                      className="min-h-[44px] px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                    >
                      <span>Proceed to Cash &amp; Reconciliation</span>
                      <ArrowRight className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 3: SHIFT CASH & EXPENSE SUMMARY */}
              {activeTab === 'SUMMARY' && (
                <div className="space-y-4">
                  <div className={!isOwner ? 'max-w-2xl mx-auto' : ''}>
                    <h4 className="text-lg font-bold text-slate-900">
                      Cash &amp; Shift Reconciliation
                    </h4>
                    <p className="text-sm text-slate-500 mt-0.5">
                      {isOwner
                        ? 'Side-by-side reconciliation of shift inflows, expenses, bank deposits, and next shift drawer float.'
                        : 'Reconciliation of shift expenses, bank deposits, and physical drawer cash for next shift.'}
                    </p>
                  </div>

                  {/* Top Summary Card: Total Cash Counted in Drawer */}
                  <div className={`p-4 rounded-2xl bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm border border-slate-800 ${!isOwner ? 'max-w-2xl mx-auto' : ''}`}>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shrink-0">
                        <Banknote className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-indigo-300">
                            Total Physical Cash in Drawer
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                            Counted in Step 02
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Physical notes &amp; coins in drawer before bank deposit.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 self-end sm:self-center">
                      <span className="text-2xl font-black font-mono text-emerald-400 tabular-nums">
                        LKR {totalDrawerCashCounted.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('DENOMINATIONS')}
                        className="text-xs font-bold text-indigo-300 hover:text-white bg-white/10 hover:bg-white/20 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                      >
                        Recount
                      </button>
                    </div>
                  </div>

                  {/* 2-Column Responsive Layout for Owner vs Clean Centered Layout for Staff */}
                  <div className={isOwner ? 'grid grid-cols-1 lg:grid-cols-2 gap-5' : 'max-w-2xl mx-auto space-y-5'}>
                    {/* LEFT COLUMN: CASH INFLOWS (OWNER ONLY) */}
                    {isOwner && (
                      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4 shadow-xs">
                        <div className="pb-3 border-b border-slate-100 flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                            1. Cash Inflows (Shift Sales &amp; Float)
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">
                            All amounts in LKR
                          </span>
                        </div>

                        {/* 1. Opening Drawer Float */}
                        <div className="flex items-center justify-between gap-3 pt-1">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-[15px] text-slate-900 block">
                                Opening Float
                              </span>
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-700 border border-emerald-300 flex items-center gap-1">
                                <span>🔒</span> Confirmed at Shift Start
                              </span>
                            </div>
                            <span className="text-xs text-slate-500 block mt-0.5">
                              Physical drawer cash verified and confirmed at shift commencement
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-bold text-slate-400">LKR</span>
                            <input
                              type="number"
                              readOnly
                              disabled
                              value={openingFloat || 0}
                              className="w-36 h-11 px-3 text-right font-mono text-lg font-bold tabular-nums rounded-lg bg-slate-100 text-slate-700 border border-slate-300 cursor-not-allowed select-none"
                            />
                          </div>
                        </div>

                        {/* 2. POS Cash Sales */}
                        <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-[15px] text-slate-900 block">
                                  POS Cash Sales
                                </span>
                                {livePosBillCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setIsCashBillsExpanded((prev) => !prev)}
                                    className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 bg-indigo-100/80 hover:bg-indigo-200/80 px-2 py-0.5 rounded transition-colors inline-flex items-center gap-1 cursor-pointer"
                                    title="Toggle cash bills breakdown"
                                  >
                                    {isCashBillsExpanded ? (
                                      <>
                                        <span>Hide bills</span>
                                        <ChevronUp className="w-3 h-3" />
                                      </>
                                    ) : (
                                      <>
                                        <span>View {livePosBillCount} bill{livePosBillCount > 1 ? 's' : ''}</span>
                                        <ChevronDown className="w-3 h-3" />
                                      </>
                                    )}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={refreshLiveSales}
                                  disabled={isRefreshingSales}
                                  className="text-slate-400 hover:text-indigo-600 transition-colors p-0.5 rounded cursor-pointer disabled:opacity-50"
                                  title="Refresh shift sales"
                                >
                                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingSales ? 'animate-spin text-indigo-600' : ''}`} />
                                </button>
                              </div>
                              <span className="text-xs text-slate-500 block mt-0.5">
                                {livePosBillCount > 0
                                  ? `Auto-pulled from ${livePosBillCount} cash bill${livePosBillCount > 1 ? 's' : ''} in this shift${formattedShiftStartTime ? ` (since ${formattedShiftStartTime})` : ''}`
                                  : `Auto-pulled from completed cash bills in this shift${formattedShiftStartTime ? ` (since ${formattedShiftStartTime})` : ''}`}
                              </span>
                              {Number(currentShift?.shiftNumber || localShift?.shiftNumber || 1) > 1 && (
                                <span className="text-[11px] text-amber-700/90 block mt-0.5 font-medium">
                                  Earlier bills from today belong to previous cashier handover and are accounted for in that handover.
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs font-bold text-slate-400">LKR</span>
                              <span className="w-36 h-11 px-3 flex items-center justify-end font-mono text-lg font-bold tabular-nums rounded-lg bg-indigo-50 text-indigo-900 border border-indigo-200">
                                {declaredShiftSale.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>
                          </div>

                          {posBulkSpecialSalesTotal > 0 && (
                            <div className="mt-2 rounded-lg bg-indigo-50/60 border border-indigo-200/80 px-3 py-2 text-[11px] space-y-1">
                              <div className="flex items-center justify-between text-slate-700 font-semibold">
                                <span>POS Regular Cash:</span>
                                <span className="font-mono tabular-nums">
                                  LKR {Math.max(0, Math.round((declaredShiftSale - posBulkSpecialSalesTotal) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-indigo-900 font-bold">
                                <span>POS Special Items (Cash, net after bill discounts):</span>
                                <span className="font-mono tabular-nums">
                                  LKR {posBulkSpecialSalesTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-purple-900 font-semibold border-t border-indigo-200/60 pt-1">
                                <span>Counter Special Stock (Modaka):</span>
                                <span className="font-mono tabular-nums">
                                  LKR {modakaSalesTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            </div>
                          )}

                          {/* Owner Bills Notice in Step 03 */}
                          {(() => {
                            const ownerBills = liveCashBills.filter((b) => b.isOwner);
                            const ownerBillsTotal = ownerBills.reduce((sum, b) => sum + (b.cashAmount || 0), 0);
                            if (ownerBills.length === 0) return null;
                            return (
                              <div className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200/90 px-2.5 py-1.5 rounded-lg shadow-2xs">
                                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                <span>
                                  Includes {ownerBills.length} Owner-issued bill(s): LKR {ownerBillsTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            );
                          })()}

                          {/* Expandable Breakdown of Included Cash Invoices */}
                          {isCashBillsExpanded && liveCashBills.length > 0 && (
                            <div className="mt-2.5 pt-2.5 border-t border-indigo-100/80 space-y-1.5 max-h-48 overflow-y-auto pr-1">
                              {liveCashBills.map((b) => {
                                const timeStr = (() => {
                                  try {
                                    return new Intl.DateTimeFormat('en-US', {
                                      timeZone: 'Asia/Colombo',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      hour12: true,
                                    }).format(new Date(b.soldAt));
                                  } catch {
                                    return '';
                                  }
                                })();

                                return (
                                  <div
                                    key={b.id}
                                    className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded-lg bg-white/90 border border-indigo-100 shadow-2xs font-mono"
                                  >
                                    <div className="flex items-center gap-2 text-slate-700">
                                      <span className="font-semibold text-slate-900">{b.invoiceNumber}</span>
                                      <span className="text-slate-300">•</span>
                                      <span className="text-slate-500 text-[11px]">{timeStr}</span>
                                      {b.isOwner && (
                                        <span className="bg-amber-500 text-slate-950 text-[10px] font-sans px-1.5 py-0.5 rounded font-extrabold border border-amber-600">
                                          Owner Bill
                                        </span>
                                      )}
                                      {b.isSplit && (
                                        <span className="bg-amber-100 text-amber-800 text-[10px] font-sans px-1.5 py-0.5 rounded font-medium">
                                          Split Cash
                                        </span>
                                      )}
                                    </div>
                                    <span className="font-bold text-slate-900">
                                      LKR {b.cashAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* 3. Special Stock Sales */}
                        <div className="p-3.5 rounded-xl bg-purple-50/70 border border-purple-200 space-y-1.5">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <span className="font-bold text-[15px] text-purple-950 block">
                                Special Stock Sales
                              </span>
                              <span className="text-xs text-purple-700 block mt-0.5">
                                Total Special Stock sold: {modakaUnitsTotal} units (LKR {modakaSalesTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                              </span>
                            </div>
                            <span className="font-mono text-lg font-bold text-purple-900 shrink-0">
                              + LKR {counterRetailSpecialSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                          {posBulkSpecialSalesTotal > 0 && (
                            <div className="text-[11px] text-purple-800 bg-purple-100/70 p-2 rounded-lg font-medium">
                              Note: LKR {posBulkSpecialSalesTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} of Special Stock was sold via POS Bulk and is already counted in POS Cash Sales above. Adding LKR {counterRetailSpecialSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} counter retail.
                            </div>
                          )}
                        </div>

                        {/* Subtotal: Total Shift Cash Hero Box */}
                        <div className="p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between shadow-sm">
                          <div>
                            <span className="text-sm font-bold text-white block">
                              Total Shift Cash Inflow
                            </span>
                            <span className="text-xs text-slate-400 block mt-0.5">
                              Opening Float + POS Cash + Special Sales
                            </span>
                          </div>
                          <span className="font-mono text-2xl font-extrabold text-emerald-400 tabular-nums">
                            LKR {totalCashInflow.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* RIGHT COLUMN: DEDUCTIONS, BANK DEPOSIT & CLOSING FLOAT */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4 shadow-xs">
                      <div className="pb-3 border-b border-slate-100 flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider text-rose-700">
                          {isOwner ? '2. Deductions & Drawer Float' : 'Deductions & Drawer Float'}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">
                          Carried to Next Shift
                        </span>
                      </div>

                      {/* Goods Purchased Paid */}
                      <div className="flex items-center justify-between gap-3 pt-1">
                        <div>
                          <span className="font-semibold text-[15px] text-slate-900 block">
                            Goods Purchased Paid Out
                          </span>
                          <span className="text-xs text-slate-500 block mt-0.5">
                            Cash paid out to suppliers or incoming stock
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-bold text-rose-600">- LKR</span>
                          <input
                            type="number"
                            step="0.01"
                            inputMode="decimal"
                            placeholder="0.00"
                            disabled={isClosedLocked}
                            value={goodsPurchasedPaid || ''}
                            onChange={(e) => setGoodsPurchasedPaid(parseFloat(e.target.value) || 0)}
                            className="w-36 h-11 px-3 text-right font-mono text-lg font-bold tabular-nums bg-rose-50/50 text-rose-900 border border-rose-200 rounded-lg focus:border-rose-400 focus:ring-2 focus:ring-rose-200 focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                          />
                        </div>
                      </div>

                      {/* Itemized Cash GRNs Breakdown Card */}
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-800 flex items-center gap-1.5">
                            <Package className="w-3.5 h-3.5 text-rose-600" />
                            <span>Cash GRN Payouts Included ({shiftCashGrns.length})</span>
                          </span>
                          <span className="font-mono font-bold text-rose-700">
                            LKR {shiftCashGrns.reduce((sum, g) => sum + g.totalCost, 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>

                        {shiftCashGrns.length > 0 ? (
                          <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                            {shiftCashGrns.map((grn) => (
                              <div
                                key={grn.id}
                                className="flex items-center justify-between text-[11px] py-1.5 px-2 rounded-lg bg-white border border-slate-200/80 shadow-2xs font-mono"
                              >
                                <div className="flex items-center gap-2 text-slate-700 truncate">
                                  <span className="font-bold text-slate-900 shrink-0">{grn.grnNumber}</span>
                                  <span className="text-slate-300">•</span>
                                  <span className="text-slate-600 truncate">{grn.supplierName}</span>
                                  {grn.supplierInvoiceNo && (
                                    <span className="text-slate-400 text-[10px] hidden sm:inline truncate">({grn.supplierInvoiceNo})</span>
                                  )}
                                </div>
                                <span className="font-bold text-rose-700 shrink-0 ml-2">
                                  LKR {grn.totalCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-400 italic py-1 text-center">
                            No Cash GRN payouts during this shift.
                          </div>
                        )}

                        <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-200/60 leading-tight">
                          Cheque, Credit, and Bank Transfer GRNs are automatically excluded from drawer cash.
                        </div>
                      </div>

                      {/* Other Expenses (Itemized Category Dropdown + Enter-to-Add) */}
                      <div className="pt-2 space-y-3 border-t border-slate-100">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <span className="font-semibold text-[15px] text-slate-900 block">
                              Other Expenses
                            </span>
                            <span className="text-xs text-slate-500 block mt-0.5">
                              Select a category or type a new one and press Enter
                            </span>
                          </div>
                          <div className="text-right font-mono text-base font-bold text-rose-700">
                            - LKR {otherExpenses.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                        </div>

                        {!isClosedLocked && (
                          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                              <select
                                value={selectedExpenseCategoryId || expenseCategories[0]?.id || ''}
                                onChange={(e) => setSelectedExpenseCategoryId(e.target.value)}
                                className="sm:col-span-4 px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 font-medium focus:outline-none focus:border-indigo-500"
                              >
                                {expenseCategories.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="Amount (LKR)"
                                value={newExpenseAmount}
                                onChange={(e) => setNewExpenseAmount(e.target.value)}
                                className="sm:col-span-3 px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white font-mono font-bold text-slate-900 focus:outline-none focus:border-indigo-500"
                              />
                              <input
                                type="text"
                                placeholder="Note (optional)"
                                value={newExpenseNotes}
                                onChange={(e) => setNewExpenseNotes(e.target.value)}
                                className="sm:col-span-3 px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-indigo-500"
                              />
                              <button
                                type="button"
                                onClick={handleAddExpenseItem}
                                disabled={!newExpenseAmount || parseFloat(newExpenseAmount) <= 0}
                                className="sm:col-span-2 px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                              >
                                Add
                              </button>
                            </div>

                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="text"
                                placeholder="Add New Category (e.g. Transport, Cleaning) & press Enter..."
                                value={newExpenseCategoryName}
                                onChange={(e) => setNewExpenseCategoryName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddExpenseCategory();
                                  }
                                }}
                                className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-indigo-500"
                              />
                              <button
                                type="button"
                                disabled={isAddingCategory || !newExpenseCategoryName.trim()}
                                onClick={handleAddExpenseCategory}
                                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                              >
                                {isAddingCategory ? 'Saving...' : 'Save Category'}
                              </button>
                            </div>
                          </div>
                        )}

                        {expenseItems.length > 0 && (
                          <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden bg-white text-xs">
                            {expenseItems.map((it) => (
                              <div key={it.id} className="px-3 py-2 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="font-bold text-slate-800">{it.categoryName}</span>
                                  {it.notes && <span className="text-slate-400 ml-2">({it.notes})</span>}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-mono font-bold text-rose-700">
                                    LKR {it.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                  {!isClosedLocked && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveExpenseItem(it.id)}
                                      className="text-slate-400 hover:text-rose-600 font-bold px-1 cursor-pointer"
                                      title="Remove expense"
                                    >
                                      ×
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Bank Deposit Amount (Manual Input) */}
                      <div className="pt-1 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div>
                            <span className="font-semibold text-[15px] text-slate-900 block">
                              Bank Deposit Amount (Cash Taken Out for Bank)
                            </span>
                            <span className="text-xs text-slate-500 block mt-0.5">
                              Enter ONLY the cash taken out to deposit in the bank — remaining drawer float is calculated automatically below.
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                            <span className="text-xs font-bold text-rose-600 font-mono">- LKR</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max={totalDrawerCashCounted}
                              inputMode="decimal"
                              placeholder="0.00"
                              disabled={isClosedLocked}
                              value={bankDepositAmountInput}
                              onChange={(e) => setBankDepositAmountInput(e.target.value)}
                              className={`w-36 h-11 px-3 text-right font-mono text-lg font-bold tabular-nums rounded-lg border focus:outline-none focus:ring-2 disabled:opacity-60 disabled:cursor-not-allowed ${isBankDepositExceeding
                                ? 'bg-rose-50 text-rose-900 border-rose-400 focus:ring-rose-200'
                                : 'bg-rose-50/50 text-rose-900 border-rose-200 focus:border-rose-400 focus:ring-rose-200'
                                }`}
                            />
                          </div>
                        </div>

                        {isBankDepositExceeding && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                            <span>
                              Bank deposit (LKR {bankDepositAmount.toLocaleString()}) cannot exceed total counted drawer cash (LKR {totalDrawerCashCounted.toLocaleString()}).
                            </span>
                          </div>
                        )}

                        {bankDepositAmount > 0 && !isBankDepositExceeding && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 bg-slate-50 p-3 rounded-xl border border-slate-200">
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 block uppercase">
                                Deposit Bank Account
                              </label>
                              <select
                                value={selectedBankId}
                                disabled={isClosedLocked}
                                onChange={(e) => setSelectedBankId(e.target.value)}
                                className="w-full mt-1 px-3 py-2 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed"
                              >
                                {bankAccounts.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.bankName} - {b.accountNumber} ({b.accountName})
                                  </option>
                                ))}
                                <option value="custom">Other / Custom Account</option>
                              </select>
                            </div>
                            {selectedBankId === 'custom' && (
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 block uppercase">
                                  Custom Bank &amp; Slip Reference
                                </label>
                                <input
                                  type="text"
                                  placeholder="Bank, Branch, Reference"
                                  disabled={isClosedLocked}
                                  value={customBankDetails}
                                  onChange={(e) => setCustomBankDetails(e.target.value)}
                                  className="w-full mt-1 px-3 py-2 text-xs bg-white text-slate-800 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed"
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Remaining Cash Left in Drawer (Auto-Calculated Formula) */}
                      <div className="p-4 rounded-xl border-2 border-emerald-500/70 bg-emerald-50/30 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[15px] text-slate-900 block">
                                Remaining Cash Left in Drawer
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-800 border border-emerald-300">
                                Carried Forward
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                              Auto-calculated: <strong>Total Drawer Cash</strong> (LKR {totalDrawerCashCounted.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) − <strong>Bank Deposit</strong> (LKR {bankDepositAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                            </p>
                            <p className="text-[11px] text-emerald-700 font-medium mt-1">
                              Automatically carries forward as the Opening Float for the next shift today or tomorrow morning.
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                            <span className="text-xs font-bold text-emerald-800 font-mono">LKR</span>
                            <span className="w-44 h-11 px-3 flex items-center justify-end font-mono text-xl font-black tabular-nums bg-white text-emerald-950 border border-emerald-400 rounded-lg shadow-2xs">
                              {remainingDrawerCash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Handover Notes */}
                      <div className="pt-1">
                        <label className="text-xs sm:text-sm font-bold text-slate-700 block mb-1">
                          Handover Notes / Remarks
                        </label>
                        <textarea
                          rows={2}
                          placeholder="Optional remarks for Admin..."
                          disabled={isClosedLocked}
                          value={handoverNotes}
                          onChange={(e) => setHandoverNotes(e.target.value)}
                          className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 hover:bg-white focus:bg-white text-slate-900 border border-slate-200 focus:border-indigo-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60 disabled:cursor-not-allowed"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Back Action */}
                  <div className={`flex items-center justify-start pt-2 ${!isOwner ? 'max-w-2xl mx-auto' : ''}`}>
                    <button
                      type="button"
                      onClick={() => setActiveTab('DENOMINATIONS')}
                      className="min-h-[44px] px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer border border-slate-200/90 shadow-2xs"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back to Drawer Cash Count</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Footer Bar (Guaranteed Never Clipped at Bottom) */}
        {!isSuccess && (
          <div className="shrink-0 border-t border-slate-200/90 bg-white px-3 sm:px-6 py-3.5 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 text-sm text-slate-700 shadow-xs">
            {/* Left: Summary Tally Pills */}
            <div className="flex items-center justify-between sm:justify-start gap-2.5 sm:gap-3 flex-wrap">
              <span className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-900 font-medium text-xs sm:text-sm">
                Drawer Counted: <strong className="font-mono text-slate-950 font-bold ml-1">LKR {totalDrawerCashCounted.toFixed(2)}</strong>
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 font-medium text-xs sm:text-sm">
                Bank Deposit: <strong className="font-mono text-indigo-950 font-bold ml-1">LKR {bankDepositAmount.toFixed(2)}</strong>
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-medium text-xs sm:text-sm">
                Remaining Drawer Float: <strong className="font-mono text-emerald-950 font-bold ml-1">LKR {remainingDrawerCash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
              </span>
            </div>

            {/* Right: Actions (Sticky Submit & Navigation) */}
            <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="min-h-[44px] sm:min-h-0 text-xs sm:text-sm font-semibold text-slate-500 hover:text-slate-800 transition-colors py-2 px-3.5 rounded-xl cursor-pointer"
              >
                Cancel / Return to POS
              </button>

              {activeTab === 'MODAKA' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('DENOMINATIONS')}
                  className="min-h-[44px] px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all cursor-pointer"
                >
                  <span>Proceed to Drawer Cash Count</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              {activeTab === 'DENOMINATIONS' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('SUMMARY')}
                  className="min-h-[44px] px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all cursor-pointer"
                >
                  <span>Proceed to Cash &amp; Reconciliation</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              {activeTab === 'SUMMARY' && (
                isClosedLocked ? (
                  <div className="min-h-[44px] px-6 py-2.5 bg-amber-100 border border-amber-300 text-amber-800 rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-xs">
                    <Lock className="w-4 h-4 text-amber-700" />
                    <span>Shift Locked (Read-Only)</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-end gap-2">
                    {isZeroBillShift && (
                      <label className="flex items-start gap-2 max-w-md text-left bg-amber-50 border border-amber-300 text-amber-900 rounded-xl px-3 py-2 text-[11px] font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={confirmZeroBillClose}
                          onChange={(e) => setConfirmZeroBillClose(e.target.checked)}
                          className="mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                        />
                        <span>
                          <strong>0 POS Bills:</strong> This shift has 0 POS bills and LKR 0.00 sales. If opened by mistake, cancel or contact Owner to delete instead of entering a bank deposit. Check to confirm closing.
                        </span>
                      </label>
                    )}
                    {(isBankDepositExceeding || !isBankDepositValid || (isZeroBillShift && !confirmZeroBillClose)) && (
                      <p className="text-[11px] font-semibold text-rose-600 text-right max-w-md">
                        {isBankDepositExceeding
                          ? `Blocked: Bank deposit (${bankDepositAmount.toFixed(2)}) exceeds counted drawer cash (${totalDrawerCashCounted.toFixed(2)}).`
                          : !isBankDepositValid
                            ? 'Blocked: Enter a valid bank deposit amount (0 or up to counted drawer cash).'
                            : 'Blocked: Check the 0 POS Bills confirmation box above to close this shift.'}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsConfirmLockOpen(true)}
                      disabled={isSubmitting || isBankDepositExceeding || !isBankDepositValid || (isZeroBillShift && !confirmZeroBillClose)}
                      className="min-h-[44px] px-6 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-[14px] sm:text-[15px] font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 active:scale-95 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span>Closing Shift...</span>
                        </>
                      ) : (
                        <>
                          <LogOut className="w-5 h-5" />
                          <span>Submit Shift Handover &amp; Sign Out</span>
                        </>
                      )}
                    </button>
                  </div>
                )
              )}
            </div>
          </div>
        )}
      </div>

      {/* Confirm & Lock Shift Handover Modal */}
      {isConfirmLockOpen && !isSuccess && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-100">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto border border-slate-200 shadow-2xl p-4 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  Confirm &amp; Lock Shift Handover?
                </h4>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                  Once confirmed, this shift will be permanently closed and locked. You will not be able to return or modify drawer cash or Special Stock counts.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setIsConfirmLockOpen(false)}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                Go Back
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleFinalSubmit}
                className="px-5 py-2 rounded-xl text-xs sm:text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Locking Shift...</span>
                  </>
                ) : (
                  <span>Yes, Confirm &amp; Lock Shift</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
