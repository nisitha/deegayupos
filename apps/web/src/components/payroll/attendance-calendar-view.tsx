'use client';

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { Calendar, Clock, Edit3, Trash2, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface EmployeeRow {
  id: string;
  emp_code: string;
  full_name: string;
}

interface AttendanceRow {
  id: string;
  employee_id: string;
  date: string; // YYYY-MM-DD
  in_time: string | null;
  out_time: string | null;
  regular_hours: number;
  normal_ot_hours: number;
  double_ot_hours: number;
  is_double_ot_day: boolean;
  notes: string | null;
}

interface AttendanceCalendarViewProps {
  initialMonth?: string; // YYYY-MM
}

function fmtTime(iso: string | null): string {
  if (!iso) return '--:--';
  try {
    return new Date(iso).toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Colombo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '--:--';
  }
}

function branchCodeFromNotes(notes: string | null): string {
  const n = (notes || '').toLowerCase();
  if (n.includes('giriulla')) return 'GIR';
  if (n.includes('alawwa')) return 'ALW';
  if (n.includes('dambadeniya')) return 'DAM';
  return '';
}

export function AttendanceCalendarView({ initialMonth = '2026-11' }: AttendanceCalendarViewProps) {
  const [month, setMonth] = useState(initialMonth);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState<string>('ALL');
  const [records, setRecords] = useState<AttendanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [queryError, setQueryError] = useState<string | null>(null);

  useEffect(() => {
    setMonth(initialMonth);
  }, [initialMonth]);

  // Day editor modal state
  const [editingDay, setEditingDay] = useState<{
    date: string;
    employeeId: string;
    existing?: AttendanceRow;
  } | null>(null);
  const [formIn, setFormIn] = useState('08:00');
  const [formOut, setFormOut] = useState('17:00');
  const [formBranch, setFormBranch] = useState('Dambadeniya');
  const [formStatus, setFormStatus] = useState<'PRESENT' | 'POYA' | 'PAID_LEAVE' | 'NO_PAY' | 'OFF'>('PRESENT');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setQueryError(null);
    try {
      const [y = 2026, m = 11] = month.split('-').map(Number);
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;

      const [empRes, attRes] = await Promise.all([
        supabase.from('payroll_employees').select('id, emp_code, full_name').order('full_name'),
        supabase
          .from('payroll_attendance')
          .select('id, employee_id, date, in_time, out_time, regular_hours, normal_ot_hours, double_ot_hours, is_double_ot_day, notes')
          .gte('date', `${month}-01`)
          .lte('date', endDate)
          .order('date', { ascending: true }),
      ]);

      if (empRes.error) setQueryError(empRes.error.message);
      if (attRes.error) setQueryError(attRes.error.message);

      const emps = (empRes.data || []) as EmployeeRow[];
      setEmployees(emps);
      if (selectedEmpId === 'ALL' && emps.length > 0) {
        setSelectedEmpId(emps[0]!.id);
      }
      setRecords((attRes.data || []) as AttendanceRow[]);
    } catch (err: any) {
      setQueryError(err?.message || 'Failed to load attendance records');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredRecords = useMemo(() => {
    if (selectedEmpId === 'ALL') return records;
    return records.filter((r) => r.employee_id === selectedEmpId);
  }, [records, selectedEmpId]);

  const totals = useMemo(() => {
    let days = 0;
    let reg = 0;
    let ot = 0;
    let dot = 0;
    for (const r of filteredRecords) {
      days += 1;
      reg += Number(r.regular_hours || 0);
      ot += Number(r.normal_ot_hours || 0);
      dot += Number(r.double_ot_hours || 0);
    }
    return { days, reg, ot, dot };
  }, [filteredRecords]);

  // Build 7-col Mon-Sun calendar grid
  const calendarCells = useMemo(() => {
    const [y = 2026, m = 11] = month.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
    const leadingBlanks = (firstDow + 6) % 7; // Mon=0..Sun=6

    const cells: Array<{ date: string | null; dayNum: number | null; rows: AttendanceRow[] }> = [];
    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({ date: null, dayNum: null, rows: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${month}-${String(d).padStart(2, '0')}`;
      const dayRows = filteredRecords.filter((r) => String(r.date).slice(0, 10) === iso);
      cells.push({ date: iso, dayNum: d, rows: dayRows });
    }
    return cells;
  }, [month, filteredRecords]);

  const openDayModal = (date: string, existing?: AttendanceRow) => {
    const empId = existing?.employee_id || (selectedEmpId !== 'ALL' ? selectedEmpId : employees[0]?.id || '');
    if (!empId) return;
    setEditingDay({ date, employeeId: empId, existing });
    setFormIn(existing?.in_time ? fmtTime(existing.in_time) : '08:00');
    setFormOut(existing?.out_time ? fmtTime(existing.out_time) : '17:00');
    const n = (existing?.notes || '').toLowerCase();
    setFormBranch(n.includes('giriulla') ? 'Giriulla' : n.includes('alawwa') ? 'Alawwa' : 'Dambadeniya');
    setFormStatus(
      existing?.is_double_ot_day
        ? 'POYA'
        : n.includes('no-pay')
        ? 'NO_PAY'
        : n.includes('paid leave')
        ? 'PAID_LEAVE'
        : n.includes('off')
        ? 'OFF'
        : 'PRESENT'
    );
  };

  const handleSaveDay = async () => {
    if (!editingDay) return;
    setSaving(true);
    try {
      const { date, employeeId, existing } = editingDay;
      if (formStatus === 'OFF') {
        if (existing?.id) {
          await supabase.from('payroll_attendance').delete().eq('id', existing.id);
        }
        setEditingDay(null);
        await loadData();
        return;
      }

      const inTs = `${date}T${formIn}:00+05:30`;
      const outTs = `${date}T${formOut}:00+05:30`;
      const isPoya = formStatus === 'POYA';
      const noteText =
        formStatus === 'POYA'
          ? `${formBranch} (Poya Day)`
          : formStatus === 'NO_PAY'
          ? `${formBranch} (No-Pay Leave)`
          : formStatus === 'PAID_LEAVE'
          ? `${formBranch} (Paid Leave)`
          : formBranch;

      const payload = {
        employee_id: employeeId,
        date,
        in_time: inTs,
        out_time: outTs,
        regular_hours: isPoya || formStatus === 'NO_PAY' ? 0 : 8,
        normal_ot_hours: 0,
        double_ot_hours: isPoya ? 8 : 0,
        is_double_ot_day: isPoya,
        notes: noteText,
      };

      if (existing?.id) {
        await supabase.from('payroll_attendance').update(payload).eq('id', existing.id);
      } else {
        await supabase.from('payroll_attendance').insert({ id: crypto.randomUUID(), ...payload });
      }
      setEditingDay(null);
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDay = async () => {
    if (!editingDay?.existing?.id) return;
    setSaving(true);
    try {
      await supabase.from('payroll_attendance').delete().eq('id', editingDay.existing.id);
      setEditingDay(null);
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden space-y-4 p-4 sm:p-5">
      {/* Top Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {employees.map((emp) => (
            <button
              key={emp.id}
              type="button"
              onClick={() => setSelectedEmpId(emp.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                selectedEmpId === emp.id
                  ? 'bg-[#005BD3] text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {emp.full_name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelectedEmpId('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              selectedEmpId === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            All Staff
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1">
            <span>
              Days: <strong>{totals.days}</strong>
            </span>
            <span>•</span>
            <span>
              Reg: <strong>{totals.reg.toFixed(1)}h</strong>
            </span>
            <span>•</span>
            <span>
              OT: <strong>{totals.ot.toFixed(1)}h</strong>
            </span>
            <span>•</span>
            <span className="text-violet-700">
              2x: <strong>{totals.dot.toFixed(1)}h</strong>
            </span>
          </div>

          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#005BD3]"
          />
        </div>
      </div>

      {queryError && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
          Error loading attendance: {queryError}
        </div>
      )}

      {/* 7-Column Monthly Calendar Grid */}
      {loading ? (
        <div className="p-8 text-center text-xs text-slate-400">Loading attendance calendar...</div>
      ) : (
        <div className="grid grid-cols-7 gap-1.5 text-xs">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="py-1.5 text-center text-[11px] font-bold text-slate-500 uppercase">
              {d}
            </div>
          ))}

          {calendarCells.map((cell, idx) => {
            if (!cell.date) {
              return <div key={`blank-${idx}`} className="min-h-[82px] rounded-xl bg-slate-50/40" />;
            }
            const firstRow = cell.rows[0];
            const isMissingPunch = firstRow && (!firstRow.in_time || !firstRow.out_time);
            const isPoya = Boolean(firstRow?.is_double_ot_day);
            const bCode = firstRow ? branchCodeFromNotes(firstRow.notes) : '';

            return (
              <button
                key={cell.date}
                type="button"
                onClick={() => openDayModal(cell.date!, firstRow)}
                className={`min-h-[82px] p-2 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                  isPoya
                    ? 'bg-violet-50/70 border-violet-200 hover:border-violet-400'
                    : isMissingPunch
                    ? 'bg-amber-50/70 border-amber-300 hover:border-amber-500'
                    : firstRow
                    ? 'bg-emerald-50/40 border-emerald-200/80 hover:border-emerald-400'
                    : 'bg-slate-50/60 border-slate-200/70 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="font-mono font-bold text-slate-800 tabular-nums">{cell.dayNum}</span>
                  {bCode && (
                    <span className="px-1.5 py-0.2 text-[9px] font-bold rounded bg-slate-800 text-white">
                      {bCode}
                    </span>
                  )}
                </div>

                {firstRow ? (
                  <div className="space-y-0.5 mt-1">
                    {isPoya ? (
                      <span className="inline-block px-1.5 py-0.5 text-[9px] font-bold rounded bg-violet-100 text-violet-800">
                        Poya 2x
                      </span>
                    ) : isMissingPunch ? (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[9px] font-bold rounded bg-amber-100 text-amber-800">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        Review
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[9px] font-bold rounded bg-emerald-100 text-emerald-800">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        Present
                      </span>
                    )}
                    <div className="text-[10px] font-mono text-slate-600 tabular-nums truncate">
                      {fmtTime(firstRow.in_time)}–{fmtTime(firstRow.out_time)}
                    </div>
                  </div>
                ) : (
                  <div className="text-[10px] text-slate-400 mt-1">Off</div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Click-a-Day Detail & Edit Modal */}
      {editingDay && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#005BD3]" />
                <h4 className="text-sm font-bold text-slate-900">Edit Attendance — {editingDay.date}</h4>
              </div>
              <button
                type="button"
                onClick={() => setEditingDay(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-600 flex items-center gap-1">
                  <Clock className="w-3 h-3" /> Clock In
                </span>
                <input
                  type="time"
                  value={formIn}
                  onChange={(e) => setFormIn(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-600 flex items-center gap-1">
                  <Clock className="w-3 h-3" /> Clock Out
                </span>
                <input
                  type="time"
                  value={formOut}
                  onChange={(e) => setFormOut(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-600">Branch</span>
                <select
                  value={formBranch}
                  onChange={(e) => setFormBranch(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                >
                  <option value="Alawwa">Alawwa</option>
                  <option value="Dambadeniya">Dambadeniya</option>
                  <option value="Giriulla">Giriulla</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-600">Day Status</span>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                >
                  <option value="PRESENT">Present</option>
                  <option value="POYA">Poya / Holiday (2x)</option>
                  <option value="PAID_LEAVE">Paid Leave</option>
                  <option value="NO_PAY">No-Pay Leave</option>
                  <option value="OFF">Off (Remove Entry)</option>
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              {editingDay.existing?.id ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDeleteDay}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingDay(null)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveDay}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#005BD3] hover:bg-[#004BB0] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving...' : 'Save Day'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
