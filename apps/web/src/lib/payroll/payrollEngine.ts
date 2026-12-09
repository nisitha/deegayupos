/**
 * Payroll calculation engine using integer cents (LKR * 100) and integer minutes.
 * Ported & adapted from Suneth Payroll for Deegayu Weda Madhura (Pvt) Ltd.
 */

export interface PayrollPolicy {
  divisorDays: number;
  standardHoursPerDay: number;
  otMultiplier: number;
  doubleOtMultiplier: number;
  epfEmployeeRate: number;
  epfEmployerRate: number;
  etfEmployerRate: number;
  restDays: string[];
  holidays: string[];
  defaultShiftStart: string;
  defaultShiftEnd: string;
  defaultUnpaidBreakMinutes: number;
  defaultWorkdays: string[];
  inferUnlabeledTwoPunch: boolean;
  policyConfirmed: boolean;
}

export const DEFAULT_POLICY: PayrollPolicy = {
  divisorDays: 26,
  standardHoursPerDay: 8,
  otMultiplier: 1.5,
  doubleOtMultiplier: 2.0,
  epfEmployeeRate: 0.08,
  epfEmployerRate: 0.12,
  etfEmployerRate: 0.03,
  restDays: ['Sunday'],
  holidays: [],
  defaultShiftStart: '08:30',
  defaultShiftEnd: '17:30',
  defaultUnpaidBreakMinutes: 60,
  defaultWorkdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  inferUnlabeledTwoPunch: false,
  policyConfirmed: true,
};

export function formatLkr(cents: number): string {
  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  const sign = safeCents < 0 ? '-' : '';
  const abs = Math.abs(safeCents);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}LKR ${whole.toLocaleString('en-US')}.${frac}`;
}

export function lkrToCents(lkr: number | string): number {
  const num = Number(lkr);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function centsToLkr(cents: number): number {
  return Math.round(cents) / 100;
}

export interface PayrollEmployeeInput {
  sJobNo: string;
  name: string;
  basicSalaryCents: number;
  fixedAllowanceCents?: number;
  attendanceBonusCents?: number;
  epfEligible?: boolean;
}

export interface PayrollShiftDayInput {
  sJobNo: string;
  date: string;
  status: 'pending' | 'approved' | 'rejected' | string;
  approvedRegularMinutes?: number;
  approvedOtMinutes?: number;
  approvedDoubleOtMinutes?: number;
  breakMinutes?: number;
  flags?: string[];
}

export interface PayrollGateResult {
  canFinalize: boolean;
  status: 'READY_DRAFT_BEFORE_TAX' | 'GATED_DRAFT';
  blockers: string[];
}

export function evaluatePayrollGates({
  policy,
  employees,
  shiftDays,
  period = {},
  missingIdRows = 0,
}: {
  policy: PayrollPolicy;
  employees: PayrollEmployeeInput[];
  shiftDays: PayrollShiftDayInput[];
  period?: { startDate?: string; endDate?: string };
  missingIdRows?: number;
}): PayrollGateResult {
  const blockers: string[] = [];

  if (missingIdRows > 0) {
    blockers.push(`${missingIdRows} row(s) in period have missing Employee ID and are held out.`);
  }

  if (!period.startDate || !period.endDate) {
    blockers.push('A valid period start and end date (within 31 days) is required.');
  } else {
    const startMs = Date.parse(`${period.startDate}T00:00:00Z`);
    const endMs = Date.parse(`${period.endDate}T00:00:00Z`);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
      blockers.push('Period date range is invalid.');
    } else {
      const days = Math.floor((endMs - startMs) / 86400000) + 1;
      if (days > 31) {
        blockers.push(`Period span (${days} days) exceeds 1 month (31 days); filter to a single pay period.`);
      }
    }
  }

  if (!policy.policyConfirmed) {
    blockers.push('Pay policy is not confirmed.');
  }

  if (!employees || employees.length === 0) {
    blockers.push('Employee roster is empty.');
  } else {
    const missingSalary = employees.filter((e) => !e.basicSalaryCents || e.basicSalaryCents <= 0);
    if (missingSalary.length > 0) {
      blockers.push(
        `${missingSalary.length} employee(s) missing a valid Basic Salary: ${missingSalary.map((e) => e.sJobNo).join(', ')}.`
      );
    }
  }

  if (!shiftDays || shiftDays.length === 0) {
    blockers.push('No attendance shift-days loaded for the period.');
  } else {
    const missingPunch = shiftDays.filter((d) => (d.flags || []).includes('missing'));
    if (missingPunch.length > 0) {
      blockers.push(`${missingPunch.length} shift-day(s) have unresolved missing punches.`);
    }
    const unapproved = shiftDays.filter((d) => d.status !== 'approved');
    if (unapproved.length > 0) {
      blockers.push(`${unapproved.length} shift-day(s) are not yet manually approved.`);
    }
  }

  return {
    canFinalize: blockers.length === 0,
    status: blockers.length === 0 ? 'READY_DRAFT_BEFORE_TAX' : 'GATED_DRAFT',
    blockers,
  };
}

export function sanitizeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function exportPayrollCsv(headers: string[], rows: unknown[][]): string {
  const escape = (v: unknown) => {
    const s = sanitizeCsvCell(v).replace(/"/g, '""');
    return /[",\n\r]/.test(s) ? `"${s}"` : s;
  };
  return [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\r\n');
}
