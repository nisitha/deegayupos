'use client';
import { useEffect, useState, useRef, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { useTenantBranch } from '@/context/tenant-branch-context';
import { isTrainingModeActive } from '@/lib/training-sandbox';
import './count.css';

type Branch = { id: string; name: string };
type Session = {
  id: string;
  session_code: string;
  created_at: string;
  status: string;
  done: number;
  total: number;
};
type Item = {
  id: string;
  pid: string;
  name: string;
  sku: string;
  barcode: string;
  alias: string;
  unit: string;
  batch: string;
  expiry: string;
  qty: number | null;
  packs: number | null;
  loose: number | null;
  revision: number;
  notes: string;
  by: string;
  system: number;
  cost: number;
  stale: boolean;
  batches: number;
  batchQty: number | null;
};
type Sheet = {
  ownerWorkflow: boolean;
  excluded: string[];
  started: string;
  submittedBy: string;
  approvedBy: string;
  rows: Item[];
  status: string;
  version: string;
  code: string;
  submission: string;
  openShift: boolean;
};
type Edit = { qty: string; packs: string; loose: string; notes: string; revision: number };
type Queue = Record<string, Edit>;
const message = (e: unknown) => (e as Error)?.message || 'Connection failed. Please retry.';
const label = (s: string) =>
  s === 'COMMITTED'
    ? 'Stock updated'
    : s === 'SUBMITTED'
      ? 'Earlier count'
      : s === 'IN_PROGRESS'
        ? 'Draft'
        : 'Cancelled';
const makeEdit = (r: Item): Edit => ({
  qty: String(r.qty ?? ''),
  packs: String(r.packs ?? ''),
  loose: String(r.loose ?? ''),
  revision: r.revision,
  notes: r.notes || '',
});
const mismatch = (r: Item) => r.batches > 1 || (r.batchQty != null && r.batchQty !== r.system);
const weighted = (r: Item) => ['g', 'ml'].includes(r.unit);
const diff = (r: Item) => (r.qty == null ? 0 : Number((r.qty - r.system).toFixed(3)));
const format = (n: number) => n.toLocaleString('en-LK', { maximumFractionDigits: 2 });
const login =
  'Please sign out and log in with your POS email and password. PIN alone cannot authorize stock counts.';
async function rpc<T>(actor: string, op: string, arg: object = {}): Promise<T> {
  if (isTrainingModeActive()) throw Error('Stock Count is unavailable in training mode.');
  const { data, error } = await supabase.rpc('branch_count', { op, arg: { ...arg, actor } });
  if (error) throw Error(error.message);
  return data as T;
}
export default function StockCount() {
  const { user, isLoading, selectedBranchId } = useTenantBranch();
  if (isLoading || !user) return <p>Checking access…</p>;
  if (user.role !== 'OWNER') return null;
  return <Access key={user.id + selectedBranchId} actor={user.id} preferred={selectedBranchId} />;
}
function Access({ actor, preferred }: { actor: string; preferred: string | null }) {
  const [access, set] = useState<{ owner: boolean; branches: Branch[] }>();
  const [branch, choose] = useState(''),
    [error, fail] = useState('');
  useEffect(() => {
    void (async () => {
      const { data } = await supabase.auth.getUser();
      if (data.user?.id !== actor) throw Error(login);
      const a = await rpc<{ owner: boolean; branches: Branch[] }>(actor, 'branches');
      if (!a.owner) throw Error('Owner only');
      if (!a.branches.length) throw Error('No authorized branches. Contact the Owner.');
      set(a);
      choose(a.branches.find((b) => b.id === preferred)?.id || a.branches[0]!.id);
    })().catch((e) => fail(message(e)));
  }, [actor, preferred]);
  const current = access?.branches.find((b) => b.id === branch);
  return (
    <div className="pc">
      {error ? (
        <p role="alert">{error}</p>
      ) : current && access ? (
        <Sessions key={branch} {...{ actor, branch, choose, current, ...access }} />
      ) : (
        <p>Checking branch access…</p>
      )}
    </div>
  );
}
function Sessions({
  actor,
  branch,
  branches,
  choose,
  current,
  owner,
}: {
  actor: string;
  branch: string;
  branches: Branch[];
  choose: (v: string) => void;
  current: Branch;
  owner: boolean;
}) {
  const [list, setList] = useState<Session[]>([]),
    [session, open] = useState(''),
    [busy, wait] = useState(true),
    [error, fail] = useState('');
  async function load(start = false) {
    wait(true);
    fail('');
    try {
      if (start) open(await rpc<string>(actor, 'start', { branch }));
      else setList(await rpc<Session[]>(actor, 'list', { branch }));
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void load();
  }, [branch, actor]);
  if (session)
    return (
      <Counter
        key={session}
        {...{ actor, branch, session }}
        name={current.name}
        exit={() => {
          open('');
          void load();
        }}
      />
    );
  const active = list.some((s) => ['IN_PROGRESS', 'SUBMITTED'].includes(s.status));
  return (
    <>
      <div className="pc-flex">
        <div>
          <small>INVENTORY / PHYSICAL STOCK</small>
          <h1>Stock Count</h1>
        </div>
        <select
          aria-label="Branch"
          value={branch}
          disabled={busy}
          onChange={(e) => choose(e.target.value)}
        >
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>
      <section>
        <h2>{current.name}</h2>
        <p>
          Enter the quantities reported by your team. Save a draft now and update stock separately
          after review.
        </p>
        <div className="pc-flex">
          {!active && (
            <button
              className="primary"
              disabled={busy}
              onClick={() => confirm('Start a draft for ' + current.name + '?') && void load(true)}
            >
              Start count
            </button>
          )}
          <button disabled={busy} onClick={() => void load()}>
            Refresh
          </button>
        </div>
      </section>
      {error && <p role="alert">{error}</p>}
      <h2>Sessions</h2>
      {busy
        ? 'Loading…'
        : !list.length
          ? 'No counts yet.'
          : list.map((s) => (
              <section className="pc-flex" key={s.id}>
                <div>
                  <strong>
                    {s.session_code} · {label(s.status)}
                  </strong>
                  <p>
                    {new Date(s.created_at).toLocaleString('en-GB')} · {s.done} of {s.total} counted
                  </p>
                </div>
                <button onClick={() => open(s.id)}>
                  {s.status === 'IN_PROGRESS'
                    ? 'Continue draft'
                    : owner && s.status === 'SUBMITTED'
                      ? 'Review'
                      : 'View'}
                </button>
              </section>
            ))}
    </>
  );
}
function Counter({
  actor,
  branch,
  session,
  name,
  exit,
}: {
  actor: string;
  branch: string;
  session: string;
  name: string;
  exit: () => void;
}) {
  const [sheet, set] = useState<Sheet>(),
    [busy, lock] = useState(true),
    [pending, edit] = useState<Queue>({});
  const [error, fail] = useState(''),
    [notice, say] = useState(''),
    [review, showReview] = useState(false);
  const [term, search] = useState(''),
    [filter, select] = useState('All'),
    [letter, jump] = useState(''),
    [page, go] = useState(0),
    [extras, found] = useState<Item[]>([]);
  const searchInput = useRef<HTMLInputElement>(null);
  const focusAfterSave = useRef(false);
  useEffect(() => {
    if (!busy && focusAfterSave.current) {
      focusAfterSave.current = false;
      searchInput.current?.focus({ preventScroll: true });
      searchInput.current?.scrollIntoView({ block: 'center' });
    }
  }, [busy, sheet]);
  const running = useRef(false);
  const call = <T,>(op: string, args: object = {}) =>
    rpc<T>(actor, op, { branch, session, ...args });
  const draft = sheet?.status === 'IN_PROGRESS',
    legacy = sheet?.status === 'SUBMITTED',
    open = draft || legacy;
  const count = Object.keys(pending).length,
    blocked = busy || count > 0;
  const rows = sheet?.rows || [];
  const excluded = (r: Item) => (open ? mismatch(r) : sheet?.excluded.includes(r.id));
  const eligible = rows.filter((r) => r.qty !== null && !excluded(r));
  const changes = eligible.filter((r) => diff(r) !== 0);
  const saved = rows.filter((r) => r.qty !== null).length;
  const skipped = saved - eligible.length;
  const stale = rows.filter((r) => r.stale);
  const needsRecount = stale.some((r) => r.qty !== null);
  const editable = draft && !review;
  const total = changes.reduce((sum, r) => sum + Math.round(diff(r) * r.cost * 100) / 100, 0);
  function reset() {
    go(0);
    found([]);
  }
  function clear() {
    search('');
    select('All');
    jump('');
    reset();
  }
  function move(n: number) {
    go(n);
    document.querySelector('.pc-tools')?.scrollIntoView();
  }
  async function run(op: string, args: object = {}, question = '') {
    if (running.current || (question && !confirm(question))) return;
    running.current = true;
    lock(true);
    fail('');
    say('');
    try {
      if (op === 'find') {
        const matches = await call<Item[]>('find', { term });
        found(matches);
        if (!matches.length) say('No other products found.');
        return;
      }
      const changes = Object.entries(pending).map(([id, d]) => {
        const qty = d.qty === '' ? null : Number(d.qty);
        const special = d.packs + d.loose !== '';
        return {
          id,
          revision: d.revision,
          qty,
          notes: d.notes,
          packs: special ? Number(d.packs) : null,
          loose: special ? Number(d.loose) : null,
        };
      });
      if (op === 'save_draft') await call(op, { version: sheet?.version, changes });
      else if (!['read', 'review'].includes(op))
        await call(op, { version: sheet?.version, ...args });
      const next = await call<Sheet>('read');
      if (!next.ownerWorkflow)
        throw Error('Owner workflow unavailable. Reload when the update is ready.');
      if (op === 'save_draft') {
        const lookup = new Map(next.rows.map((r) => [r.id, r]));
        for (const change of changes) {
          const row = lookup.get(change.id);
          if (
            !row ||
            row.revision !== change.revision + 1 ||
            row.qty !== change.qty ||
            row.packs !== change.packs ||
            row.loose !== change.loose ||
            (row.notes || '') !== change.notes
          )
            throw Error('Save could not be verified. Reload to check the stored values.');
        }
        say('Draft saved and verified · inventory unchanged');
      }
      if (op === 'finalize') {
        if (next.status !== 'COMMITTED')
          throw Error('Update could not be verified. Reload to check stock.');
        say('Stock updated · ' + name + ' · ' + next.code);
      }
      set(next);
      edit({});
      showReview(op === 'review');
      if (op === 'save_draft') {
        search('');
        reset();
        focusAfterSave.current = true;
      } else {
        clear();
        document.querySelector('.pc')?.scrollIntoView();
      }
      if (op === 'add') search(String(args && 'sku' in args ? args.sku : ''));
    } catch (e) {
      fail(message(e));
    } finally {
      running.current = false;
      lock(false);
    }
  }
  useEffect(() => {
    void run('read');
  }, [session]);
  useEffect(() => {
    if (!count) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [count]);
  function change(r: Item, k: 'qty' | 'packs' | 'loose' | 'notes', value: string) {
    if (k !== 'notes' && !(weighted(r) ? /^(?:\d{1,7}(?:\.\d{0,3})?)?$/ : /^\d{0,7}$/).test(value))
      return;
    const d = { ...(pending[r.id] || makeEdit(r)), [k]: value };
    if (r.unit === 'units')
      d.qty = d.packs === '' && d.loose === '' ? '' : String(+d.packs * 25 + +d.loose);
    const next = { ...pending, [r.id]: d };
    if (JSON.stringify(d) === JSON.stringify(makeEdit(r))) delete next[r.id];
    edit(next);
    say('');
  }
  const filtered = useMemo(
    () =>
      rows.filter(
        (r) =>
          (!review || r.qty !== null) &&
          (!letter || r.name.trim().toUpperCase().startsWith(letter)) &&
          [r.name, r.sku, r.barcode, r.alias, r.batch]
            .join(' ')
            .toLowerCase()
            .includes(term.trim().toLowerCase()) &&
          (filter === 'All' ||
            (filter === 'Blank' && r.qty === null) ||
            (filter === 'Saved' && r.qty !== null) ||
            (filter === 'Zero' && r.qty === 0) ||
            (filter === 'Changed' && r.stale) ||
            (filter === 'Unsaved' && pending[r.id]) ||
            (filter === 'Variance' && diff(r) !== 0) ||
            (filter === 'Excluded' && excluded(r))),
      ),
    [rows, letter, term, filter, pending, review],
  );
  const last = Math.max(0, Math.ceil(filtered.length / 30) - 1),
    index = Math.min(page, last);
  const pages = (
    <div className="pc-flex">
      <button disabled={!index} onClick={() => move(index - 1)}>
        Previous
      </button>
      <span>
        {filtered.length} items · {index + 1} / {last + 1}
      </span>
      <button disabled={index === last} onClick={() => move(index + 1)}>
        Next
      </button>
    </div>
  );
  return (
    <>
      <div className="pc-flex">
        <div>
          <small>
            {sheet?.code} · {sheet && label(sheet.status)}
          </small>
          <h1>
            {name} · {review ? 'Review changes' : 'Stock Count'}
          </h1>
        </div>
        <button disabled={blocked} onClick={exit}>
          Branches & history
        </button>
      </div>
      {sheet && (
        <>
          <p>
            {saved} of {rows.length} saved · {rows.length - saved} blank ·{' '}
            {new Date(sheet.started).toLocaleDateString('en-GB')}
          </p>
          {legacy && (
            <p className="warning">
              Earlier count by {sheet.submittedBy}.{' '}
              <button disabled={busy} onClick={() => void run('resume')}>
                Reopen draft
              </button>
            </p>
          )}
          {review && (
            <section>
              <h2>
                {changes.length} stock changes · LKR {format(total)} at cost
              </h2>
              <p>
                {changes.filter((r) => diff(r) < 0).length} decreases ·{' '}
                {changes.filter((r) => diff(r) > 0).length} increases ·{' '}
                {eligible.length - changes.length} unchanged
              </p>
              <p>
                {rows.length - saved} blanks and {skipped} saved counts with batch issues will be
                skipped. All eligible counts across all pages will be finalized.
              </p>
              {sheet.openShift && (
                <p className="warning">Close the shift and reload before updating stock.</p>
              )}
            </section>
          )}
          {stale.length > 0 && (
            <p className="warning">
              {stale.length} items changed since counting started.{' '}
              {draft && (
                <button
                  disabled={blocked}
                  onClick={() =>
                    void run(
                      'refresh',
                      {},
                      'Reset changed lines only? Previously saved counts on those lines will be cleared for recount.',
                    )
                  }
                >
                  Reset changed lines
                </button>
              )}
            </p>
          )}
          <div className="pc-tools">
            <div className="pc-flex">
              <input
                ref={searchInput}
                aria-label="Search"
                placeholder="Name, SKU or barcode"
                value={term}
                onChange={(e) => {
                  search(e.target.value);
                  reset();
                }}
              />
              <select
                aria-label="Filter"
                value={filter}
                onChange={(e) => {
                  select(e.target.value);
                  reset();
                }}
              >
                {[
                  'All',
                  ...(review ? [] : ['Blank', 'Saved', 'Unsaved']),
                  'Zero',
                  'Changed',
                  'Variance',
                  'Excluded',
                ].map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
              <select
                aria-label="First letter"
                value={letter}
                onChange={(e) => {
                  jump(e.target.value);
                  reset();
                }}
              >
                <option value="">A–Z</option>
                {Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ').map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </div>
          </div>
          {editable && term.trim().length >= 2 && (
            <button disabled={blocked} onClick={() => void run('find')}>
              Find additional stock in catalogue
            </button>
          )}
          {extras.map((r) => (
            <button
              key={r.pid}
              disabled={blocked}
              onClick={() =>
                void run('add', { pid: r.pid, sku: r.sku }, 'Add ' + r.name + ' to this count?')
              }
            >
              + {r.name} · {r.sku}
            </button>
          ))}
          {pages}
          <div className="pc-grid">
            {filtered.slice(index * 30, index * 30 + 30).map((r) => {
              const d = pending[r.id] || makeEdit(r);
              const field = (k: 'packs' | 'loose' | 'qty', title: string) => (
                <label>
                  {title}
                  <input
                    aria-label={r.sku + ' ' + title}
                    inputMode={weighted(r) ? 'decimal' : 'numeric'}
                    placeholder="—"
                    disabled={busy || r.stale}
                    value={d[k]}
                    onChange={(e) => change(r, k, e.target.value.replace(',', '.'))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const inputs = Array.from(
                          document.querySelectorAll<HTMLInputElement>(
                            '.pc-grid input[inputmode]:enabled',
                          ),
                        );
                        inputs[inputs.indexOf(e.currentTarget) + 1]?.focus();
                      }
                    }}
                  />
                </label>
              );
              return (
                <section key={r.id} className={r.stale ? 'changed' : ''}>
                  <small>
                    {r.sku} {r.alias && ' / ' + r.alias} · {r.unit} {r.barcode && ' · ' + r.barcode}
                  </small>
                  <h3>{r.name}</h3>
                  {r.batch !== 'OPENING-LEGACY' && (
                    <p>
                      {r.batch} {r.expiry}
                    </p>
                  )}
                  {excluded(r) && <strong className="warning">Excluded · batch discrepancy</strong>}
                  {editable ? (
                    <>
                      <div className="pc-fields">
                        {r.unit === 'units' ? (
                          <>
                            {field('packs', 'Packs × 25')}
                            {field('loose', 'Loose')}
                            <strong>= {d.qty || '—'}</strong>
                          </>
                        ) : (
                          field('qty', 'Physical count · ' + r.unit)
                        )}
                      </div>
                      <input
                        aria-label={'Notes ' + r.sku}
                        disabled={busy || r.stale}
                        value={d.notes}
                        maxLength={400}
                        placeholder="Notes"
                        onChange={(e) => change(r, 'notes', e.target.value)}
                      />
                    </>
                  ) : (
                    <p>
                      <strong>
                        Count {r.qty ?? '—'} {r.unit}
                      </strong>{' '}
                      {r.notes}
                    </p>
                  )}
                  <p>
                    System {r.system} · Difference {r.qty === null || pending[r.id] ? '—' : diff(r)}{' '}
                    {excluded(r)
                      ? ' · No adjustment'
                      : r.qty !== null && !pending[r.id]
                        ? ' · LKR ' + format(diff(r) * r.cost)
                        : ''}
                  </p>
                  <small>
                    {r.stale
                      ? 'Stock changed'
                      : pending[r.id]
                        ? 'Unsaved'
                        : r.qty === null
                          ? 'Blank'
                          : 'Saved · ' + r.by}
                  </small>
                </section>
              );
            })}
          </div>
          {pages}
          <details>
            <summary>Print, export & session options</summary>
            <div className="pc-flex">
              <button disabled={blocked} onClick={() => report(sheet, name, false)}>
                Print blank A4
              </button>
              <button disabled={blocked} onClick={() => report(sheet, name, true)}>
                Print review
              </button>
              <button disabled={blocked} onClick={() => report(sheet, name, true, true)}>
                Export CSV
              </button>
              {open && (
                <button
                  disabled={blocked}
                  onClick={() =>
                    void run('cancel', {}, 'Cancel this count without changing stock?')
                  }
                >
                  Cancel session
                </button>
              )}
            </div>
          </details>
        </>
      )}
      <div className="pc-actions">
        {error && <p role="alert">{error}</p>}
        <div className="pc-flex">
          <span aria-live="polite">{busy ? 'Checking…' : count ? count + ' unsaved' : notice}</span>
          <button
            disabled={busy}
            onClick={() =>
              void run('read', {}, count ? 'Discard unsaved edits and reload the saved draft?' : '')
            }
          >
            Reload
          </button>
          {editable && (
            <button
              className="primary"
              disabled={busy || !count}
              onClick={() => void run('save_draft')}
            >
              Save
            </button>
          )}
          {open && !review && (
            <button disabled={blocked || !saved} onClick={() => void run('review')}>
              Review changes
            </button>
          )}
          {review && (
            <>
              <button
                disabled={busy}
                onClick={() => {
                  clear();
                  showReview(false);
                }}
              >
                Back
              </button>
              <button
                className="primary"
                disabled={blocked || needsRecount || sheet?.openShift || !eligible.length}
                onClick={() =>
                  void run(
                    'finalize',
                    { confirm: sheet?.code },
                    'Update stock for ' +
                      name +
                      ' · ' +
                      sheet?.code +
                      '? ' +
                      changes.length +
                      ' changes. ' +
                      (rows.length - saved) +
                      ' blanks and ' +
                      skipped +
                      ' batch issues will be skipped. This closes the count and cannot be undone here.',
                  )
                }
              >
                Update stock
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
function report(sheet: Sheet, branch: string, review: boolean, csv = false) {
  const heads = [
    '#',
    'SKU',
    'Product',
    'Unit',
    'Batch / expiry',
    ...(review ? ['System', 'Count', 'Change', 'LKR', 'Counted by', 'Result'] : ['Count']),
    'Notes',
  ];
  const lines = sheet.rows.map((r, i) => [
    i + 1,
    r.sku,
    r.name,
    r.unit,
    [r.batch === 'OPENING-LEGACY' ? '' : r.batch, r.expiry].filter(Boolean).join(' '),
    ...(review
      ? [
          r.system,
          r.qty ?? '',
          r.qty === null ? '' : diff(r),
          r.qty === null ? '' : format(diff(r) * r.cost),
          r.by ?? '',
          sheet.excluded.includes(r.id) ||
          (['IN_PROGRESS', 'SUBMITTED'].includes(sheet.status) && mismatch(r))
            ? 'Excluded'
            : r.qty === null
              ? 'Blank'
              : 'Counted',
        ]
      : ['']),
    review ? r.notes || '' : '',
  ]);
  if (csv) {
    const content = [heads, ...lines]
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              (typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" : '') +
              String(v).replaceAll('"', '""') +
              '"',
          )
          .join(','),
      )
      .join('\r\n');
    const a = document.createElement('a');
    a.download = branch + '-' + sheet.code + '.csv';
    a.href = URL.createObjectURL(new Blob(['\ufeff', content], { type: 'text/csv' }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return;
  }
  const win = window.open('', '_blank');
  if (!win) {
    alert('Allow popups to print.');
    return;
  }
  const doc = win.document;
  doc.title = branch + ' · ' + sheet.code;
  const style = doc.createElement('style');
  style.textContent =
    '@page{size:A4 ' +
    (review ? 'landscape' : 'portrait') +
    ';margin:11mm;@bottom-right{content:counter(page)}}body{font:10pt Arial;color:#142338}table{border-collapse:collapse;width:100%;font-size:9pt}th,td{border:1px solid #789;padding:4px;text-align:left;overflow-wrap:anywhere;max-width:63mm}th{background:#eee}tr{break-inside:avoid;height:9mm}td:last-child{min-width:27mm}td:nth-child(6){min-width:18mm}';
  doc.head.append(style);
  const table = doc.createElement('table'),
    head = table.createTHead(),
    title = head.insertRow().insertCell();
  title.colSpan = heads.length;
  title.textContent =
    'Deegayu Weda Madura Pvt Ltd · ' +
    branch +
    ' · ' +
    (review ? 'Owner review' : 'Physical count') +
    ' · ' +
    sheet.code +
    ' · ' +
    new Date().toLocaleDateString('en-GB') +
    ' · Staff __________________';
  const header = head.insertRow();
  heads.forEach((h) => {
    const th = doc.createElement('th');
    th.textContent = h;
    header.append(th);
  });
  const body = table.createTBody();
  lines.forEach((row) => {
    const tr = body.insertRow();
    row.forEach((v) => (tr.insertCell().textContent = String(v)));
  });
  doc.body.append(
    table,
    doc.createElement('br'),
    'Counted by ______________________     Checked by ______________________',
  );
  win.focus();
  win.print();
}
