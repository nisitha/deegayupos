'use client';

import { DeegayuTaskLayer } from "../../../components/layout/deegayu-task-layer";
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Banknote,
  CreditCard,
  ClipboardCheck,
  FileText,
  Plus,
  Search,
  CheckCircle2,
  Loader2,
  X,
  Package,
  Sparkles,
  Trash2,
  Lock,
  Eye,
  Building2,
  DollarSign,
  Filter,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  AlertTriangle,
  Tag,
} from 'lucide-react';
import type {
  GoodsReceivedNoteDto,
  PurchaseOrderDto,
  SupplierDto,
  GrnStatus,
  PurchaseOrderStatus,
} from '@pixelcraft/types';
import { useTenantBranch } from '../../../context/tenant-branch-context';
import { getCachedCatalogData } from '../../../lib/catalog-db';
import { supabase } from '../../../lib/supabase';
import { normalizeCatalogSearch } from '../../../lib/transfers-api';
import { loadBrandSearchCodes, expandBrandShortcodeQuery } from '../../../lib/brand-codes';
import {
  MotionPageShell,
  MotionStaggerGrid,
  MotionStaggerItem,
} from '../../../components/ui/motion-primitives';

const BRANCH_TO_WAREHOUSE: Record<string, string> = {
  '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54': '42f1fe9d-7e44-48eb-8eb0-10a6439b5619', // Alawwa
  'fa68e4a0-a515-44c8-a082-5b5590366658': '6e8904dd-b753-434e-a22d-2d8e428f0a02', // Dambadeniya
  '197693d6-4247-48df-b614-6fcde9e34f7d': '5f0f4a53-75d7-411e-be5c-337ff170da50', // Giriulla
};

const BRANCH_NAMES: Record<string, string> = {
  '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54': 'Alawwa',
  'fa68e4a0-a515-44c8-a082-5b5590366658': 'Dambadeniya',
  '197693d6-4247-48df-b614-6fcde9e34f7d': 'Giriulla',
};

const ALL_BRANCH_WAREHOUSES = [
  '42f1fe9d-7e44-48eb-8eb0-10a6439b5619', // Alawwa
  '6e8904dd-b753-434e-a22d-2d8e428f0a02', // Dambadeniya
  '5f0f4a53-75d7-411e-be5c-337ff170da50', // Giriulla
];

interface CatalogProductItem {
  id: string;
  name: string;
  sku: string;
  barcode?: string | null;
  costPrice: number;
  retailPrice: number;
}

interface GrnLineItemDetail {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  receivedQuantity: number;
  unitCost: number;
  subtotal: number;
  batchNumber?: string;
  expiryDate?: string;
}

