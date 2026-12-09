/**
 * Leave tracking & manual adjustment/advance helpers.
 * Ported & adapted from suneth-trial/payroll.mjs for Deegayu Weda Madhura (Pvt) Ltd.
 */

export type LeaveType = 'ANNUAL' | 'CASUAL' | 'MEDICAL' | 'NO_PAY';

export interface LeaveEntry {
  id: string;
  employeeId: string;
  date: string; // YYYY-MM-DD
  leaveType: LeaveType;
  days: number;
  notes?: string;
}

export interface ManualAdjustmentEntry {
  id: string;
  employeeId: string;
  type: 'BONUS' | 'ALLOWANCE' | 'ADVANCE' | 'POS_SHORTAGE' | 'OTHER_DEDUCTION';
  amountLkr: number;
  approved: boolean;
  description?: string;
}

export function summarizeLeaveAndAdjustments(
  leaves: LeaveEntry[],
  adjustments: ManualAdjustmentEntry[],
  dailyRateLkr: number
) {
  const noPayDays = leaves
    .filter((l) => l.leaveType === 'NO_PAY')
    .reduce((sum, l) => sum + Number(l.days || 0), 0);
  const noPayDeduction = Math.round(noPayDays * dailyRateLkr * 100) / 100;

  let extraEarnings = 0;
  let advanceDeductions = 0;
  let posShortageDeductions = 0;
  let otherDeductions = 0;

  for (const adj of adjustments) {
    if (!adj.approved) continue;
    const amt = Math.max(0, Number(adj.amountLkr || 0));
    if (adj.type === 'BONUS' || adj.type === 'ALLOWANCE') {
      extraEarnings += amt;
    } else if (adj.type === 'ADVANCE') {
      advanceDeductions += amt;
    } else if (adj.type === 'POS_SHORTAGE') {
      posShortageDeductions += amt;
    } else {
      otherDeductions += amt;
    }
  }

  return {
    noPayDays,
    noPayDeduction,
    extraEarnings,
    advanceDeductions,
    posShortageDeductions,
    otherDeductions,
  };
}
