'use client';

import React from 'react';
import { Printer, X } from 'lucide-react';

export interface PayslipPrintData {
  employeeName: string;
  role?: string;
  branchName: string;
  payPeriod: string;
  approvedDays: number;
  regularHours: number;
  otHours: number;
  doubleOtHours: number;
  basicSalary: number;
  fixedAllowance: number;
  attendanceBonus: number;
  otPay: number;
  doubleOtPay: number;
  grossPay: number;
  epfEmployee8: number;
  posShortageDeduction: number;
  salaryAdvanceDeduction: number;
  otherDeductions: number;
  totalDeductions: number;
  netPay: number;
  epfEmployer12: number;
  etfEmployer3: number;
  dailyRateNote?: string;
}

interface PayslipPrintModalProps {
  data: PayslipPrintData | null;
  items?: PayslipPrintData[];
  onClose: () => void;
}

function fmt(val: number): string {
  return `LKR ${Number(val || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function PayslipPrintModal({ data, items, onClose }: PayslipPrintModalProps) {
  const slips = items && items.length > 0 ? items : data ? [data] : [];
  if (slips.length === 0) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto print:p-0 print:bg-white print:static">
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #deegayu-payslip-printable,
          #deegayu-payslip-printable * {
            visibility: visible !important;
          }
          #deegayu-payslip-printable {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            box-shadow: none !important;
            border: none !important;
          }
          .print-batch-slip {
            page-break-after: always;
            break-after: page;
          }
          .print-batch-slip:last-child {
            page-break-after: auto;
            break-after: auto;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      <div
        id="deegayu-payslip-printable"
        className="bg-white w-full max-w-2xl max-h-[90vh] overflow-y-auto print:max-h-none print:overflow-visible rounded-2xl border border-slate-200 shadow-2xl"
      >
        {/* Top Action Bar (hidden on print) */}
        <div className="no-print sticky top-0 z-10 px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-700">
            Payslip Print Preview ({slips.length} {slips.length === 1 ? 'Slip' : 'Slips'})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#005BD3] hover:bg-[#004BB0] text-white text-xs font-bold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{slips.length > 1 ? `Print All (${slips.length})` : 'Print Payslip'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Payslip Body (single or bulk .print-batch-slip) */}
        <div className="divide-y divide-slate-200 print:divide-y-0">
          {slips.map((slip, idx) => (
            <div key={idx} className="print-batch-slip p-6 space-y-5 text-slate-900">
              {/* Header */}
              <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
                    Deegayu Weda Madura (Pvt) Ltd
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Branch: <strong className="text-slate-800">{slip.branchName}</strong>
                  </p>
                </div>
                <div className="text-right">
                  <span className="inline-block px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-slate-800">
                    PAYSLIP — {slip.payPeriod}
                  </span>
                </div>
              </div>

              {/* Employee Metadata */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 rounded-xl p-3 border border-slate-200/80 text-xs">
                <div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">Employee</div>
                  <div className="font-bold text-slate-900">{slip.employeeName}</div>
                  {slip.role && <div className="text-[10px] text-slate-500">{slip.role}</div>}
                </div>
                <div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">Approved Days</div>
                  <div className="font-mono font-bold tabular-nums">{slip.approvedDays} Days</div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">Regular / OT</div>
                  <div className="font-mono font-bold tabular-nums">
                    {slip.regularHours.toFixed(1)}h / {slip.otHours.toFixed(1)}h
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">Double OT (2x)</div>
                  <div className="font-mono font-bold tabular-nums">{slip.doubleOtHours.toFixed(1)}h</div>
                </div>
              </div>

              {/* Earnings & Deductions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="border border-slate-200 rounded-xl p-3.5 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 border-b border-slate-100 pb-1.5">
                    Earnings
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      Basic Salary {slip.dailyRateNote ? `(${slip.dailyRateNote})` : ''}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">{fmt(slip.basicSalary)}</span>
                  </div>
                  {slip.fixedAllowance > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">Fixed Allowance</span>
                      <span className="font-mono font-semibold tabular-nums">{fmt(slip.fixedAllowance)}</span>
                    </div>
                  )}
                  {slip.attendanceBonus > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">Attendance Bonus</span>
                      <span className="font-mono font-semibold tabular-nums">{fmt(slip.attendanceBonus)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-600">OT Pay (1.5x)</span>
                    <span className="font-mono font-semibold tabular-nums">{fmt(slip.otPay)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Double OT Pay (2.0x)</span>
                    <span className="font-mono font-semibold tabular-nums">{fmt(slip.doubleOtPay)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 font-bold text-slate-900">
                    <span>Gross Pay</span>
                    <span className="font-mono tabular-nums">{fmt(slip.grossPay)}</span>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl p-3.5 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700 border-b border-slate-100 pb-1.5">
                    Deductions
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Employee EPF (8%)</span>
                    <span className="font-mono font-semibold tabular-nums">{fmt(slip.epfEmployee8)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Approved POS Cash Shortages</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {fmt(slip.posShortageDeduction)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Salary Advances</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {fmt(slip.salaryAdvanceDeduction)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Other Deductions</span>
                    <span className="font-mono font-semibold tabular-nums">{fmt(slip.otherDeductions)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 font-bold text-rose-700">
                    <span>Total Deductions</span>
                    <span className="font-mono tabular-nums">{fmt(slip.totalDeductions)}</span>
                  </div>
                </div>
              </div>

              {/* Net Pay Banner */}
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between">
                <span className="text-sm font-bold text-emerald-900">NET PAYABLE</span>
                <span className="text-lg font-mono font-extrabold text-emerald-700 tabular-nums">
                  {fmt(slip.netPay)}
                </span>
              </div>

              {/* Statutory Employer Contributions */}
              <div className="text-[11px] text-slate-500 bg-slate-50 rounded-lg px-3 py-2 border border-slate-200/70 flex flex-wrap justify-between gap-2">
                <span>
                  Employer EPF (12% — non-deducted):{' '}
                  <strong className="font-mono text-slate-700 tabular-nums">{fmt(slip.epfEmployer12)}</strong>
                </span>
                <span>
                  Employer ETF (3% — non-deducted):{' '}
                  <strong className="font-mono text-slate-700 tabular-nums">{fmt(slip.etfEmployer3)}</strong>
                </span>
              </div>

              {/* Signature Blocks */}
              <div className="grid grid-cols-2 gap-8 pt-6 text-xs text-slate-600">
                <div className="border-t border-slate-300 pt-2 text-center">Employee Signature</div>
                <div className="border-t border-slate-300 pt-2 text-center">Authorized By (Dr. Deegayu)</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
