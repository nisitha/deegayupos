/**
 * Shift-based OT suggestion engine.
 * Keeps suggested minutes/pay strictly separate from manual approvals.
 */
import type { PayrollPolicy } from './payrollEngine';

export interface ShiftPunch {
  time: string; // HH:MM or HH:MM:SS
  inOut?: string;
}

export interface ShiftDayInput {
  date: string; // YYYY-MM-DD
  punches: ShiftPunch[];
  flags?: string[];
}

export interface EmployeeScheduleInput {
  basicSalaryCents?: number;
  scheduleOverride?: boolean;
  shiftStart?: string;
  shiftEnd?: string;
  unpaidBreakMinutes?: number;
  workdays?: string[];
}

export interface ShiftSuggestionResult {
  suggestedRegularMinutes: number;
  suggestedOtMinutes: number;
  suggestedDoubleOtMinutes: number;
  suggestedPayCents: number;
  reviewFlags: string[];
  isDoubleOtDay: boolean;
}

export function hhmmToMinutes(hhmm: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(String(hhmm || ''))) return null;
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function timeStrToMinutes(timeStr: string): number {
  const parts = String(timeStr || '').split(':').map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return 0;
  return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
}

export function getDayName(isoDate: string): string {
  const [y = 0, m = 1, d = 1] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dt.getUTCDay()] ?? 'Sunday';
}

export function getEffectiveSchedule(employee: EmployeeScheduleInput | null, policy: PayrollPolicy) {
  if (employee && employee.scheduleOverride) {
    return {
      shiftStart: employee.shiftStart || policy.defaultShiftStart || '08:30',
      shiftEnd: employee.shiftEnd || policy.defaultShiftEnd || '17:30',
      unpaidBreakMinutes: Number.isFinite(employee.unpaidBreakMinutes)
        ? (employee.unpaidBreakMinutes as number)
        : (policy.defaultUnpaidBreakMinutes ?? 60),
      workdays:
        Array.isArray(employee.workdays) && employee.workdays.length
          ? employee.workdays
          : policy.defaultWorkdays || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    };
  }
  return {
    shiftStart: policy.defaultShiftStart || '08:30',
    shiftEnd: policy.defaultShiftEnd || '17:30',
    unpaidBreakMinutes: policy.defaultUnpaidBreakMinutes ?? 60,
    workdays: policy.defaultWorkdays || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  };
}

export function computeShiftSuggestion(
  shiftDay: ShiftDayInput,
  employee: EmployeeScheduleInput | null,
  policy: PayrollPolicy
): ShiftSuggestionResult {
  const schedule = getEffectiveSchedule(employee, policy);
  const schedStartMin = hhmmToMinutes(schedule.shiftStart) ?? 510;
  const schedEndMin = hhmmToMinutes(schedule.shiftEnd) ?? 1050;
  const breakMin = Math.max(0, Math.round(schedule.unpaidBreakMinutes || 0));

  const dayName = getDayName(shiftDay.date);
  const isHoliday = (policy.holidays || []).includes(shiftDay.date);
  const isRestDay = (policy.restDays || []).includes(dayName) || !schedule.workdays.includes(dayName);
  const isDoubleOtDay = isHoliday || isRestDay;

  const reviewFlags = new Set<string>(shiftDay.flags || []);
  const punches = shiftDay.punches || [];

  let suggestedRegularMinutes = 0;
  let suggestedOtMinutes = 0;
  let suggestedDoubleOtMinutes = 0;

  if (schedEndMin <= schedStartMin) {
    reviewFlags.add('overnight');
  } else if (punches.length === 0 || punches.length === 1) {
    reviewFlags.add('missing');
  } else if (punches.length > 2) {
    reviewFlags.add('multiple');
  } else if (punches.length === 2) {
    const p0 = punches[0]!;
    const p1 = punches[1]!;
    const inMin = timeStrToMinutes(p0.time);
    const outMin = timeStrToMinutes(p1.time);
    const spanMin = outMin - inMin;

    const io0 = (p0.inOut || '').toUpperCase();
    const io1 = (p1.inOut || '').toUpperCase();
    const hasUnlabeled = !io0 || io0 === 'NULL' || !io1 || io1 === 'NULL';
    const hasReversedLabels = !hasUnlabeled && (io0 === 'OUT' || io1 === 'IN');

    let blocked = false;

    if (spanMin <= 0 || hasReversedLabels) {
      reviewFlags.add('ambiguous');
      blocked = true;
    } else if (spanMin < 60 || spanMin > 16 * 60) {
      reviewFlags.add('outlier');
      blocked = true;
    } else if (inMin >= 20 * 60) {
      reviewFlags.add('overnight');
      blocked = true;
    }

    if (hasUnlabeled && !policy.inferUnlabeledTwoPunch) {
      reviewFlags.add('ambiguous');
      blocked = true;
    }

    if (!blocked) {
      if (isDoubleOtDay) {
        suggestedDoubleOtMinutes = Math.max(0, spanMin - breakMin);
      } else {
        const overlapStart = Math.max(inMin, schedStartMin);
        const overlapEnd = Math.min(outMin, schedEndMin);
        const rawOverlap = Math.max(0, overlapEnd - overlapStart);
        suggestedRegularMinutes = Math.max(0, rawOverlap - breakMin);
        suggestedOtMinutes = Math.max(0, outMin - Math.max(inMin, schedEndMin));
      }
    }
  }

  const divisorMinutes = Math.max(1, policy.divisorDays * policy.standardHoursPerDay * 60);
  const basicCents = employee?.basicSalaryCents || 0;
  const otPayCents = Math.round((basicCents * policy.otMultiplier * suggestedOtMinutes) / divisorMinutes);
  const doubleOtPayCents = Math.round(
    (basicCents * policy.doubleOtMultiplier * suggestedDoubleOtMinutes) / divisorMinutes
  );

  return {
    suggestedRegularMinutes,
    suggestedOtMinutes,
    suggestedDoubleOtMinutes,
    suggestedPayCents: otPayCents + doubleOtPayCents,
    reviewFlags: Array.from(reviewFlags),
    isDoubleOtDay,
  };
}

