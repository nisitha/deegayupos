/**
 * RFC-4180 biometric/attendance CSV parser & shift-day builder.
 * Ported & adapted from Suneth Payroll.
 */

export const EXPECTED_HEADERS = [
  'sName',
  'sJobNo',
  'sCard',
  'Date',
  'Time',
  'IN/OUT',
  'ReadID',
  'EventMainCode',
  'EventSubCode',
  'AttendanceStatus',
  'SerialNo',
];

const UNCONFIRMED_EVENT_CODES = new Set(['155', '38', '49']);

export interface ParsedPunchRecord {
  row: number;
  sName: string;
  sJobNo: string;
  sCard: string;
  date: string;
  time: string;
  inOut: string;
  eventMainCode: string;
  isUnconfirmed: boolean;
}

export interface BuiltShiftDay {
  id: string;
  sJobNo: string;
  sName: string;
  date: string;
  punches: Array<{ time: string; inOut: string }>;
  flags: string[];
  status: 'pending' | 'approved' | 'rejected';
}

export function stripBom(text: string): string {
  if (typeof text !== 'string') return '';
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function stripLeadingApostrophe(val: string): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  return trimmed.startsWith("'") ? trimmed.slice(1) : trimmed;
}

export function parseCsvRows(rawText: string): string[][] {
  const text = stripBom(rawText);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

export function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y = 0, m = 1, d = 1] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTime(timeStr: string): boolean {
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(timeStr)) return false;
  const [h = 0, m = 0, s = 0] = timeStr.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59 && s >= 0 && s <= 59;
}

export function parseAttendanceCsv(
  rawText: string,
  options: { startDate?: string; endDate?: string } = {}
) {
  const { startDate = '', endDate = '' } = options;
  const rows = parseCsvRows(rawText);

  if (rows.length === 0) {
    return {
      records: [] as ParsedPunchRecord[],
      duplicates: [] as Array<{ row: number; message: string }>,
      errors: [{ row: 0, message: 'CSV file is empty' }],
      headersValid: false,
      missingHeaders: EXPECTED_HEADERS,
    };
  }

  const headerRow = rows[0]!.map((h) => stripLeadingApostrophe(h));
  const idxMap = new Map<string, number>();
  headerRow.forEach((h, i) => idxMap.set(h, i));

  const missingHeaders = ['sName', 'sJobNo', 'Date', 'Time'].filter((h) => !idxMap.has(h));
  const headersValid = missingHeaders.length === 0;

  const records: ParsedPunchRecord[] = [];
  const duplicates: Array<{ row: number; message: string }> = [];
  const errors: Array<{ row: number; message: string }> = [];
  const seen = new Set<string>();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const get = (col: string) => stripLeadingApostrophe(r[idxMap.get(col) ?? -1] || '');
    const sName = get('sName');
    const sJobNo = get('sJobNo');
    const sCard = get('sCard');
    const date = get('Date');
    const time = get('Time');
    const inOut = get('IN/OUT').toUpperCase();
    const eventMainCode = get('EventMainCode');

    if (!sJobNo) {
      errors.push({ row: i + 1, message: 'Missing Employee ID (sJobNo)' });
      continue;
    }
    if (!isValidIsoDate(date)) {
      errors.push({ row: i + 1, message: `Invalid Date: ${date}` });
      continue;
    }
    if (startDate && date < startDate) continue;
    if (endDate && date > endDate) continue;
    if (!isValidTime(time)) {
      errors.push({ row: i + 1, message: `Invalid Time: ${time}` });
      continue;
    }

    const dedupKey = `${sJobNo}|${date}|${time}|${inOut}`;
    if (seen.has(dedupKey)) {
      duplicates.push({ row: i + 1, message: `Duplicate punch ${dedupKey}` });
      continue;
    }
    seen.add(dedupKey);

    records.push({
      row: i + 1,
      sName,
      sJobNo,
      sCard,
      date,
      time,
      inOut,
      eventMainCode,
      isUnconfirmed: UNCONFIRMED_EVENT_CODES.has(eventMainCode),
    });
  }

  return { records, duplicates, errors, headersValid, missingHeaders };
}

export function buildShiftDays(records: ParsedPunchRecord[]): BuiltShiftDay[] {
  const grouped = new Map<string, ParsedPunchRecord[]>();
  for (const rec of records) {
    const key = `${rec.sJobNo}__${rec.date}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(rec);
  }

  const result: BuiltShiftDay[] = [];
  for (const [key, punches] of grouped.entries()) {
    punches.sort((a, b) => a.time.localeCompare(b.time));
    const flags: string[] = [];
    if (punches.length < 2) flags.push('missing');
    if (punches.length > 2) flags.push('multiple');
    if (punches.some((p) => p.isUnconfirmed)) flags.push('unconfirmed');

    result.push({
      id: key,
      sJobNo: punches[0]!.sJobNo,
      sName: punches[0]!.sName,
      date: punches[0]!.date,
      punches: punches.map((p) => ({ time: p.time, inOut: p.inOut })),
      flags,
      status: 'pending',
    });
  }

  result.sort((a, b) => a.date.localeCompare(b.date) || a.sJobNo.localeCompare(b.sJobNo));
  return result;
}