export default function PurchasesPage() {
  const {
    business,
    isOwner,
    selectedBranchId,
    branches,
    canCreateGrn,
    assignedBranchIds,
    grnBranchIds,
    activeCashier,
    user,
  } = useTenantBranch();

  const [activeTab, setActiveTab] = useState<'GRN' | 'PO'>('GRN');

  // Primary Data
  const [grns, setGrns] = useState<GoodsReceivedNoteDto[]>([]);
  const [pos, setPos] = useState<PurchaseOrderDto[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<CatalogProductItem[]>([]);

  // Loading & Feedback
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterBranch, setFilterBranch] = useState<string>('ALL');
  const [filterSupplier, setFilterSupplier] = useState<string>('ALL');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 25;

  // View GRN Items Modal
  const [viewingGrn, setViewingGrn] = useState<GoodsReceivedNoteDto | null>(null);
  const [viewingGrnItems, setViewingGrnItems] = useState<GrnLineItemDetail[]>([]);
  const [loadingItems, setLoadingItems] = useState<boolean>(false);

  // New GRN Wizard State
  const [isGrnModalOpen, setIsGrnModalOpen] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [grnBranchId, setGrnBranchId] = useState<string>('');
  const [grnSupplierId, setGrnSupplierId] = useState<string>('');
  const [grnInvoiceNo, setGrnInvoiceNo] = useState<string>('');
  const [grnNotes, setGrnNotes] = useState<string>('');
  const [grnPaymentMethod, setGrnPaymentMethod] = useState<'CASH' | 'CHEQUE' | 'CREDIT' | 'BANK_TRANSFER'>('CASH');
  const [grnChequeNumber, setGrnChequeNumber] = useState<string>('');
  const [grnChequeDate, setGrnChequeDate] = useState<string>('');
  const [editingPaymentGrnId, setEditingPaymentGrnId] = useState<string | null>(null);
  const [editingPaymentMethod, setEditingPaymentMethod] = useState<'CASH' | 'CHEQUE' | 'CREDIT' | 'BANK_TRANSFER'>('CASH');
  const [editingPaymentReason, setEditingPaymentReason] = useState<string>('');
  const [savingPaymentMethod, setSavingPaymentMethod] = useState<boolean>(false);

  // Supplier Return Credit balances (Owner-only view)
  const [supplierCreditMap, setSupplierCreditMap] = useState<Record<string, number>>({});
  const [applyingCreditGrnId, setApplyingCreditGrnId] = useState<string | null>(null);
  const [applyingCreditAmount, setApplyingCreditAmount] = useState<string>('');
  const [applyingCreditNotes, setApplyingCreditNotes] = useState<string>('');
  const [savingApplyCredit, setSavingApplyCredit] = useState<boolean>(false);

  const loadSupplierCredits = useCallback(async () => {
    if (!isOwner) {
      setSupplierCreditMap({});
      return;
    }
    try {
      const { data, error } = await supabase
        .from('v_supplier_return_credit_balances')
        .select('supplier_id, available_credit');
      if (error || !data) {
        setSupplierCreditMap({});
        return;
      }
      const map: Record<string, number> = {};
      for (const row of data as any[]) {
        if (row.supplier_id) {
          map[row.supplier_id] = Number(row.available_credit || 0);
        }
      }
      setSupplierCreditMap(map);
    } catch {
      setSupplierCreditMap({});
    }
  }, [isOwner]);

  useEffect(() => {
    loadSupplierCredits();
  }, [loadSupplierCredits]);

  const handleApplyReturnCredit = async (g: any) => {
    const avail = Number(supplierCreditMap[g.supplierId] || 0);
    const appliedSoFar = Number(g.returnCreditApplied || 0);
    const remaining = Math.max(0, Number(g.totalCost || 0) - appliedSoFar);
    const maxAllowed = Math.min(avail, remaining);
    const amount = Math.round((parseFloat(applyingCreditAmount) || 0) * 100) / 100;
    if (amount <= 0 || amount > maxAllowed + 0.001) {
      alert(`Enter an amount between 0.01 and ${maxAllowed.toFixed(2)}.`);
      return;
    }
    setSavingApplyCredit(true);
    try {
      const { error } = await supabase.rpc('apply_supplier_credit_to_grn', {
        p_grn_id: g.id,
        p_amount: amount,
        p_notes: applyingCreditNotes.trim() || null,
      });
      if (error) throw error;

      // Recalculate linked CASH shift goods_purchased_paid so credit doesn't over-deduct drawer
      if (g.paymentMethod === 'CASH' && g.shiftId) {
        const [{ data: cashGrns }, { data: sh }] = await Promise.all([
          supabase
            .from('goods_received_notes')
            .select('total_cost, total_amount, return_credit_applied')
            .eq('shift_id', g.shiftId)
            .eq('payment_method', 'CASH'),
          supabase.from('cashier_shifts').select('*').eq('id', g.shiftId).maybeSingle(),
        ]);
        if (sh) {
          const newGoodsPaid = Math.round(
            (cashGrns || []).reduce(
              (acc: number, row: any) =>
                acc + Math.max(0, Number(row.total_cost ?? row.total_amount ?? 0) - Number(row.return_credit_applied || 0)),
              0
            ) * 100
          ) / 100;
          const shiftInflow =
            Number(sh.opening_float || 0) + Number(sh.pos_cash_sales || 0) + Number(sh.modaka_total_amount || 0);
          const newExpectedDrawer = Math.max(
            0,
            Math.round((shiftInflow - newGoodsPaid - Number(sh.other_expenses || 0) - Number(sh.banked_amount || 0)) * 100) / 100
          );
          const countedDrawer = Number(sh.counted_remaining_drawer_cash ?? sh.closing_drawer_float ?? 0);
          const newVariance = Math.round((countedDrawer - newExpectedDrawer) * 100) / 100;
          const newTallyStatus =
            Math.abs(newVariance) < 0.01 ? 'balanced' : newVariance > 0 ? 'excess' : 'shortage';
          const newSalaryDeduction = newVariance < 0 ? Math.abs(newVariance) : 0;
          await supabase
            .from('cashier_shifts')
            .update({
              goods_purchased_paid: newGoodsPaid,
              expected_remaining_drawer_cash: newExpectedDrawer,
              cash_variance: newVariance,
              tally_status: newTallyStatus,
              salary_deduction_amount: newSalaryDeduction,
            })
            .eq('id', sh.id);
        }
      }

      setApplyingCreditGrnId(null);
      setApplyingCreditAmount('');
      setApplyingCreditNotes('');
      setGrns((prev) =>
        prev.map((row) =>
          row.id === g.id
            ? { ...row, returnCreditApplied: Number((row as any).returnCreditApplied || 0) + amount }
            : row
        )
      );
      await loadSupplierCredits();
      alert(`Applied LKR ${amount.toLocaleString('en-LK', { minimumFractionDigits: 2 })} return credit to ${g.grnNumber}.`);
    } catch (err: any) {
      alert(err?.message || 'Failed to apply return credit.');
    } finally {
      setSavingApplyCredit(false);
    }
  };

  const handleChangeGrnPaymentMethod = async (g: any) => {
    const reason = editingPaymentReason.trim();
    if (!reason) {
      alert('Please enter a reason for changing the GRN payment method.');
      return;
    }
    const oldMethod = g.paymentMethod || 'CASH';
    const newMethod = editingPaymentMethod;
    if (oldMethod === newMethod) {
      setEditingPaymentGrnId(null);
      return;
    }
    setSavingPaymentMethod(true);
    try {
      const { error: grnErr } = await supabase
        .from('goods_received_notes')
        .update({
          payment_method: newMethod,
          updated_at: new Date().toISOString(),
        })
        .eq('id', g.id);
      if (grnErr) throw grnErr;

      // Recalculate linked shift totals when switching to/from CASH
      let recalculatedShiftId: string | null = null;
      if (g.shiftId && (oldMethod === 'CASH' || newMethod === 'CASH')) {
        const [{ data: cashGrns }, { data: sh }] = await Promise.all([
          supabase
            .from('goods_received_notes')
            .select('total_cost, total_amount, return_credit_applied')
            .eq('shift_id', g.shiftId)
            .eq('payment_method', 'CASH'),
          supabase.from('cashier_shifts').select('*').eq('id', g.shiftId).maybeSingle(),
        ]);

        if (sh) {
          const newGoodsPaid = Math.round(
            (cashGrns || []).reduce(
              (acc: number, row: any) =>
                acc + Math.max(0, Number(row.total_cost ?? row.total_amount ?? 0) - Number(row.return_credit_applied || 0)),
              0
            ) * 100
          ) / 100;
          const shiftInflow =
            Number(sh.opening_float || 0) +
            Number(sh.pos_cash_sales || 0) +
            Number(sh.modaka_total_amount || 0);
          const newExpectedDrawer = Math.max(
            0,
            Math.round((shiftInflow - newGoodsPaid - Number(sh.other_expenses || 0) - Number(sh.banked_amount || 0)) * 100) / 100
          );
          const countedDrawer = Number(sh.counted_remaining_drawer_cash ?? sh.closing_drawer_float ?? 0);
          const newVariance = Math.round((countedDrawer - newExpectedDrawer) * 100) / 100;
          const newTallyStatus =
            Math.abs(newVariance) < 0.01 ? 'balanced' : newVariance > 0 ? 'excess' : 'shortage';
          const newSalaryDeduction = newVariance < 0 ? Math.abs(newVariance) : 0;
          const fixNote = `[Owner Audit Fix: ${g.grnNumber} payment ${oldMethod} -> ${newMethod} | Goods Paid Out -> ${newGoodsPaid.toFixed(2)} | Reason: ${reason}]`;
          const updatedNotes = sh.handover_notes ? `${sh.handover_notes}\n${fixNote}` : fixNote;

          await supabase
            .from('cashier_shifts')
            .update({
              goods_purchased_paid: newGoodsPaid,
              expected_remaining_drawer_cash: newExpectedDrawer,
              cash_variance: newVariance,
              tally_status: newTallyStatus,
              salary_deduction_amount: newSalaryDeduction,
              handover_notes: updatedNotes,
            })
            .eq('id', sh.id);
          recalculatedShiftId = sh.id;
        }
      }

      await supabase.from('audit_logs').insert({
        tenant_id: business?.id || null,
        user_id: user?.id || null,
        action: 'OWNER_CHANGE_GRN_PAYMENT_METHOD',
        entity_type: 'goods_received_notes',
        entity_id: g.id,
        details: {
          grn_id: g.id,
          grn_number: g.grnNumber,
          branch_id: g.branchId,
          old_payment_method: oldMethod,
          new_payment_method: newMethod,
          shift_id: recalculatedShiftId,
          reason,
        },
      });

      setGrns((prev) =>
        prev.map((row) => (row.id === g.id ? { ...row, paymentMethod: newMethod } : row))
      );
      setEditingPaymentGrnId(null);
      setEditingPaymentReason('');
    } catch (err: any) {
      alert(err?.message || 'Failed to change GRN payment method');
    } finally {
      setSavingPaymentMethod(false);
    }
  };
  const [grnItems, setGrnItems] = useState<
    {
      productId: string;
      productName: string;
      productSku: string;
      receivedQuantity: number;
      unitCost: number;
      retailPrice: number;
      originalUnitCost: number;
      originalRetailPrice: number;
      batchNumber: string;
      expiryDate: string;
    }[]
  >([]);

  // Product Picker inside Wizard
  const [productSearchTerm, setProductSearchTerm] = useState<string>('');
  const [selectedProduct, setSelectedProduct] = useState<CatalogProductItem | null>(null);
  const [newQty, setNewQty] = useState<number>(10);
  const [newCost, setNewCost] = useState<number>(0);
  const [newRetail, setNewRetail] = useState<number>(0);
  const [newBatch, setNewBatch] = useState<string>('BATCH-' + new Date().getFullYear());
  const [newExpiry, setNewExpiry] = useState<string>('2028-12-31');

  // Quick Add Supplier Modal
  const [isQuickSupplierOpen, setIsQuickSupplierOpen] = useState<boolean>(false);
  const [quickSupName, setQuickSupName] = useState<string>('');
  const [quickSupPhone, setQuickSupPhone] = useState<string>('');
  const [quickSupCode, setQuickSupCode] = useState<string>('');
  const [isSavingSupplier, setIsSavingSupplier] = useState<boolean>(false);

  // Live Branch Stock Tracking
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [branchStockMap, setBranchStockMap] = useState<Record<string, number>>({});
  const [, setLoadingStock] = useState<boolean>(false);

  // Effective GRN Receiving Branch & Warehouse
  const effectiveGrnBranchId = isOwner
    ? (grnBranchId || selectedBranchId || '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54')
    : (selectedBranchId || grnBranchIds[0] || '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54');
  const effectiveGrnWarehouseId = BRANCH_TO_WAREHOUSE[effectiveGrnBranchId] || '42f1fe9d-7e44-48eb-8eb0-10a6439b5619';
  const effectiveBranchName = BRANCH_NAMES[effectiveGrnBranchId] || 'Branch';

  // Quick Add Catalog Item Sub-Modal State
  const [isQuickProductOpen, setIsQuickProductOpen] = useState<boolean>(false);
  const [quickProdName, setQuickProdName] = useState<string>('');
  const [quickProdSku, setQuickProdSku] = useState<string>('');
  const [quickProdBarcode, setQuickProdBarcode] = useState<string>('');
  const [quickProdCategoryId, setQuickProdCategoryId] = useState<string>('');
  const [quickProdCost, setQuickProdCost] = useState<number>(0);
  const [quickProdRetail, setQuickProdRetail] = useState<number>(0);
  const [quickProdUnit, setQuickProdUnit] = useState<string>('pcs');
  const [isSavingProduct, setIsSavingProduct] = useState<boolean>(false);
  const [lastAddedProductId, setLastAddedProductId] = useState<string | null>(null);
  const productSearchInputRef = useRef<HTMLInputElement | null>(null);

  const openQuickAddProduct = useCallback((presetTerm = '') => {
    const defaultSku = `SKU-${Date.now().toString().slice(-6)}`;
    const cleanTerm = (presetTerm || productSearchTerm || '').replace(/[\r\n]+/g, '').trim();
    const isNumericBarcode = /^\d{4,}$/.test(cleanTerm);

    setQuickProdName(isNumericBarcode ? '' : cleanTerm);
    setQuickProdBarcode(isNumericBarcode ? cleanTerm : '');
    setQuickProdSku(defaultSku);
    setQuickProdCategoryId(categories[0]?.id || '');
    setQuickProdCost(0);
    setQuickProdRetail(0);
    setQuickProdUnit('pcs');
    setIsQuickProductOpen(true);
  }, [productSearchTerm, categories]);

  const fetchBranchStock = useCallback(async (warehouseId: string) => {
    if (!warehouseId) return;
    setLoadingStock(true);
    try {
      const { data, error } = await supabase
        .from('stock_levels')
        .select('product_id, quantity_on_hand')
        .eq('warehouse_id', warehouseId);

      if (!error && data) {
        const stockMap: Record<string, number> = {};
        data.forEach((row: any) => {
          stockMap[row.product_id] = Number(row.quantity_on_hand || 0);
        });
        setBranchStockMap(stockMap);
      }
    } catch (err) {
      console.warn('Error fetching branch stock levels:', err);
    } finally {
      setLoadingStock(false);
    }
  }, []);

  useEffect(() => {
    if (isGrnModalOpen && effectiveGrnWarehouseId) {
      fetchBranchStock(effectiveGrnWarehouseId);
    }
  }, [isGrnModalOpen, effectiveGrnWarehouseId, fetchBranchStock]);

  // Sync initial Branch
  useEffect(() => {
    if (selectedBranchId && selectedBranchId !== 'ALL') {
      setFilterBranch(selectedBranchId);
      setGrnBranchId(selectedBranchId);
    } else if (branches.length > 0) {
      setGrnBranchId(branches[0]?.id || '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54');
    }
  }, [selectedBranchId, branches]);

  // Robust, Flat Data Loading (Guaranteed to finish without hanging)
  const fetchData = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    try {
      // 1. Parallel queries to fetch flat tables (avoids fragile PostgREST relation embeds)
      const [grnResult, poResult, supResult, catResult] = await Promise.all([
        supabase
          .from('goods_received_notes')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('purchase_orders')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('suppliers')
          .select('*')
          .order('name', { ascending: true }),
        supabase
          .from('categories')
          .select('id, name')
          .order('name', { ascending: true }),
      ]);

      if (catResult.data && catResult.data.length > 0) {
        setCategories(catResult.data.map((c: any) => ({ id: c.id, name: c.name })));
      }

      // 2. Map suppliers
      let loadedSuppliers: SupplierDto[] = [];
      if (supResult.data && supResult.data.length > 0) {
        loadedSuppliers = supResult.data.map((s: any) => ({
          id: s.id,
          tenantId: s.tenant_id || '0fef1423-5d89-4147-8af8-17c7e641c88a',
          name: s.name,
          code: s.code || `SUP-${s.id.slice(0, 4)}`,
          phone: s.phone,
          status: s.status || 'ACTIVE',
          createdAt: s.created_at || new Date().toISOString(),
          updatedAt: s.updated_at || new Date().toISOString(),
        }));
        setSuppliers(loadedSuppliers);
        setGrnSupplierId((prev) => prev || loadedSuppliers[0]?.id || '');
      }

      // Create lookup dictionary for suppliers
      const supMap = new Map<string, string>();
      loadedSuppliers.forEach((s) => supMap.set(s.id, s.name));

      // 3. Map GRNs with flat client-side relational joining
      if (grnResult.data && grnResult.data.length > 0) {
        const mappedGrns: GoodsReceivedNoteDto[] = grnResult.data.map((g: any) => {
          const sName = supMap.get(g.supplier_id) || 'Ayurvedic Supplier';
          return {
            id: g.id,
            tenantId: g.tenant_id || '0fef1423-5d89-4147-8af8-17c7e641c88a',
            branchId: g.branch_id || '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54',
            warehouseId: g.warehouse_id || '42f1fe9d-7e44-48eb-8eb0-10a6439b5619',
            supplierId: g.supplier_id || '',
            supplierName: sName,
            grnNumber: g.grn_number || g.grnNumber || 'GRN-SYS',
            supplierInvoiceNo: g.supplier_invoice_no || g.supplierInvoiceNo || undefined,
            receivedDate: g.received_date || g.created_at || new Date().toISOString(),
            status: (g.status || 'RECEIVED') as GrnStatus,
            totalCost: Number(g.total_cost || g.total_amount || 0),
            paymentMethod: g.payment_method || 'CASH',
            chequeNumber: g.cheque_number || undefined,
            chequeDate: g.cheque_date || undefined,
            chequeStatus: g.cheque_status || undefined,
            shiftId: g.shift_id || undefined,
            createdAt: g.created_at || new Date().toISOString(),
            updatedAt: g.updated_at || new Date().toISOString(),
            items: [],
          };
        });
        setGrns(mappedGrns);
      }

      // 4. Map Purchase Orders
      if (poResult.data && poResult.data.length > 0) {
        const mappedPos: PurchaseOrderDto[] = poResult.data.map((p: any) => ({
          id: p.id,
          tenantId: p.tenant_id || '0fef1423-5d89-4147-8af8-17c7e641c88a',
          branchId: p.branch_id || '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54',
          supplierId: p.supplier_id || '',
          supplierName: supMap.get(p.supplier_id) || 'Ayurvedic Supplier',
          poNumber: p.po_number || p.poNumber || 'PO-SYS',
          orderDate: p.order_date || p.created_at || new Date().toISOString(),
          status: (p.status || 'DRAFT') as PurchaseOrderStatus,
          subtotal: Number(p.subtotal || p.total_amount || 0),
          taxAmount: Number(p.tax_amount || 0),
          totalAmount: Number(p.total_amount || 0),
          createdAt: p.created_at || new Date().toISOString(),
          updatedAt: p.updated_at || new Date().toISOString(),
          items: [],
        }));
        setPos(mappedPos);
      }

      // 5. Load full Catalog Products for autocomplete & barcode scanning (live DB + IndexedDB fallback)
      loadBrandSearchCodes();
      try {
        const cached = await getCachedCatalogData<CatalogProductItem>('deegayu');
        if (cached && cached.products && cached.products.length > 50) {
          setCatalogProducts(cached.products);
        }

        // Always fetch fresh full catalog in parallel 1,000-row range batches (bypasses PostgREST 1,000-row cap)
        const batchRanges = [
          [0, 999],
          [1000, 1999],
          [2000, 2999],
          [3000, 3999],
          [4000, 4999],
        ] as const;

        const batchResponses = await Promise.all(
          batchRanges.map(([from, to]) =>
            supabase
              .from('products')
              .select('id, name, sku, barcode, cost_price, retail_price')
              .eq('is_active', true)
              .order('name', { ascending: true })
              .range(from, to)
          )
        );

        const allProds: any[] = [];
        for (const res of batchResponses) {
          if (res.data && res.data.length > 0) {
            allProds.push(...res.data);
          }
        }

        if (allProds.length > 0) {
          setCatalogProducts(
            allProds.map((p: any) => ({
              id: p.id,
              name: p.name,
              sku: p.sku || '',
              barcode: p.barcode || null,
              costPrice: Number(p.cost_price || 0),
              retailPrice: Number(p.retail_price || 0),
            }))
          );
        }
      } catch (catErr) {
        console.warn('Catalog load note in purchases:', catErr);
      }
    } catch (err) {
      console.error('Failed to load procurement records:', err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Branch-Scoped GRN Filtering & Search Logic
  const filteredGrns = useMemo(() => {
    return grns.filter((g) => {
      // Branch enforcement: If non-owner, restrict to assigned branches
      if (!isOwner && assignedBranchIds.length > 0) {
        if (!assignedBranchIds.includes(g.branchId)) return false;
      }

      // Branch filter selector
      if (filterBranch !== 'ALL' && g.branchId !== filterBranch) {
        return false;
      }

      // Supplier filter selector
      if (filterSupplier !== 'ALL' && g.supplierId !== filterSupplier) {
        return false;
      }

      // Search keyword
      if (searchQuery.trim()) {
        const term = searchQuery.toLowerCase().trim();
        const grnNum = (g.grnNumber || '').toLowerCase();
        const supInv = (g.supplierInvoiceNo || '').toLowerCase();
        const supName = (g.supplierName || '').toLowerCase();
        if (!grnNum.includes(term) && !supInv.includes(term) && !supName.includes(term)) {
          return false;
        }
      }

      return true;
    });
  }, [grns, isOwner, assignedBranchIds, filterBranch, filterSupplier, searchQuery]);

  // Pagination Slice
  const totalPages = Math.max(1, Math.ceil(filteredGrns.length / pageSize));
  const paginatedGrns = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredGrns.slice(start, start + pageSize);
  }, [filteredGrns, currentPage, pageSize]);

  // Dynamic KPI Metrics across filtered dataset
  const kpis = useMemo(() => {
    const totalCount = filteredGrns.length;
    const totalValue = filteredGrns.reduce((acc, g) => acc + (Number(g.totalCost) || 0), 0);
    const avgValue = totalCount > 0 ? Math.round(totalValue / totalCount) : 0;
    return { totalCount, totalValue, avgValue };
  }, [filteredGrns]);

  // Load GRN line items when "View Items" is clicked
  const handleOpenGrnDetails = async (grn: GoodsReceivedNoteDto) => {
    setViewingGrn(grn);
    setLoadingItems(true);
    setViewingGrnItems([]);
    try {
      const { data: itemsData, error } = await supabase
        .from('goods_received_note_items')
        .select('*')
        .eq('grn_id', grn.id);

      if (!error && itemsData) {
        const productLookup = new Map<string, { name: string; sku: string }>();
        catalogProducts.forEach((p) => productLookup.set(p.id, { name: p.name, sku: p.sku }));

        const mappedItems: GrnLineItemDetail[] = itemsData.map((item: any) => {
          const prodInfo = productLookup.get(item.product_id);
          return {
            id: item.id,
            productId: item.product_id,
            productName: prodInfo?.name || `Item (${item.product_id.slice(0, 8)})`,
            sku: prodInfo?.sku || 'SKU-MED',
            receivedQuantity: Number(item.received_quantity || 1),
            unitCost: Number(item.unit_cost || 0),
            subtotal: Number(item.subtotal || 0),
            batchNumber: item.batch_number || undefined,
            expiryDate: item.expiry_date ? item.expiry_date.slice(0, 10) : undefined,
          };
        });
        setViewingGrnItems(mappedItems);
      }
    } catch (err) {
      console.warn('Error loading GRN items:', err);
    } finally {
      setLoadingItems(false);
    }
  };

  const matchedGrnBrandCode = useMemo(() => {
    const clean = productSearchTerm.replace(/[\r\n]+/g, '').trim();
    return expandBrandShortcodeQuery(clean).matchedCode;
  }, [productSearchTerm]);

  // Live Duplicate-Check Suggestions inside "Add New Catalog Item" modal
  const quickProdNameMatches = useMemo(() => {
    const raw = quickProdName.trim().toLowerCase();
    if (raw.length < 2) return [];
    const { expandedQuery } = expandBrandShortcodeQuery(raw);
    const normTerm = normalizeCatalogSearch(expandedQuery);
    const tokens = normTerm.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];

    return catalogProducts
      .filter((p) => {
        const normName = normalizeCatalogSearch(p.name || '');
        const normSku = normalizeCatalogSearch(p.sku || '');
        if (normName.includes(normTerm) || normSku.includes(normTerm)) return true;
        if (tokens.length > 1) {
          const combined = `${normName} ${normSku}`;
          return tokens.every((t) => combined.includes(t));
        }
        return false;
      })
      .slice(0, 8);
  }, [catalogProducts, quickProdName]);

  const quickProdBarcodeMatch = useMemo(() => {
    const clean = quickProdBarcode.replace(/[\r\n]+/g, '').trim().toLowerCase();
    if (clean.length < 3) return null;
    return (
      catalogProducts.find(
        (p) =>
          (p.barcode || '').trim().toLowerCase() === clean ||
          (p.sku || '').trim().toLowerCase() === clean
      ) || null
    );
  }, [catalogProducts, quickProdBarcode]);

  // Product Autocomplete Filter (Name, SKU, Barcode, Phonetic & Company Shortcode with multi-token AND matching)
  const filteredCatalogProducts = useMemo(() => {
    const rawTerm = productSearchTerm.replace(/[\r\n]+/g, '').trim().toLowerCase();
    if (!rawTerm) return [];

    const { expandedQuery } = expandBrandShortcodeQuery(rawTerm);
    const normTerm = normalizeCatalogSearch(expandedQuery);
    const tokens = normTerm.split(/\s+/).filter(Boolean);

    const matches = catalogProducts.filter((p) => {
      const name = (p.name || '').toLowerCase();
      const sku = (p.sku || '').toLowerCase();
      const barcode = (p.barcode || '').trim().toLowerCase();

      // Exact raw barcode or SKU match
      if (barcode === rawTerm || sku === rawTerm) return true;

      const normName = normalizeCatalogSearch(name);
      const normSku = normalizeCatalogSearch(sku);

      if (normName.includes(normTerm) || normSku.includes(normTerm) || barcode.includes(rawTerm)) {
        return true;
      }

      if (tokens.length > 1) {
        const combined = `${normName} ${normSku} ${barcode}`;
        return tokens.every((t) => combined.includes(t));
      }

      return false;
    });
    // Prioritize exact barcode or SKU matches at the top
    matches.sort((a, b) => {
      const aExact =
        (a.barcode || '').trim().toLowerCase() === rawTerm ||
        (a.sku || '').trim().toLowerCase() === rawTerm;
      const bExact =
        (b.barcode || '').trim().toLowerCase() === rawTerm ||
        (b.sku || '').trim().toLowerCase() === rawTerm;
      if (aExact && !bExact) return -1;
      if (!aExact && bExact) return 1;
      return 0;
    });
    return matches.slice(0, 100);
  }, [catalogProducts, productSearchTerm]);

  // Helper: Directly add a catalog product (or increment qty by +1 and move to top if already in GRN list)
  const addProductToGrnList = useCallback(
    (product: CatalogProductItem, qtyToAdd = 1) => {
      setGrnItems((prev) => {
        const existingIndex = prev.findIndex((item) => item.productId === product.id);
        if (existingIndex >= 0) {
          const existing = prev[existingIndex]!;
          const updated = {
            ...existing,
            receivedQuantity: Number(existing.receivedQuantity || 0) + qtyToAdd,
          };
          const others = prev.filter((_, idx) => idx !== existingIndex);
          return [updated, ...others];
        }
        return [
          {
            productId: product.id,
            productName: product.name,
            productSku: product.sku,
            receivedQuantity: qtyToAdd,
            unitCost: Number(product.costPrice || 0),
            retailPrice: Number(product.retailPrice || 0),
            originalUnitCost: Number(product.costPrice || 0),
            originalRetailPrice: Number(product.retailPrice || 0),
            batchNumber: newBatch,
            expiryDate: newExpiry,
          },
          ...prev,
        ];
      });

      setSelectedProduct(null);
      setProductSearchTerm('');
      setLastAddedProductId(product.id);
      setFeedback({
        type: 'success',
        text: `Added "${product.name}" to GRN receiving list.`,
      });
      setTimeout(() => {
        productSearchInputRef.current?.focus();
      }, 20);
    },
    [newBatch, newExpiry]
  );

  // Add line item to GRN Wizard
  const handleAddGrnLine = () => {
    if (!selectedProduct) return;
    addProductToGrnList(selectedProduct, Number(newQty) || 1);
    setNewQty(10);
    setNewCost(0);
    setNewRetail(0);
  };

  const handleRemoveGrnLine = (index: number) => {
    setGrnItems((prev) => prev.filter((_, i) => i !== index));
  };

  // Quick Add Supplier Action
  const handleQuickAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickSupName.trim()) return;

    try {
      setIsSavingSupplier(true);
      const newSupId = crypto.randomUUID();
      const code = quickSupCode.trim() || `SUP-${Date.now().toString().slice(-4)}`;

      const { error } = await supabase.from('suppliers').insert({
        id: newSupId,
        tenant_id: '0fef1423-5d89-4147-8af8-17c7e641c88a',
        name: quickSupName.trim(),
        code,
        phone: quickSupPhone.trim() || undefined,
        status: 'ACTIVE',
      });

      if (error) {
        throw new Error(error.message);
      }

      const newSup: SupplierDto = {
        id: newSupId,
        tenantId: '0fef1423-5d89-4147-8af8-17c7e641c88a',
        name: quickSupName.trim(),
        code,
        phone: quickSupPhone.trim() || undefined,
        status: 'ACTIVE',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setSuppliers((prev) => [newSup, ...prev]);
      setGrnSupplierId(newSupId);
      setIsQuickSupplierOpen(false);
      setQuickSupName('');
      setQuickSupPhone('');
      setQuickSupCode('');
      setFeedback({ type: 'success', text: `Supplier "${newSup.name}" added successfully.` });
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to add supplier');
    } finally {
      setIsSavingSupplier(false);
    }
  };

  // Quick Add Catalog Item Action
  const handleQuickAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickProdName.trim()) return;

    try {
      setIsSavingProduct(true);
      const newProdId = crypto.randomUUID();
      const trimmedName = quickProdName.trim();
      const trimmedBarcode = quickProdBarcode.replace(/[\r\n]+/g, '').trim();
      const sku = quickProdSku.trim() || `SKU-${Date.now().toString().slice(-6)}`;
      const slug =
        trimmedName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '') || `prod-${Date.now().toString().slice(-6)}`;
      const costPrice = Number(quickProdCost) || 0;
      const retailPrice = Number(quickProdRetail) || 0;

      // 1. Insert product into public.products
      const { error: prodErr } = await supabase.from('products').insert({
        id: newProdId,
        tenant_id: '0fef1423-5d89-4147-8af8-17c7e641c88a',
        name: trimmedName,
        slug,
        sku,
        barcode: trimmedBarcode || null,
        cost_price: costPrice,
        retail_price: retailPrice,
        category_id: quickProdCategoryId || null,
        is_active: true,
        is_track_stock: true,
        alert_quantity: 5,
      });

      if (prodErr) {
        throw new Error(prodErr.message);
      }

      // 2. Initialize stock_levels with quantity_on_hand = 0 for all 3 branch warehouses
      const initialStockRows = ALL_BRANCH_WAREHOUSES.map((wId) => ({
        id: crypto.randomUUID(),
        tenant_id: '0fef1423-5d89-4147-8af8-17c7e641c88a',
        warehouse_id: wId,
        product_id: newProdId,
        quantity_on_hand: 0,
        quantity_reserved: 0,
        reorder_point: 5,
      }));

      const { error: stockErr } = await supabase
        .from('stock_levels')
        .upsert(
          initialStockRows.map((row) => ({ ...row, updated_at: new Date().toISOString() })),
          { onConflict: 'warehouse_id,product_id' }
        );
      if (stockErr) {
        console.warn('Initial stock levels insertion warning:', stockErr.message);
      }

      // 3. Update local catalog and stock map
      const newCatalogItem: CatalogProductItem = {
        id: newProdId,
        name: trimmedName,
        sku,
        barcode: trimmedBarcode || null,
        costPrice,
        retailPrice,
      };

      setCatalogProducts((prev) => [newCatalogItem, ...prev]);
      setBranchStockMap((prev) => ({ ...prev, [newProdId]: 0 }));

      // 4. Automatically add the newly created product to the active GRN Receiving Items list
      addProductToGrnList(newCatalogItem, 1);

      // 5. Close sub-modal and feedback
      setIsQuickProductOpen(false);
      setQuickProdName('');
      setQuickProdSku('');
      setQuickProdBarcode('');
      setFeedback({
        type: 'success',
        text: `Product "${trimmedName}" created and added to GRN Receiving Items! Initialized with 0 stock across all 3 branches.`,
      });
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to add product');
    } finally {
      setIsSavingProduct(false);
    }
  };

  // Submit End-to-End GRN & Physical Stock Receiving
  const handlePostGrn = async (e: React.FormEvent) => {
    e.preventDefault();

    // Verify permission
    if (!canCreateGrn) {
      alert('Access restricted: GRN entry is permitted for designated branch stock officers only.');
      return;
    }
    if (grnItems.length === 0) {
      alert('Please add at least one product line item to receive.');
      return;
    }
    if (!grnSupplierId) {
      alert('Please select a supplier.');
      return;
    }

    if (grnPaymentMethod === 'CHEQUE') {
      if (!grnChequeNumber.trim()) {
        alert('Please enter the Cheque Number.');
        return;
      }
      if (!grnChequeDate.trim()) {
        alert('Please select the Cheque Due Date.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const newGrnId = crypto.randomUUID();
      const newGrnNumber = `GRN-${Date.now().toString().slice(-6)}`;
      const effectiveBranch = isOwner
        ? (grnBranchId || selectedBranchId || '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54')
        : (selectedBranchId || grnBranchIds[0] || '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54');
      const effectiveWarehouse = BRANCH_TO_WAREHOUSE[effectiveBranch] || '42f1fe9d-7e44-48eb-8eb0-10a6439b5619';
      const receivedBy = activeCashier?.id || user?.id || '96b2747b-9d22-4266-94ce-b035fadef498';
      const totalCost = grnItems.reduce((acc, i) => acc + Number(i.receivedQuantity) * Number(i.unitCost), 0);

      // Resolve active open shift if paid by Cash from register drawer
      let activeShiftIdForGrn: string | null = null;
      if (grnPaymentMethod === 'CASH') {
        try {
          const { data: openShift } = await supabase
            .from('cashier_shifts')
            .select('id')
            .eq('branch_id', effectiveBranch)
            .eq('status', 'open')
            .order('started_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (openShift?.id) {
            activeShiftIdForGrn = openShift.id;
          }
        } catch (shiftErr) {
          console.warn('Could not resolve active shift for cash GRN:', shiftErr);
        }
      }

      // 1. Insert into goods_received_notes
      const { error: grnErr } = await supabase.from('goods_received_notes').insert({
        id: newGrnId,
        tenant_id: '0fef1423-5d89-4147-8af8-17c7e641c88a',
        branch_id: effectiveBranch,
        warehouse_id: effectiveWarehouse,
        supplier_id: grnSupplierId,
        grn_number: newGrnNumber,
        supplier_invoice_no: grnInvoiceNo.trim() || undefined,
        received_date: new Date().toISOString(),
        status: 'RECEIVED',
        total_cost: totalCost,
        received_by_user_id: receivedBy,
        notes: grnNotes.trim() || undefined,
        payment_method: grnPaymentMethod,
        cheque_number: grnPaymentMethod === 'CHEQUE' ? grnChequeNumber.trim() : null,
        cheque_date: grnPaymentMethod === 'CHEQUE' ? grnChequeDate.trim() : null,
        cheque_status: grnPaymentMethod === 'CHEQUE' ? 'PENDING' : null,
        shift_id: grnPaymentMethod === 'CASH' ? activeShiftIdForGrn : null,
      });

      if (grnErr) {
        throw new Error(`Failed to save GRN: ${grnErr.message}`);
      }

      // 2. Insert line items into goods_received_note_items
      const itemsToInsert = grnItems.map((item) => ({
        id: crypto.randomUUID(),
        tenant_id: '0fef1423-5d89-4147-8af8-17c7e641c88a',
        grn_id: newGrnId,
        product_id: item.productId,
        received_quantity: Number(item.receivedQuantity),
        unit_cost: Number(item.unitCost),
        batch_number: item.batchNumber || undefined,
        expiry_date: item.expiryDate ? new Date(item.expiryDate).toISOString() : undefined,
        subtotal: Number(item.receivedQuantity) * Number(item.unitCost),
      }));

      const { error: itemsErr } = await supabase.from('goods_received_note_items').insert(itemsToInsert);
      if (itemsErr) {
        console.warn('GRN items insert note:', itemsErr.message);
      }

      // 3. Create multi-batch row via RPC (syncs stock_levels automatically) and update product cost/retail price
      let updatedPriceCount = 0;
      for (let idx = 0; idx < grnItems.length; idx++) {
        const item = grnItems[idx]!;
        const grnItemRow = itemsToInsert[idx]!;
        try {
          let batchSynced = false;
          if (!itemsErr && grnItemRow.id) {
            const { error: batchErr } = await supabase.rpc('create_batch_from_grn_item', {
              p_grn_item_id: grnItemRow.id,
              p_selling_price: Number(item.retailPrice ?? item.originalRetailPrice ?? 0) || null,
              p_source_type: 'GRN',
              p_notes: `Posted via ${newGrnNumber}`,
            });
            if (!batchErr) {
              batchSynced = true;
            } else {
              console.warn('[GRN] create_batch_from_grn_item fallback:', batchErr.message);
            }
          }

          if (!batchSynced) {
            const { data: existingStock } = await supabase
              .from('stock_levels')
              .select('id, quantity_on_hand')
              .eq('warehouse_id', effectiveWarehouse)
              .eq('product_id', item.productId)
              .maybeSingle();

            const currentQty = Number(existingStock?.quantity_on_hand || 0);
            const newOnHand = currentQty + Number(item.receivedQuantity);
            if (existingStock) {
              await supabase
                .from('stock_levels')
                .update({
                  quantity_on_hand: newOnHand,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', existingStock.id);
            } else {
              await supabase.from('stock_levels').upsert(
                {
                  id: crypto.randomUUID(),
                  tenant_id: '0fef1423-5d89-4147-8af8-17c7e641c88a',
                  branch_id: effectiveBranch,
                  warehouse_id: effectiveWarehouse,
                  product_id: item.productId,
                  quantity_on_hand: newOnHand,
                  quantity_reserved: 0,
                  reorder_point: 5,
                  updated_at: new Date().toISOString(),
                },
                { onConflict: 'warehouse_id,product_id' }
              );
            }
          }

          // Update product prices
          const priceChanged =
            Number(item.unitCost) !== Number(item.originalUnitCost) ||
            Number(item.retailPrice) !== Number(item.originalRetailPrice);
          const prodUpdate: Record<string, unknown> = {
            cost_price: Number(item.unitCost),
            updated_at: new Date().toISOString(),
          };
          if (item.retailPrice && item.retailPrice > 0) {
            prodUpdate.retail_price = Number(item.retailPrice);
          }
          const { error: prodErr } = await supabase.from('products').update(prodUpdate).eq('id', item.productId);
          if (!prodErr && priceChanged) {
            updatedPriceCount += 1;
          }
        } catch (stockErr) {
          console.warn(`Stock update note for ${item.productId}:`, stockErr);
        }
      }

      // 4. Immediate near-expiry alert check (<= 7 days) with deduplication
      try {
        const today = new Date();
        const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
        const urgentItems = itemsToInsert.filter((_row, idx) => {
          const expStr = grnItems[idx]?.expiryDate;
          if (!expStr) return false;
          const d = new Date(expStr);
          const expUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
          const daysLeft = Math.round((expUtc - todayUtc) / 86400000);
          return daysLeft <= 7;
        });

        if (urgentItems.length > 0) {
          const branchLabel = BRANCH_NAMES[effectiveBranch] || 'Branch';
          for (const u of urgentItems) {
            const expD = new Date(u.expiry_date || '');
            const daysLeft = Math.round(
              (Date.UTC(expD.getUTCFullYear(), expD.getUTCMonth(), expD.getUTCDate()) - todayUtc) / 86400000
            );
            const threshold = daysLeft < 0 ? 'expired' : '7_days';
            await supabase.from('expiry_notification_logs').upsert(
              {
                grn_item_id: u.id,
                branch_id: effectiveBranch,
                threshold,
                sent_at: new Date().toISOString(),
              },
              { onConflict: 'grn_item_id,threshold' }
            );
          }

          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted' &&
            'serviceWorker' in navigator
          ) {
            const reg = await navigator.serviceWorker.ready;
            await reg.showNotification(`Urgent Expiry Alert — ${branchLabel}`, {
              body: `${urgentItems.length} item(s) received in ${newGrnNumber} expire within 7 days or are already expired.`,
              icon: '/icon.svg',
              tag: `grn-expiry-${newGrnId}`,
              data: { url: '/dashboard/#expiring-stock-widget' },
            });
          }
        }
      } catch (expiryAlertErr) {
        console.warn('Immediate expiry alert note:', expiryAlertErr);
      }

      setFeedback({
        type: 'success',
        text: `GRN ${newGrnNumber} posted successfully! Stock levels updated in ${BRANCH_NAMES[effectiveBranch] || 'Branch'}.${updatedPriceCount > 0
          ? ` ${updatedPriceCount} product price${updatedPriceCount === 1 ? '' : 's'} updated.`
          : ''
          }`,
      });
      // Direct local stock update for instantaneous reactivity
      setBranchStockMap((prev) => {
        const next = { ...prev };
        grnItems.forEach((i) => {
          next[i.productId] = (next[i.productId] || 0) + Number(i.receivedQuantity || 0);
        });
        return next;
      });
      setIsGrnModalOpen(false);
      setGrnItems([]);
      setGrnInvoiceNo('');
      setGrnNotes('');
      setGrnPaymentMethod('CASH');
      setGrnChequeNumber('');
      setGrnChequeDate('');
      await Promise.all([fetchData(true), fetchBranchStock(effectiveWarehouse)]);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Error receiving GRN');
    } finally {
      setIsSubmitting(false);
    }
  };

  const grnTotalCost = useMemo(() => {
    return grnItems.reduce((acc, i) => acc + Number(i.receivedQuantity) * Number(i.unitCost), 0);
  }, [grnItems]);

  const formatLkr = (num: number) => {
    return `LKR ${Number(num || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  return (
    <MotionPageShell className="h-full w-full flex flex-col overflow-hidden bg-[#EEF2F7] select-none">
      {/* Toast Notification */}
      {feedback && (
        <div
          className={`fixed top-8 left-1/2 -translate-x-1/2 z-50 text-xs font-semibold px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-150 ${feedback.type === 'success'
            ? 'bg-slate-900 text-white border border-slate-700'
            : 'bg-rose-900 text-white border border-rose-700'
            }`}
        >
          {feedback.type === 'success' ? (
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
          )}
          <span>{feedback.text}</span>
          <button
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-white ml-2 text-xs"
          >
            ✕
          </button>
        </div>
      )}

      {/* Top Header */}
      <div className="px-3 sm:px-6 py-4 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0 bg-white">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#EA580C] border border-orange-200/80 flex items-center justify-center font-bold text-sm shrink-0 shadow-xs">
            <ClipboardCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                Purchases & Goods Received Notes (GRN)
              </h1>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Multi-branch supplier procurement ledger, stock receiving verification, and cost tracking.
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => fetchData(true)}
            disabled={isLoading || isRefreshing}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#EA580C]' : ''}`} />
            <span>Refresh</span>
          </button>

          {canCreateGrn ? (
            <button
              type="button"
              onClick={() => setIsGrnModalOpen(true)}
              className="bg-gradient-to-r from-[#EA580C] to-[#C2410C] hover:from-[#C2410C] hover:to-[#9A3412] active:scale-95 text-white text-xs font-bold px-4 py-2 rounded-xl flex items-center gap-1.5 shadow-md shadow-orange-500/20 transition-all cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Receive Inventory (New GRN)</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold select-none">
              <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>GRN Entry Restricted</span>
            </div>
          )}
        </div>
      </div>

      {/* Branch Permission Advisory Banner (When staff is viewing non-permitted branch) */}
      {!isOwner && !canCreateGrn && grnBranchIds.length > 0 && (
        <div className="mx-6 mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Branch Notice:</strong> You are authorized to record GRN stock receiving for{' '}
              <strong>{grnBranchIds.map((bId) => BRANCH_NAMES[bId] || bId).join(', ')}</strong>. Switch your active branch in the top header to enter new supplier stock.
            </span>
          </div>
        </div>
      )}

      {/* KPI Cards Row (Procurement Palette: Sunset Orange & Coral) */}
      <div className="px-3 sm:px-6 pt-4">
        <MotionStaggerGrid className={`grid grid-cols-1 sm:grid-cols-2 ${isOwner ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-4 shrink-0`}>
          <MotionStaggerItem>
            <div className="p-5 rounded-2xl bg-gradient-to-br from-[#EA580C] to-[#C2410C] text-white shadow-lg shadow-orange-500/15 flex flex-col justify-between h-full">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-orange-100 uppercase tracking-wider">Total GRNs</span>
                  <div className="w-10 h-10 rounded-full bg-white text-[#EA580C] flex items-center justify-center shadow-md shrink-0">
                    <ClipboardCheck className="w-5 h-5" />
                  </div>
                </div>
                <div className="text-2xl sm:text-3xl font-black text-white mt-3 tracking-tight">
                  {kpis.totalCount.toLocaleString()}
                </div>
                <p className="text-xs text-orange-100 mt-2">Physical goods consignments</p>
              </div>
            </div>
          </MotionStaggerItem>

          {isOwner && (
            <MotionStaggerItem>
              <div className="p-5 rounded-2xl bg-gradient-to-br from-[#F43F5E] to-[#E11D48] text-white shadow-lg shadow-rose-500/15 flex flex-col justify-between h-full">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-rose-100 uppercase tracking-wider">Procurement Value</span>
                    <div className="w-10 h-10 rounded-full bg-white text-[#F43F5E] flex items-center justify-center shadow-md shrink-0">
                      <DollarSign className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-white mt-3 tracking-tight">
                    {formatLkr(kpis.totalValue)}
                  </div>
                  <p className="text-xs text-rose-100 mt-2">Total received inventory cost</p>
                </div>
              </div>
            </MotionStaggerItem>
          )}

          <MotionStaggerItem>
            <div className="p-5 rounded-2xl bg-gradient-to-br from-[#FB923C] to-[#EA580C] text-white shadow-lg shadow-orange-500/15 flex flex-col justify-between h-full">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-orange-100 uppercase tracking-wider">Active Suppliers</span>
                  <div className="w-10 h-10 rounded-full bg-white text-[#EA580C] flex items-center justify-center shadow-md shrink-0">
                    <Tag className="w-5 h-5" />
                  </div>
                </div>
                <div className="text-2xl sm:text-3xl font-black text-white mt-3 tracking-tight">
                  {suppliers.length}
                </div>
                <p className="text-xs text-orange-100 mt-2">Ayurvedic pharma vendors</p>
              </div>
            </div>
          </MotionStaggerItem>

          {isOwner && (
            <MotionStaggerItem>
              <div className="p-5 rounded-2xl bg-gradient-to-br from-[#E11D48] to-[#BE123C] text-white shadow-lg shadow-rose-500/15 flex flex-col justify-between h-full">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-rose-100 uppercase tracking-wider">Average GRN Value</span>
                    <div className="w-10 h-10 rounded-full bg-white text-[#E11D48] flex items-center justify-center shadow-md shrink-0">
                      <Package className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-white mt-3 tracking-tight">
                    {formatLkr(kpis.avgValue)}
                  </div>
                  <p className="text-xs text-rose-100 mt-2">Per supplier consignment</p>
                </div>
              </div>
            </MotionStaggerItem>
          )}
        </MotionStaggerGrid>
      </div>

      {/* Tabs and Filter Toolbar */}
      <div className="px-3 sm:px-6 pt-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3 shrink-0">
        {/* Tab Buttons */}
        <div className="flex items-center gap-1.5 bg-slate-200/70 p-1 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('GRN')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${activeTab === 'GRN'
              ? 'bg-white text-slate-900 shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            Goods Received Notes ({filteredGrns.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('PO')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${activeTab === 'PO'
              ? 'bg-white text-slate-900 shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            Purchase Orders ({pos.length})
          </button>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Keyword Search */}
          <div className="relative w-full sm:w-auto sm:min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search GRN #, invoice, supplier..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl bg-white border border-slate-200 focus:outline-none focus:border-[#EA580C]"
            />
          </div>

          {/* Branch Filter */}
          <div className="flex items-center gap-1 text-xs text-slate-500">
            <Building2 className="w-3.5 h-3.5" />
            <select
              value={filterBranch}
              onChange={(e) => {
                setFilterBranch(e.target.value);
                setCurrentPage(1);
              }}
              className="px-2.5 py-1.5 text-xs rounded-xl bg-white border border-slate-200 text-slate-700 font-medium focus:outline-none focus:border-[#EA580C]"
            >
              <option value="ALL">All Branches</option>
              <option value="00f4cdcb-7d1c-4026-b57a-6e66c33b0c54">Alawwa</option>
              <option value="fa68e4a0-a515-44c8-a082-5b5590366658">Dambadeniya</option>
              <option value="197693d6-4247-48df-b614-6fcde9e34f7d">Giriulla</option>
            </select>
          </div>

          {/* Supplier Filter */}
          <div className="flex items-center gap-1 text-xs text-slate-500">
            <Filter className="w-3.5 h-3.5" />
            <select
              value={filterSupplier}
              onChange={(e) => {
                setFilterSupplier(e.target.value);
                setCurrentPage(1);
              }}
              className="max-w-[180px] px-2.5 py-1.5 text-xs rounded-xl bg-white border border-slate-200 text-slate-700 font-medium truncate focus:outline-none focus:border-[#EA580C]"
            >
              <option value="ALL">All Suppliers (94)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Table Content */}
      <div className="min-w-0 flex-1 overflow-y-auto px-3 sm:px-6 py-3">
        {isLoading ? (
          <div className="h-64 flex flex-col items-center justify-center text-center">
            <Loader2 className="w-8 h-8 animate-spin text-[#EA580C] mb-2" />
            <p className="text-xs font-semibold text-slate-600">Loading procurement ledger...</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Reading goods received notes across branches</p>
          </div>
        ) : activeTab === 'GRN' ? (
          /* GRN List */
          filteredGrns.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center p-8 bg-white rounded-2xl border border-dashed border-slate-200">
              <ClipboardCheck className="w-10 h-10 text-slate-300 mb-2" />
              <h3 className="text-sm font-bold text-slate-800">No Goods Received Notes Found</h3>
              <p className="text-xs text-slate-400 mt-1 max-w-sm">
                No GRN records match your active search or branch filter criteria.
              </p>
              {canCreateGrn && (
                <button
                  type="button"
                  onClick={() => setIsGrnModalOpen(true)}
                  className="mt-3 bg-[#EA580C] text-white text-xs font-semibold px-4 py-2 rounded-xl shadow-xs"
                >
                  Launch GRN Receiving Wizard
                </button>
              )}
            </div>
          ) : (
            <div className="min-w-0 border border-slate-200/80 rounded-2xl overflow-hidden shadow-2xs bg-white">
              <p className="border-b border-slate-100 p-2 text-[11px] text-slate-600 lg:hidden">Swipe to see more columns.</p>
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Goods received notes table">
                <table className="deegayu-card-list w-full min-w-[700px] text-left border-separate border-spacing-0 text-xs" role="table">
                  <thead role="rowgroup">
                    <tr className="bg-[#0F172A] border-b border-slate-800 text-white font-semibold text-[11px] uppercase tracking-wider" role="row">
                      <th className="py-3 px-4" role="columnheader">GRN Number</th>
                      <th className="py-3 px-4" role="columnheader">Branch</th>
                      <th className="py-3 px-4" role="columnheader">Supplier</th>
                      <th className="py-3 px-4" role="columnheader">Payment Method</th>
                      <th className="py-3 px-4" role="columnheader">Invoice Ref</th>
                      <th className="py-3 px-4" role="columnheader">Received Date</th>
                      {isOwner ? (
                        <th className="py-3 px-4 text-right" role="columnheader">Total Cost</th>
                      ) : (
                        <th className="py-3 px-4 text-center" role="columnheader">Items Received</th>
                      )}
                      <th className="py-3 px-4 text-center" role="columnheader">Status</th>
                      <th className="sticky right-0 bg-[#0F172A] lg:static py-3 px-2 sm:px-4 text-center" role="columnheader">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100" role="rowgroup">
                    {paginatedGrns.map((g) => (
                      <tr key={g.id} className="hover:bg-slate-50/70 transition-colors" data-phone-record="" role="row">
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900" data-phone-field="" role="cell">
                          {g.grnNumber}
                        </td>
                        <td className="py-3.5 px-4" data-phone-field="Branch" role="cell">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700">
                            {BRANCH_NAMES[g.branchId] || 'Branch'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-800" data-phone-field="Supplier" role="cell">
                          {g.supplierName}
                        </td>
                        <td className="py-3.5 px-4" data-phone-field="Payment" role="cell">
                          {isOwner && editingPaymentGrnId === g.id ? (
                            <div className="flex flex-col gap-1.5 min-w-[180px]">
                              <select
                                value={editingPaymentMethod}
                                onChange={(e) => setEditingPaymentMethod(e.target.value as any)}
                                className="px-2 py-1 text-[11px] font-bold rounded border border-amber-300 bg-yellow-50 text-slate-900"
                              >
                                <option value="CASH">CASH (Paid Out)</option>
                                <option value="CHEQUE">CHEQUE</option>
                                <option value="CREDIT">CREDIT</option>
                                <option value="BANK_TRANSFER">BANK_TRANSFER</option>
                              </select>
                              <input
                                type="text"
                                placeholder="Reason (required)"
                                value={editingPaymentReason}
                                onChange={(e) => setEditingPaymentReason(e.target.value)}
                                className="px-2 py-1 text-[10px] rounded border border-slate-300 text-slate-900"
                              />
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={savingPaymentMethod}
                                  onClick={() => handleChangeGrnPaymentMethod(g)}
                                  className="px-2 py-0.5 text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded cursor-pointer disabled:opacity-50"
                                >
                                  {savingPaymentMethod ? 'Saving...' : 'Save'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { setEditingPaymentGrnId(null); setEditingPaymentReason(''); }}
                                  className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-1 items-start">
                              {g.paymentMethod === 'CHEQUE' ? (
                                <div className="flex flex-col gap-1 items-start">
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-300 font-mono">
                                    <CreditCard className="w-3 h-3 text-amber-600" />
                                    <span>#{g.chequeNumber || '—'}</span>
                                  </span>
                                  <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-mono">
                                    <span>Due: {g.chequeDate ? new Date(g.chequeDate).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</span>
                                    <span className={`px-1.5 py-0.2 rounded font-bold uppercase text-[9px] ${g.chequeStatus === 'CLEARED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                                      }`}>
                                      {g.chequeStatus || 'PENDING'}
                                    </span>
                                  </div>
                                </div>
                              ) : g.paymentMethod === 'CREDIT' ? (
                                <span className="inline-flex items-center text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                  Credit
                                </span>
                              ) : g.paymentMethod === 'BANK_TRANSFER' ? (
                                <span className="inline-flex items-center text-[11px] font-semibold px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                                  Bank Transfer
                                </span>
                              ) : (
                                <div className="flex flex-col gap-0.5 items-start">
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                    <Banknote className="w-3 h-3 text-emerald-600" />
                                    <span>Cash (Paid Out)</span>
                                  </span>
                                  {g.shiftId && (
                                    <span className="text-[10px] text-emerald-600 font-medium">Linked to Shift</span>
                                  )}
                                </div>
                              )}
                              {isOwner && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPaymentGrnId(g.id);
                                    setEditingPaymentMethod((g.paymentMethod || 'CASH') as any);
                                    setEditingPaymentReason('');
                                  }}
                                  className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-800 underline cursor-pointer"
                                >
                                  Change Payment Method
                                </button>
                              )}
                              {isOwner && Number((g as any).returnCreditApplied || 0) > 0 && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-mono font-bold">
                                  Credit Applied: LKR {Number((g as any).returnCreditApplied || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
                                </span>
                              )}
                              {isOwner && Number(supplierCreditMap[g.supplierId] || 0) > 0 && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-mono font-semibold">
                                  Available Return Credit: LKR {Number(supplierCreditMap[g.supplierId] || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
                                </span>
                              )}
                              {isOwner &&
                                Number(supplierCreditMap[g.supplierId] || 0) > 0 &&
                                Number(g.totalCost || 0) - Number((g as any).returnCreditApplied || 0) > 0 &&
                                (applyingCreditGrnId === g.id ? (
                                  <div className="flex flex-col gap-1 min-w-[175px] pt-1">
                                    <input
                                      type="number"
                                      min="0.01"
                                      step="0.01"
                                      max={Math.min(
                                        Number(supplierCreditMap[g.supplierId] || 0),
                                        Math.max(0, Number(g.totalCost || 0) - Number((g as any).returnCreditApplied || 0))
                                      )}
                                      placeholder="Credit Amount (LKR)"
                                      value={applyingCreditAmount}
                                      onChange={(e) => setApplyingCreditAmount(e.target.value)}
                                      className="px-2 py-1 text-[10px] font-mono rounded border border-emerald-300 bg-emerald-50/40 text-slate-900"
                                    />
                                    <input
                                      type="text"
                                      placeholder="Note (optional)"
                                      value={applyingCreditNotes}
                                      onChange={(e) => setApplyingCreditNotes(e.target.value)}
                                      className="px-2 py-1 text-[10px] rounded border border-slate-300 text-slate-900"
                                    />
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={savingApplyCredit}
                                        onClick={() => handleApplyReturnCredit(g)}
                                        className="px-2 py-0.5 text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded cursor-pointer disabled:opacity-50"
                                      >
                                        {savingApplyCredit ? 'Applying...' : 'Apply'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setApplyingCreditGrnId(null);
                                          setApplyingCreditAmount('');
                                          setApplyingCreditNotes('');
                                        }}
                                        className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const maxAmt = Math.min(
                                        Number(supplierCreditMap[g.supplierId] || 0),
                                        Math.max(0, Number(g.totalCost || 0) - Number((g as any).returnCreditApplied || 0))
                                      );
                                      setApplyingCreditGrnId(g.id);
                                      setApplyingCreditAmount(maxAmt.toFixed(2));
                                      setApplyingCreditNotes('');
                                    }}
                                    className="text-[10px] font-semibold text-emerald-700 hover:text-emerald-900 underline cursor-pointer"
                                  >
                                    Apply Return Credit
                                  </button>
                                ))}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-500" data-phone-field="Invoice reference" role="cell">
                          {g.supplierInvoiceNo || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 font-mono" data-phone-field="Received" role="cell">
                          {new Date(g.receivedDate).toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </td>
                        {isOwner ? (
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900" data-phone-field="Total cost" role="cell">
                            {formatLkr(g.totalCost)}
                          </td>
                        ) : (
                          <td className="py-3.5 px-4 text-center font-mono text-slate-700 font-bold" data-phone-field="Items" role="cell">
                            {g.items?.length || 1} lines
                          </td>
                        )}
                        <td className="py-3.5 px-4 text-center" data-phone-field="Status" role="cell">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{g.status}</span>
                          </span>
                        </td>
                        <td className="sticky right-0 bg-white lg:static lg:bg-transparent py-2 px-2 sm:py-3.5 sm:px-4 text-center" data-phone-field="Actions" role="cell">
                          <button
                            type="button"
                            onClick={() => handleOpenGrnDetails(g)}
                            className="min-h-9 sm:min-h-0 whitespace-nowrap px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 hover:text-[#EA580C] hover:border-[#EA580C]/40 hover:bg-purple-50/50 text-[11px] font-semibold transition-all inline-flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" />
                            <span>View Items</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination Bar */}
              <div className="p-3 border-t border-slate-100 flex flex-wrap gap-2 items-center justify-between text-xs text-slate-500 bg-slate-50/30">
                <div>
                  Showing {(currentPage - 1) * pageSize + 1} to{' '}
                  {Math.min(currentPage * pageSize, filteredGrns.length)} of{' '}
                  <span className="font-bold text-slate-700">{filteredGrns.length}</span> total GRNs
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      disabled={currentPage <= 1}
                      className="p-1 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-semibold text-slate-700">
                      Page {currentPage} of {totalPages}
                    </span>
                    <button
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      disabled={currentPage >= totalPages}
                      className="p-1 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        ) : (
          /* Purchase Orders */
          pos.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center p-8 bg-white rounded-2xl border border-dashed border-slate-200">
              <FileText className="w-10 h-10 text-slate-300 mb-2" />
              <h3 className="text-sm font-bold text-slate-800">No Purchase Orders Created</h3>
              <p className="text-xs text-slate-400 mt-1 max-w-sm">
                Create procurement purchase orders to send to pharmaceutical distributors.
              </p>
            </div>
          ) : (
            <div className="min-w-0 border border-slate-200/80 rounded-2xl overflow-hidden shadow-2xs bg-white">
              <p className="border-b border-slate-100 p-2 text-[11px] text-slate-600 sm:hidden">Swipe to see more columns.</p>
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Purchase orders table">
                <table className="deegayu-card-list w-full min-w-[470px] text-left border-collapse text-xs" role="table">
                  <thead role="rowgroup">
                    <tr className="bg-[#0F172A] border-b border-slate-800 text-white font-semibold text-[11px] uppercase tracking-wider" role="row">
                      <th className="py-3 px-4" role="columnheader">PO Number</th>
                      <th className="py-3 px-4" role="columnheader">Supplier</th>
                      <th className="py-3 px-4" role="columnheader">Order Date</th>
                      <th className="py-3 px-4 text-right" role="columnheader">Total Amount</th>
                      <th className="py-3 px-4 text-right" role="columnheader">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100" role="rowgroup">
                    {pos.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/60 transition-colors" data-phone-record="" role="row">
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900" data-phone-field="" role="cell">
                          {p.poNumber}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-800" data-phone-field="Supplier" role="cell">
                          {p.supplierName}
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 font-mono" data-phone-field="Ordered" role="cell">
                          {new Date(p.orderDate).toLocaleDateString()}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900" data-phone-field="Total" role="cell">
                          {formatLkr(p.totalAmount)}
                        </td>
                        <td className="py-3.5 px-4 text-right" data-phone-field="Status" role="cell">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                            <span>{p.status}</span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        )}
      </div>

      {/* =====================================================================
          VIEW GRN ITEMS MODAL
      ===================================================================== */}
      {viewingGrn && (
        <DeegayuTaskLayer className="deegayu-task-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="deegayu-task-screen bg-white rounded-2xl max-w-2xl w-full border border-slate-200 shadow-2xl flex flex-col max-h-[calc(100dvh-2rem)] overflow-hidden">
            {/* Modal Header */}
            <div className="px-3 sm:px-6 py-3 sm:py-4 border-b border-slate-200 flex shrink-0 items-start sm:items-center justify-between gap-2 bg-slate-50/70">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-purple-100 text-[#EA580C] flex items-center justify-center">
                  <Package className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    GRN Details — {viewingGrn.grnNumber}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Supplier: {viewingGrn.supplierName} • {BRANCH_NAMES[viewingGrn.branchId] || 'Branch'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingGrn(null)}
                aria-label="Close GRN details"
                className="w-9 h-9 shrink-0 rounded-lg hover:bg-slate-200 text-slate-400 hover:text-slate-700 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-3 sm:p-6 min-h-0 overflow-y-auto overscroll-contain space-y-4 flex-1">
              {/* Meta Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Received Date</span>
                  <span className="font-bold text-slate-900">
                    {new Date(viewingGrn.receivedDate).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Supplier Invoice</span>
                  <span className="font-bold font-mono text-slate-900">
                    {viewingGrn.supplierInvoiceNo || 'N/A'}
                  </span>
                </div>
                {isOwner ? (
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Amount</span>
                    <span className="font-bold font-mono text-emerald-700">
                      {formatLkr(viewingGrn.totalCost)}
                    </span>
                  </div>
                ) : (
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Received</span>
                    <span className="font-bold font-mono text-emerald-700">
                      {viewingGrnItems.reduce((acc, i) => acc + (i.receivedQuantity || 0), 0)} Units
                    </span>
                  </div>
                )}
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Status</span>
                  <span className="font-bold text-emerald-700">
                    {viewingGrn.status}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Payment Method</span>
                  <span className="font-bold text-slate-900">
                    {viewingGrn.paymentMethod === 'CHEQUE'
                      ? 'Cheque'
                      : viewingGrn.paymentMethod === 'CREDIT'
                        ? 'Credit'
                        : viewingGrn.paymentMethod === 'BANK_TRANSFER'
                          ? 'Bank Transfer'
                          : 'Cash (Drawer Paid Out)'}
                  </span>
                </div>
                {viewingGrn.paymentMethod === 'CHEQUE' && (
                  <>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-amber-700 block">Cheque Number</span>
                      <span className="font-bold font-mono text-amber-900">
                        {viewingGrn.chequeNumber || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-amber-700 block">Cheque Due Date</span>
                      <span className="font-bold font-mono text-amber-900">
                        {viewingGrn.chequeDate ? new Date(viewingGrn.chequeDate).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-amber-700 block">Cheque Status</span>
                      <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${viewingGrn.chequeStatus === 'CLEARED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}>
                        {viewingGrn.chequeStatus || 'PENDING'}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Line Items Table */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                  Received Line Items ({viewingGrnItems.length})
                </h4>

                {loadingItems ? (
                  <div className="py-12 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 mx-auto mb-2 text-[#EA580C] animate-spin" />
                    <p className="text-xs font-medium">Loading line items...</p>
                  </div>
                ) : viewingGrnItems.length === 0 ? (
                  <div className="p-6 border border-slate-200 rounded-xl text-center text-slate-400 text-xs">
                    No itemized records found for this historical GRN header.
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl overflow-x-auto" tabIndex={0} role="region" aria-label="Received line items table">
                    <table className="deegayu-card-list w-full text-left text-xs" role="table">
                      <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200 text-[11px]" role="rowgroup">
                        <tr role="row">
                          <th className="py-2.5 px-3" role="columnheader">Product Name</th>
                          <th className="py-2.5 px-3 text-center" role="columnheader">Batch / Exp</th>
                          <th className="py-2.5 px-3 text-center" role="columnheader">Qty</th>
                          {isOwner && (
                            <>
                              <th className="py-2.5 px-3 text-right" role="columnheader">Unit Cost</th>
                              <th className="py-2.5 px-3 text-right" role="columnheader">Subtotal</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100" role="rowgroup">
                        {viewingGrnItems.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50" data-phone-record="" role="row">
                            <td className="py-2.5 px-3" data-phone-field="" role="cell">
                              <div className="font-bold text-slate-900">{item.productName}</div>
                              <div className="text-[10px] text-slate-400 font-mono">SKU: {item.sku}</div>
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-[11px] text-slate-500" data-phone-field="Batch / expiry" role="cell">
                              <div>{item.batchNumber || '—'}</div>
                              {item.expiryDate && (
                                <div className="text-[10px] text-slate-400">Exp: {item.expiryDate}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900" data-phone-field="Quantity" role="cell">
                              {item.receivedQuantity}
                            </td>
                            {isOwner && (
                              <>
                                <td className="py-2.5 px-3 text-right font-mono text-slate-700" data-phone-field="Unit cost" role="cell">
                                  {formatLkr(item.unitCost)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900" data-phone-field="Subtotal" role="cell">
                                  {formatLkr(item.subtotal)}
                                </td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-50 font-bold border-t border-slate-200">
                        <tr>
                          {isOwner ? (
                            <>
                              <td colSpan={4} className="py-2.5 px-3 text-right text-xs uppercase text-slate-600">
                                Total Received Value:
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-900">
                                {formatLkr(viewingGrn.totalCost)}
                              </td>
                            </>
                          ) : (
                            <>
                              <td colSpan={2} className="py-2.5 px-3 text-right text-xs uppercase text-slate-600">
                                Total Received Units:
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono text-xs text-slate-900">
                                {viewingGrnItems.reduce((acc, i) => acc + (i.receivedQuantity || 0), 0)}
                              </td>
                            </>
                          )}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-3 sm:px-6 py-3 border-t border-slate-200 flex flex-wrap gap-2 shrink-0 items-center justify-between bg-slate-50/50">
              <span className="text-[11px] text-slate-400 font-mono">
                Deegayu POS Procurement Ledger
              </span>
              <button
                type="button"
                onClick={() => setViewingGrn(null)}
                className="px-4 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Close
              </button>
            </div>
          </div>
        </DeegayuTaskLayer>
      )}

      {/* =====================================================================
          NEW GRN RECEIVING WIZARD MODAL
      ===================================================================== */}
      {isGrnModalOpen && (
        <DeegayuTaskLayer className="deegayu-task-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="deegayu-task-screen relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-10 flex flex-col max-h-[calc(100dvh-2rem)]" role="dialog" aria-modal="true" aria-labelledby="new-grn-title">
            {/* Modal Header */}
            <div className="px-3 sm:px-6 py-3 sm:py-4 border-b border-slate-200 flex flex-wrap sm:flex-nowrap shrink-0 items-start sm:items-center justify-between gap-2 bg-slate-50/70">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="w-8 h-8 shrink-0 rounded-xl bg-purple-100 text-[#EA580C] flex items-center justify-center">
                  <ClipboardCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="new-grn-title" className="text-sm font-bold text-slate-900">
                    Receive Inventory (New GRN)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Accept supplier shipment, update stock levels & record purchase cost
                  </p>
                </div>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => openQuickAddProduct()}
                  className="px-2.5 py-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl border border-indigo-200/80 transition-colors flex items-center gap-1 shadow-2xs cursor-pointer"
                  title="Quick create a new catalog product"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Item</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsGrnModalOpen(false)}
                  aria-label="Close receiving wizard"
                  className="w-9 h-9 rounded-lg hover:bg-slate-200 text-slate-400 hover:text-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <form id="deegayu-grn-form" onSubmit={handlePostGrn} className="p-3 sm:p-6 min-h-0 overflow-y-auto overscroll-contain space-y-4 flex-1">
              {/* Branch & Supplier Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Branch Selection */}
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Receiving Branch *
                  </label>
                  {isOwner ? (
                    <select
                      value={grnBranchId}
                      onChange={(e) => setGrnBranchId(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:bg-white focus:outline-none focus:border-[#EA580C]"
                    >
                      <option value="00f4cdcb-7d1c-4026-b57a-6e66c33b0c54">Alawwa</option>
                      <option value="fa68e4a0-a515-44c8-a082-5b5590366658">Dambadeniya</option>
                      <option value="197693d6-4247-48df-b614-6fcde9e34f7d">Giriulla</option>
                    </select>
                  ) : (
                    <div className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 border border-slate-200 text-slate-800 font-bold flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-500" />
                      <span>{BRANCH_NAMES[selectedBranchId || ''] || 'Branch'}</span>
                    </div>
                  )}
                </div>

                {/* Supplier Selection with Quick Add */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700">
                      Supplier ({suppliers.length} Vendors) *
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openQuickAddProduct()}
                        className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 cursor-pointer"
                        title="Add new catalog item"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add Item</span>
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => setIsQuickSupplierOpen(true)}
                        className="text-[11px] font-bold text-[#EA580C] hover:underline cursor-pointer"
                      >
                        + Add Supplier
                      </button>
                    </div>
                  </div>
                  <select
                    required
                    value={grnSupplierId}
                    onChange={(e) => setGrnSupplierId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:bg-white focus:outline-none focus:border-[#EA580C]"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} - {s.name}
                      </option>
                    ))}
                  </select>
                  {isOwner && Number(supplierCreditMap[grnSupplierId] || 0) > 0 && (
                    <div className="mt-1.5 inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-mono font-bold">
                      Available Return Credit: LKR {Number(supplierCreditMap[grnSupplierId] || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
                    </div>
                  )}
                </div>
              </div>

              {quickProdBarcodeMatch && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-bold">Barcode already assigned to:</span>{' '}
                    <span className="font-semibold">{quickProdBarcodeMatch.name}</span>{' '}
                    <span className="font-mono text-[11px]">({quickProdBarcodeMatch.sku})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      addProductToGrnList(quickProdBarcodeMatch, 1);
                      setIsQuickProductOpen(false);
                      setQuickProdName('');
                      setQuickProdSku('');
                      setQuickProdBarcode('');
                    }}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Use Existing Item in GRN
                  </button>
                </div>
              )}

              {/* Invoice No & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Supplier Invoice No / Ref # (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. INV-90412"
                    value={grnInvoiceNo}
                    onChange={(e) => setGrnInvoiceNo(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:bg-white focus:outline-none focus:border-[#EA580C] font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Receiving Notes (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Checked by store keeper, expiry verified"
                    value={grnNotes}
                    onChange={(e) => setGrnNotes(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:bg-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
              </div>

              {/* Payment Method & Cheque Details */}
              <div className="p-3.5 bg-slate-50/80 border border-slate-200/90 rounded-2xl space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-800 block mb-1.5">
                    Payment Method / Terms
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => setGrnPaymentMethod('CASH')}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${grnPaymentMethod === 'CASH'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      <span>Cash (Drawer Payout)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setGrnPaymentMethod('CHEQUE')}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${grnPaymentMethod === 'CHEQUE'
                        ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Cheque (Post-Dated)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setGrnPaymentMethod('CREDIT')}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${grnPaymentMethod === 'CREDIT'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                    >
                      <span>Credit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setGrnPaymentMethod('BANK_TRANSFER')}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${grnPaymentMethod === 'BANK_TRANSFER'
                        ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                    >
                      <span>Bank Transfer</span>
                    </button>
                  </div>
                </div>

                {grnPaymentMethod === 'CASH' && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                    <span>
                      <strong>Drawer Cash Paid Out:</strong> Automatically links to the active open shift at{' '}
                      <strong>{effectiveBranchName}</strong> and populates on the cashier&apos;s shift handover tally.
                    </span>
                  </div>
                )}

                {grnPaymentMethod === 'CHEQUE' && (
                  <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-2.5 animate-in fade-in duration-150">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                      <CreditCard className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Cheque Issue Details (Tracked on Owner Dashboard)</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-bold text-amber-900 block mb-1">
                          Cheque Number <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. CHQ-004512"
                          value={grnChequeNumber}
                          onChange={(e) => setGrnChequeNumber(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl bg-white border border-amber-300 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-amber-900 block mb-1">
                          Cheque Due Date (Encashment Date) <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="date"
                          required
                          value={grnChequeDate}
                          onChange={(e) => setGrnChequeDate(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl bg-white border border-amber-300 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-amber-800 leading-tight">
                      Cheque payments do NOT deduct from daily POS counter drawer cash. They are scheduled on the Owner Dashboard for bank deposit tracking.
                    </p>
                  </div>
                )}
              </div>

              {/* Product Autocomplete Picker */}
              <div className="p-4 bg-slate-50/70 border border-slate-200/80 rounded-2xl space-y-3">
                <div className="text-xs font-bold text-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Package className="w-4 h-4 text-[#EA580C]" />
                    <span>Search Catalog Product (3,120 Ayurvedic Items)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {matchedGrnBrandCode && (
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold text-[10px]">
                        Code {matchedGrnBrandCode.code} → {matchedGrnBrandCode.company_prefix}
                      </span>
                    )}
                    {catalogProducts.length > 0 && (
                      <span className="text-[10px] text-slate-400 font-mono">
                        {catalogProducts.length} items loaded
                      </span>
                    )}
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    ref={productSearchInputRef}
                    type="text"
                    placeholder="Scan barcode or type product name / SKU (press Enter to auto-add)..."
                    value={selectedProduct ? selectedProduct.name : productSearchTerm}
                    onChange={(e) => {
                      setSelectedProduct(null);
                      setProductSearchTerm(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const cleanQuery = productSearchTerm.replace(/[\r\n]+/g, '').trim().toLowerCase();
                        if (!cleanQuery) return;
                        const exactMatch = catalogProducts.find(
                          (p) =>
                            (p.barcode || '').trim().toLowerCase() === cleanQuery ||
                            (p.sku || '').trim().toLowerCase() === cleanQuery
                        );
                        const target =
                          exactMatch ||
                          (filteredCatalogProducts.length === 1 ? filteredCatalogProducts[0] : null);
                        if (target) {
                          addProductToGrnList(target, 1);
                        }
                      }
                    }}
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white border border-slate-200 text-slate-900 focus:outline-none focus:border-[#EA580C]"
                  />

                  {/* Autocomplete Dropdown */}
                  {!selectedProduct && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-20 max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {filteredCatalogProducts.length > 0 ? (
                        filteredCatalogProducts.map((p) => {
                          const stock = branchStockMap[p.id] ?? 0;
                          return (
                            <div
                              key={p.id}
                              onClick={() => addProductToGrnList(p, 1)}
                              className="p-2.5 hover:bg-purple-50/50 cursor-pointer text-xs flex justify-between items-center transition-colors"
                            >
                              <div className="min-w-0 flex-1 pr-3">
                                <div className="font-semibold text-slate-900 truncate">{p.name}</div>
                                <div className="text-[10px] text-slate-400 font-mono flex items-center flex-wrap gap-2 mt-0.5">
                                  <span>SKU: {p.sku}</span>
                                  {p.barcode && (
                                    <span className="text-slate-500">Barcode: {p.barcode}</span>
                                  )}
                                  <span
                                    className={`px-1.5 py-0.5 rounded-md font-semibold text-[10px] ${stock > 5
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : stock > 0
                                        ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                                      }`}
                                  >
                                    {effectiveBranchName}: {stock} in stock
                                  </span>
                                </div>
                              </div>
                              {isOwner && (
                                <div className="text-right shrink-0">
                                  <span className="font-mono text-slate-700 font-bold block">
                                    Cost: {formatLkr(p.costPrice)}
                                  </span>
                                  <span className="font-mono text-emerald-600 text-[10px] block">
                                    Retail: {formatLkr(p.retailPrice)}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })
                      ) : (
                        productSearchTerm.trim() && (
                          <div className="p-3 text-center space-y-2">
                            <p className="text-xs text-slate-500">
                              No products found matching &ldquo;{productSearchTerm}&rdquo;
                            </p>
                            <button
                              type="button"
                              onClick={() => openQuickAddProduct(productSearchTerm)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-bold shadow-xs cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Create &ldquo;{productSearchTerm}&rdquo; as New Item</span>
                            </button>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>

                {/* Line details when product selected */}
                {selectedProduct && (
                  <div className="p-3.5 bg-white rounded-xl border border-purple-200/80 space-y-3 animate-in fade-in duration-100">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-bold text-slate-900 text-sm block">{selectedProduct.name}</span>
                        <span className="text-[10px] text-slate-500 font-mono">
                          SKU: {selectedProduct.sku}
                        </span>
                      </div>

                      {/* Live Current Stock Badge & After GRN Preview */}
                      {(() => {
                        const currentStock = branchStockMap[selectedProduct.id] ?? 0;
                        const afterGrn = currentStock + (Number(newQty) || 0);
                        return (
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${currentStock > 5
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                                : currentStock > 0
                                  ? 'bg-amber-50 text-amber-700 border-amber-300'
                                  : 'bg-rose-50 text-rose-700 border-rose-300'
                                }`}
                            >
                              <Package className="w-3.5 h-3.5" />
                              <span>Current Stock ({effectiveBranchName}): {currentStock} units</span>
                            </span>
                            {Number(newQty) > 0 && (
                              <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2 py-1 rounded-lg border border-slate-200">
                                → After GRN: <strong className="text-emerald-700 font-bold">{afterGrn} units</strong>
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    <div className={`grid grid-cols-2 ${isOwner ? 'sm:grid-cols-6' : 'sm:grid-cols-4'} gap-2 [&>*]:min-w-0`}>
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          Received Qty
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={newQty}
                          onChange={(e) => setNewQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                          className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 border border-slate-200 font-mono font-bold"
                        />
                      </div>

                      {isOwner && (
                        <>
                          <div>
                            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                              Unit Cost (LKR)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={newCost}
                              onChange={(e) => setNewCost(parseFloat(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 border border-slate-200 font-mono font-bold text-purple-700"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                              Retail Price
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={newRetail}
                              onChange={(e) => setNewRetail(parseFloat(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 border border-slate-200 font-mono text-emerald-700"
                            />
                          </div>
                        </>
                      )}

                      <div>
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          Batch / Lot No
                        </label>
                        <input
                          type="text"
                          value={newBatch}
                          onChange={(e) => setNewBatch(e.target.value)}
                          className="w-full px-2 py-1.5 text-xs rounded-lg bg-slate-50 border border-slate-200 font-mono"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          Expiry Date
                        </label>
                        <input
                          type="date"
                          value={newExpiry}
                          onChange={(e) => setNewExpiry(e.target.value)}
                          className="w-full min-w-0 px-2 py-1.5 text-xs rounded-lg bg-slate-50 border border-slate-200 font-mono text-slate-700"
                        />
                      </div>

                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={handleAddGrnLine}
                          className="w-full py-1.5 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                        >
                          + Add Line
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Added Line Items Table */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <h4 className="text-xs font-bold text-slate-800">
                    Received Product Lines ({grnItems.length})
                  </h4>
                  <span className="text-xs font-mono font-bold text-slate-900">
                    {isOwner
                      ? `Grand Total: ${formatLkr(grnTotalCost)}`
                      : `Grand Total: ${grnItems.reduce((acc, i) => acc + Number(i.receivedQuantity || 0), 0)} Units`}
                  </span>
                </div>

                {grnItems.length === 0 ? (
                  <div className="p-4 border border-dashed border-slate-200 rounded-xl text-center text-slate-400 text-xs">
                    No items added yet. Search and select products above to add to this GRN.
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 text-xs">
                    {grnItems.map((item, idx) => {
                      const itemStock = branchStockMap[item.productId] ?? 0;
                      const itemAfter = itemStock + Number(item.receivedQuantity || 0);
                      const isHighlighted = lastAddedProductId === item.productId;
                      const isSellingUpdated = Number(item.retailPrice) !== Number(item.originalRetailPrice);
                      const isBuyingUpdated = Number(item.unitCost) !== Number(item.originalUnitCost);
                      const isBelowCost = Number(item.retailPrice) < Number(item.unitCost);
                      return (
                        <div
                          key={idx}
                          className={`p-2.5 flex flex-col gap-2 transition-colors ${isHighlighted ? 'bg-orange-50/70' : 'bg-white'
                            }`}
                        >
                          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-slate-900 truncate">
                                  {item.productName}
                                </span>
                                {isSellingUpdated && (
                                  <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    Price Updated
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono">
                                SKU: {item.productSku} • Batch: {item.batchNumber} • Exp: {item.expiryDate}
                              </div>
                            </div>

                            {/* Live Branch Stock Column */}
                            <div className="text-right shrink-0 px-1">
                              <div
                                className={`text-[11px] font-bold ${itemStock > 5
                                  ? 'text-emerald-700'
                                  : itemStock > 0
                                    ? 'text-amber-700'
                                    : 'text-rose-600'
                                  }`}
                              >
                                Current: {itemStock}
                              </div>
                              <div className="text-[10px] text-slate-400 font-medium">
                                → {itemAfter} after GRN
                              </div>
                            </div>

                            {/* Editable Quantity Input */}
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[10px] text-slate-500 font-semibold">Qty:</span>
                              <input
                                type="number"
                                min="1"
                                value={item.receivedQuantity}
                                onChange={(e) => {
                                  const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                                  setGrnItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx ? { ...row, receivedQuantity: val } : row
                                    )
                                  );
                                }}
                                className="w-16 px-2 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 font-mono font-bold text-center focus:bg-white focus:outline-none focus:border-[#EA580C]"
                              />
                            </div>

                            {isOwner && (
                              <div className="font-mono font-bold text-slate-900 text-xs shrink-0 min-w-[76px] text-right">
                                {formatLkr(item.receivedQuantity * item.unitCost)}
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => handleRemoveGrnLine(idx)}
                              className="text-rose-400 hover:text-rose-600 p-1 cursor-pointer shrink-0"
                              title="Remove item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {/* Inline Buying Price (Unit Cost), Selling Price (Retail Price) & Expiry Date */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5 border-t border-slate-100">
                            <label className="flex items-center justify-between gap-2 bg-yellow-50/60 rounded-lg px-2.5 py-1.5 border border-yellow-200">
                              <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                                Buying Price (LKR)
                                {isBuyingUpdated && (
                                  <span className="ml-1 text-[10px] text-purple-600 font-bold">• Edited</span>
                                )}
                              </span>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={item.unitCost}
                                onChange={(e) => {
                                  const val = Math.max(0, parseFloat(e.target.value) || 0);
                                  setGrnItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx ? { ...row, unitCost: val } : row
                                    )
                                  );
                                }}
                                className="w-24 px-2 py-1 text-xs rounded-md border border-yellow-300 bg-yellow-50 font-mono font-bold text-purple-700 text-right focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
                              />
                            </label>

                            <label
                              className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 border ${isBelowCost
                                ? 'bg-amber-50 border-amber-300'
                                : 'bg-yellow-50/60 border-yellow-200'
                                }`}
                            >
                              <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                                Selling Price (LKR)
                                {isBelowCost && (
                                  <span className="ml-1 text-[10px] text-amber-700 font-bold">• Below Cost</span>
                                )}
                              </span>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={item.retailPrice}
                                onChange={(e) => {
                                  const val = Math.max(0, parseFloat(e.target.value) || 0);
                                  setGrnItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx ? { ...row, retailPrice: val } : row
                                    )
                                  );
                                }}
                                className={`w-24 px-2 py-1 text-xs rounded-md border font-mono font-bold text-right focus:outline-none focus:ring-2 ${isBelowCost
                                  ? 'bg-amber-50 border-amber-400 text-amber-800 focus:border-amber-500 focus:ring-amber-200'
                                  : 'bg-yellow-50 border-yellow-300 text-emerald-700 focus:border-amber-500 focus:ring-amber-200'
                                  }`}
                              />
                            </label>

                            <label className="flex items-center justify-between gap-2 bg-yellow-50/60 rounded-lg px-2.5 py-1.5 border border-yellow-200">
                              <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                                Expiry Date
                              </span>
                              <input
                                type="date"
                                value={item.expiryDate}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setGrnItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx ? { ...row, expiryDate: val } : row
                                    )
                                  );
                                }}
                                className="w-32 px-2 py-1 text-xs rounded-md border border-yellow-300 bg-yellow-50 font-mono font-semibold text-slate-800 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="deegayu-task-inline-footer pt-3 border-t border-slate-100 flex flex-col-reverse sm:flex-row sm:items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setIsGrnModalOpen(false)}
                  className="flex-1 py-2.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || grnItems.length === 0}
                  className="flex-1 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-xl shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Posting GRN to Branch Stock...</span>
                    </>
                  ) : (
                    <span>
                      {isOwner
                        ? `Post & Receive Inventory (${formatLkr(grnTotalCost)})`
                        : `Post & Receive Inventory (${grnItems.reduce((acc, i) => acc + Number(i.receivedQuantity || 0), 0)} Units)`}
                    </span>
                  )}
                </button>
              </div>
            </form>
            <footer className="deegayu-phone-only hidden shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-3 pt-2 pb-[max(.625rem,env(safe-area-inset-bottom))]">
              <button type="button" disabled={isSubmitting} onClick={() => setIsGrnModalOpen(false)} className="min-h-12 min-w-24 rounded-2xl bg-[#f1eff8] px-3 text-sm font-bold text-[#312379]">Cancel</button>
              <button type="submit" form="deegayu-grn-form" disabled={isSubmitting || grnItems.length === 0} className="min-h-12 flex-1 rounded-2xl bg-[#3b2b96] px-3 text-sm font-bold text-white disabled:opacity-45">{isSubmitting ? "Receiving…" : "Receive stock"}</button>
            </footer>
          </div>
        </DeegayuTaskLayer>
      )}

      {/* =====================================================================
          QUICK ADD SUPPLIER MODAL
      ===================================================================== */}
      {isQuickSupplierOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-100">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain border border-slate-200 shadow-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#EA580C]" />
                <span>Quick Add Supplier</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsQuickSupplierOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleQuickAddSupplier} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Supplier / Vendor Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Swadeshi Ayurveda Distributors"
                  value={quickSupName}
                  onChange={(e) => setQuickSupName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#EA580C]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Contact Phone (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. 0771234567"
                  value={quickSupPhone}
                  onChange={(e) => setQuickSupPhone(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#EA580C]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Supplier Code (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. SUP-SWAD"
                  value={quickSupCode}
                  onChange={(e) => setQuickSupCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-[#EA580C]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsQuickSupplierOpen(false)}
                  className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingSupplier || !quickSupName.trim()}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-50 flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  {isSavingSupplier ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Add & Select</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          QUICK ADD CATALOG ITEM SUB-MODAL
      ===================================================================== */}
      {isQuickProductOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-100">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain border border-slate-200 shadow-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#EA580C]" />
                <span>Add New Catalog Item</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsQuickProductOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleQuickAddProduct} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ashwagandhadyaarishtaya 375ml"
                  value={quickProdName}
                  onChange={(e) => setQuickProdName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#EA580C]"
                />
                {quickProdNameMatches.length > 0 && (
                  <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/60 overflow-hidden">
                    <div className="px-3 py-1.5 bg-amber-100/70 border-b border-amber-200 text-[11px] font-bold text-amber-900 flex items-center justify-between">
                      <span>Existing Catalog Matches (Prevent Duplicates)</span>
                      <span className="font-mono text-[10px]">{quickProdNameMatches.length} found</span>
                    </div>
                    <div className="max-h-40 overflow-y-auto divide-y divide-amber-100">
                      {quickProdNameMatches.map((m) => (
                        <div
                          key={m.id}
                          className="px-3 py-2 flex items-center justify-between gap-2 bg-white/80 hover:bg-white text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-slate-900 truncate">{m.name}</div>
                            <div className="text-[10px] text-slate-500 font-mono flex items-center flex-wrap gap-2">
                              <span>SKU: {m.sku}</span>
                              {m.barcode && <span>Barcode: {m.barcode}</span>}
                              <span>LKR {m.retailPrice.toLocaleString()}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              addProductToGrnList(m, 1);
                              setIsQuickProductOpen(false);
                              setQuickProdName('');
                              setQuickProdSku('');
                              setQuickProdBarcode('');
                            }}
                            className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer shadow-2xs"
                          >
                            Use This Item in GRN
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    SKU Code *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. SKU-849201"
                    value={quickProdSku}
                    onChange={(e) => setQuickProdSku(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Barcode (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 4796017160191"
                    value={quickProdBarcode}
                    onChange={(e) => setQuickProdBarcode(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Category (Optional)
                  </label>
                  <select
                    value={quickProdCategoryId}
                    onChange={(e) => setQuickProdCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#EA580C] bg-white"
                  >
                    <option value="">Select Category...</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {quickProdBarcodeMatch && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-bold">Barcode already assigned to:</span>{' '}
                    <span className="font-semibold">{quickProdBarcodeMatch.name}</span>{' '}
                    <span className="font-mono text-[11px]">({quickProdBarcodeMatch.sku})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      addProductToGrnList(quickProdBarcodeMatch, 1);
                      setIsQuickProductOpen(false);
                      setQuickProdName('');
                      setQuickProdSku('');
                      setQuickProdBarcode('');
                    }}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Use Existing Item in GRN
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Unit Cost Price (LKR) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={quickProdCost}
                    onChange={(e) => setQuickProdCost(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Retail Selling Price (LKR) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={quickProdRetail}
                    onChange={(e) => setQuickProdRetail(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Unit of Measure
                  </label>
                  <input
                    type="text"
                    value={quickProdUnit}
                    onChange={(e) => setQuickProdUnit(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-[#EA580C]"
                    placeholder="pcs"
                  />
                </div>
              </div>

              <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-[11px] text-slate-500">
                <span className="font-semibold text-slate-700">Stock Initialization:</span> Automatically initializes 0 stock records across all 3 active branch warehouses (Alawwa, Dambadeniya, Giriulla).
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsQuickProductOpen(false)}
                  className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingProduct || !quickProdName.trim() || !quickProdSku.trim()}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-[#EA580C] to-[#C2410C] hover:from-[#C2410C] hover:to-[#9A3412] disabled:opacity-50 flex items-center gap-1.5 cursor-pointer shadow-md shadow-orange-500/20"
                >
                  {isSavingProduct ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Creating Item...</span>
                    </>
                  ) : (
                    <span>Save & Select for GRN</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </MotionPageShell>
  );
}