// ============================================================================
// DEEGAYU WEDA MADURA FINALIZED SALARY & OT ENGINE
// ============================================================================

export interface DeegayuDayMetrics {
  workedDay: number; // 1 for Mon-Sat non-commercial-holiday, 0 otherwise
  holidayDay: number; // 1 for commercial holiday, 0 otherwise
  normalOtMinutes: number; // 1.5x OT
  doubleOtMinutes: number; // 2.0x OT (Sunday post 8h + 1h lunch)
}

export function calculateDeegayuDayMetrics(
  dateStr: string,
  actualInMinutes: number,
  actualOutMinutes: number,
  commercialHolidayDates: Set<string>
): DeegayuDayMetrics {
  const effectiveIn = Math.max(actualInMinutes, 7 * 60 + 30); // 07:30 clamp
  const span = Math.max(0, actualOutMinutes - effectiveIn);

  if (commercialHolidayDates.has(dateStr)) {
    return {
      workedDay: 0,
      holidayDay: 1,
      normalOtMinutes: 0,
      doubleOtMinutes: 0,
    };
  }

  const dayName = getDayName(dateStr);
  if (dayName === 'Sunday') {
    const first8h = Math.min(span, 480);
    const postLunch = Math.max(0, span - 480 - 60);
    return {
      workedDay: 0,
      holidayDay: 0,
      normalOtMinutes: first8h,
      doubleOtMinutes: postLunch,
    };
  }

  if (dayName === 'Saturday') {
    // 5 hours (300 mins) with NO lunch deduction
    const ot = Math.max(0, span - 300);
    return {
      workedDay: span > 0 ? 1 : 0,
      holidayDay: 0,
      normalOtMinutes: ot,
      doubleOtMinutes: 0,
    };
  }

  // Monday - Friday: 8 hours + 1 hour unpaid lunch = 540 mins
  const ot = Math.max(0, span - 540);
  return {
    workedDay: span > 0 ? 1 : 0,
    holidayDay: 0,
    normalOtMinutes: ot,
    doubleOtMinutes: 0,
  };
}

export interface DeegayuMonthlySummary {
  workedDays: number;
  holidayDays: number;
  normalOtHours: number;
  doubleOtHours: number;
  dailyPay: number;
  holidayPay: number;
  normalOtHourlyRate: number;
  doubleOtHourlyRate: number;
  normalOtPay: number;
  doubleOtPay: number;
  grossPay: number;
  epfEmployee8: number;
  epfEmployer12: number;
  etfEmployer3: number;
  netPayBeforeShortages: number;
}

export function calculateDeegayuMonthlySummary(
  days: Array<{ date: string; inMinutes: number; outMinutes: number }>,
  commercialHolidayDates: Set<string>,
  attendanceBonus = 0
): DeegayuMonthlySummary {
  let workedDays = 0;
  let holidayDays = 0;
  let normalOtMinutes = 0;
  let doubleOtMinutes = 0;

  for (const d of days) {
    const m = calculateDeegayuDayMetrics(d.date, d.inMinutes, d.outMinutes, commercialHolidayDates);
    workedDays += m.workedDay;
    holidayDays += m.holidayDay;
    normalOtMinutes += m.normalOtMinutes;
    doubleOtMinutes += m.doubleOtMinutes;
  }

  const dailyPay = workedDays * 1200;
  const holidayPay = holidayDays * 2400;
  const epfBase = dailyPay + holidayPay;

  const normalOtHours = Math.round((normalOtMinutes / 60) * 100) / 100;
  const doubleOtHours = Math.round((doubleOtMinutes / 60) * 100) / 100;

  const normalOtHourlyRate = Math.round((((workedDays * 1200) * 1.5) / 200) * 100) / 100;
  const doubleOtHourlyRate = 300; // (1200 * 2.0) / 8

  const normalOtPay = Math.round(normalOtHours * normalOtHourlyRate * 100) / 100;
  const doubleOtPay = Math.round(doubleOtHours * doubleOtHourlyRate * 100) / 100;

  const grossPay = Math.round((epfBase + attendanceBonus + normalOtPay + doubleOtPay) * 100) / 100;
  const epfEmployee8 = Math.round(epfBase * 0.08 * 100) / 100;
  const epfEmployer12 = Math.round(epfBase * 0.12 * 100) / 100;
  const etfEmployer3 = Math.round(epfBase * 0.03 * 100) / 100;
  const netPayBeforeShortages = Math.round((grossPay - epfEmployee8) * 100) / 100;

  return {
    workedDays,
    holidayDays,
    normalOtHours,
    doubleOtHours,
    dailyPay,
    holidayPay,
    normalOtHourlyRate,
    doubleOtHourlyRate,
    normalOtPay,
    doubleOtPay,
    grossPay,
    epfEmployee8,
    epfEmployer12,
    etfEmployer3,
    netPayBeforeShortages,
  };
}
