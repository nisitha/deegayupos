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
    ? 'Approved'
    : s === 'SUBMITTED'
      ? 'Awaiting approval'
      : s === 'IN_PROGRESS'
        ? 'Counting'
        : 'Cancelled';
const makeEdit = (r: Item): Edit => ({
  qty: String(r.qty ?? ''),
  packs: String(r.packs ?? ''),
  loose: String(r.loose ?? ''),
  revision: r.revision,
  notes: r.notes || '',
});
const mismatch = (r: Item) => r.batchQty != null && r.batchQty !== r.system;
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
        {...{ actor, branch, owner, session }}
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
          Count shelf and counter stock once. Pause sales and stock movements, then close the shift
          before final counts. Only Owner approval changes inventory.
        </p>
        <div className="pc-flex">
          {!active && (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                confirm('Start a full count for ' + current.name + '?') && void load(true)
              }
            >
              Start branch count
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
                    ? 'Continue counting'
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
  owner,
  exit,
}: {
  actor: string;
  branch: string;
  session: string;
  name: string;
  owner: boolean;
  exit: () => void;
}) {
  const key = ['physical-v1', actor, branch, session].join(':');
  const [sheet, set] = useState<Sheet>(),
    [busy, lock] = useState(false),
    [saving, spin] = useState(false),
    [error, fail] = useState(''),
    [pending, show] = useState<Queue>({});
  const [term, search] = useState(''),
    [filter, select] = useState('All'),
    [letter, jump] = useState(''),
    [page, go] = useState(0),
    [extras, found] = useState<Item[]>([]);
  const queue = useRef<Queue>({}),
    running = useRef(false),
    version = useRef(''),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const call = <T,>(op: string, args: object = {}) =>
    rpc<T>(actor, op, { branch, session, ...args });
  const editable = sheet?.status === 'IN_PROGRESS',
    review = owner && sheet?.status === 'SUBMITTED';
  function persist(q: Queue) {
    queue.current = q;
    show(q);
    try {
      if (Object.keys(q).length) localStorage.setItem(key, JSON.stringify(q));
      else localStorage.removeItem(key);
    } catch {
      fail('Device storage unavailable. Stay here until all changes sync.');
    }
  }
  async function refresh() {
    const s = await call<Sheet>('read');
    version.current = s.version;
    set(s);
    found([]);
  }
  useEffect(() => {
    lock(true);
    void refresh()
      .then(() => {
        const saved = JSON.parse(localStorage.getItem(key) || '{}') as Queue;
        if (Object.keys(saved).length) {
          persist(saved);
          fail('Unsynced edits recovered. Check them and retry saving.');
        }
      })
      .catch((e) => fail(message(e)))
      .finally(() => lock(false));
    const warn = (e: BeforeUnloadEvent) => {
      if (Object.keys(queue.current).length) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    const online = () => {
      if (Object.keys(queue.current).length) void flush();
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('online', online);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('online', online);
    };
  }, [key]);
  async function flush() {
    if (running.current) return;
    running.current = true;
    spin(true);
    fail('');
    try {
      while (true) {
        const id = Object.keys(queue.current)[0];
        if (!id) break;
        const d = queue.current[id]!;
        if (d.qty !== '' && Number(d.qty) > 9999999)
          throw Error('Count exceeds 9,999,999 units. Check the Unsynced filter.');
        if (!navigator.onLine) throw Error('Offline · changes on this device only');
        const qty = d.qty === '' ? null : Number(d.qty);
        const result = await call<{ revision: number; version: string }>('save', {
          id,
          revision: d.revision,
          qty,
          notes: d.notes,
          packs: qty == null || d.packs + d.loose === '' ? null : Number(d.packs),
          loose: qty == null || d.packs + d.loose === '' ? null : Number(d.loose),
        });
        const next = { ...queue.current };
        if (next[id] === d) delete next[id];
        else if (next[id]) next[id] = { ...next[id]!, revision: result.revision };
        persist(next);
        if (!Object.keys(next).length) version.current = result.version;
        set(
          (old) =>
            old && {
              ...old,
              rows: old.rows.map((r) =>
                r.id !== id
                  ? r
                  : {
                      ...r,
                      qty,
                      notes: d.notes,
                      packs: d.packs === '' ? null : +d.packs,
                      loose: d.loose === '' ? null : +d.loose,
                      revision: result.revision,
                      by: 'You',
                    },
              ),
            },
        );
      }
    } catch (e) {
      fail(message(e));
    } finally {
      running.current = false;
      spin(false);
    }
  }
  function change(r: Item, k: keyof Omit<Edit, 'revision'>, value: string) {
    if (k !== 'notes' && !(weighted(r) ? /^(?:\d{1,7}(?:\.\d{0,3})?)?$/ : /^\d{0,7}$/).test(value))
      return;
    const d = { ...(queue.current[r.id] || makeEdit(r)), [k]: value };
    if (r.unit === 'units')
      d.qty = d.packs === '' && d.loose === '' ? '' : String(+d.packs * 25 + +d.loose);
    persist({ ...queue.current, [r.id]: d });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 650);
  }
  const count = Object.keys(pending).length;
  async function action(op: string, question = '', args: object = {}) {
    if (busy || saving || running.current) return;
    if (question && !confirm(question)) return;
    lock(true);
    fail('');
    try {
      if (op === 'exit') {
        exit();
        return;
      }
      if (op === 'find') {
        found(await call<Item[]>('find', { term }));
        return;
      }
      if (op === 'submit' && (await call<Sheet>('read')).version !== version.current)
        throw Error('Counts changed on another device. Refresh and review.');
      if (op !== 'read')
        await call(op, { version: version.current, submission: sheet?.submission, ...args });
      await refresh();
      if (op !== 'read') {
        search('');
        select('All');
        jump('');
        go(0);
      }
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  const rows = sheet?.rows || [];
  const filtered = useMemo(
    () =>
      rows.filter(
        (r) =>
          (!letter || r.name.trim().toUpperCase().startsWith(letter)) &&
          [r.name, r.sku, r.barcode, r.alias, r.batch]
            .join(' ')
            .toLowerCase()
            .includes(term.trim().toLowerCase()) &&
          (filter === 'All' ||
            (filter === 'Pending' && r.qty == null) ||
            (filter === 'Counted' && r.qty != null) ||
            (filter === 'Zero' && r.qty === 0) ||
            (filter === 'Changed' && r.stale) ||
            (filter === 'Flagged' && r.notes) ||
            (filter === 'Unsynced' && pending[r.id]) ||
            (filter === 'Variance' && (diff(r) || mismatch(r)))),
      ),
    [rows, letter, term, filter, pending],
  );
  const done = rows.filter((r) => r.qty != null).length,
    stale = rows.filter((r) => r.stale).length;
  const last = Math.max(0, Math.ceil(filtered.length / 30) - 1),
    index = Math.min(page, last);
  const blocked = busy || saving || count > 0;
  const summary = rows.filter((r) => r.qty != null);
  const gap = rows.filter(mismatch).length;
  function reset() {
    go(0);
    found([]);
  }
  function move(n: number) {
    go(n);
    document.querySelector('.pc-tools')?.scrollIntoView();
  }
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
          <h1>{name} · Stock Count</h1>
        </div>
        <button disabled={blocked} onClick={() => void action('exit')}>
          Sessions
        </button>
      </div>
      {sheet && (
        <>
          <p>
            {new Date(sheet.started).toLocaleDateString('en-GB')}{' '}
            {sheet.submittedBy && ' · Submitted by ' + sheet.submittedBy}{' '}
            {sheet.approvedBy && ' · Approved by ' + sheet.approvedBy}
          </p>
          <div className="pc-flex">
            <button disabled={blocked} onClick={() => report(sheet, name, false)}>
              Print blank A4
            </button>
            {owner && (
              <>
                <button disabled={blocked} onClick={() => report(sheet, name, true)}>
                  Print review
                </button>
                <button disabled={blocked} onClick={() => report(sheet, name, true, true)}>
                  Export CSV
                </button>
              </>
            )}
          </div>
          <progress max={rows.length} value={done} />
          <strong>
            {done} / {rows.length} counted · {rows.length - done} pending
          </strong>
          {sheet.openShift && (editable || review) && (
            <p className="warning">
              Shift open. Close it before approval. Recheck changed items after closing.
            </p>
          )}
          {owner && (
            <section>
              <strong>
                Variance at cost · LKR {format(summary.reduce((a, r) => a + diff(r) * r.cost, 0))}
              </strong>
              <p>
                {summary.filter((r) => diff(r) < 0).length} shortages ·{' '}
                {summary.filter((r) => diff(r) > 0).length} excesses
              </p>
              {!!gap && (
                <p className="warning">
                  {gap} batch balances differ from inventory. Check Variance before approval.
                  Approval aligns single active batches to physical counts.
                </p>
              )}
            </section>
          )}
          {!!stale && (
            <p className="warning">
              {stale} items changed.{' '}
              {editable ? (
                <button
                  disabled={blocked}
                  onClick={() => void action('refresh', 'Clear only changed counts for recount?')}
                >
                  Reset changed items
                </button>
              ) : (
                'Owner recount required.'
              )}
            </p>
          )}
          <div className="pc-tools">
            <div className="pc-flex">
              <input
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
                  'Pending',
                  'Counted',
                  'Zero',
                  'Flagged',
                  'Changed',
                  'Unsynced',
                  ...(owner ? ['Variance'] : []),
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
            <button disabled={blocked} onClick={() => void action('find')}>
              Find additional stock in catalogue
            </button>
          )}
          {extras.map((r) => (
            <button
              key={r.pid}
              disabled={blocked}
              onClick={() =>
                void action('add', 'Add ' + r.name + ' to this count?', { pid: r.pid })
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
                  {owner && (
                    <p>
                      System {r.system} · Δ {r.qty == null ? '—' : diff(r)} · LKR{' '}
                      {format(diff(r) * r.cost)}{' '}
                      {mismatch(r) && <strong> · Batch {r.batchQty}</strong>}
                    </p>
                  )}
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
                        disabled={busy}
                        value={d.notes}
                        maxLength={400}
                        placeholder="Notes · damage, expiry, batch…"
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
                  <small>
                    {r.stale
                      ? 'Stock changed'
                      : pending[r.id]
                        ? 'Unsynced'
                        : r.qty == null
                          ? 'Pending'
                          : 'Saved · ' + r.by}
                  </small>
                  {review && (
                    <button
                      disabled={blocked}
                      onClick={() =>
                        void action(
                          'recount',
                          'Reopen for recount of ' + r.name + ' and all changed items?',
                          { id: r.id },
                        )
                      }
                    >
                      Recount
                    </button>
                  )}
                </section>
              );
            })}
          </div>
          {pages}
          {owner && (review || editable) && (
            <button
              disabled={blocked}
              onClick={() =>
                void action('cancel', 'Cancel this count permanently without changing stock?')
              }
            >
              Cancel session
            </button>
          )}
        </>
      )}
      <div className="pc-actions">
        {error && <p role="alert">{error}</p>}
        <div className="pc-flex">
          <span aria-live="polite">
            {busy
              ? 'Loading…'
              : saving
                ? 'Saving…'
                : count
                  ? count + ' unsynced'
                  : sheet
                    ? 'Synced'
                    : ''}
          </span>
          {count > 0 ? (
            <>
              <button disabled={saving || busy} onClick={() => void flush()}>
                Save now
              </button>
              <button
                disabled={saving || busy}
                onClick={() => {
                  if (
                    confirm('Discard all unsynced edits on this device and reload saved counts?')
                  ) {
                    persist({});
                    void action('read');
                  }
                }}
              >
                Discard local edits
              </button>
            </>
          ) : (
            <>
              <button disabled={blocked} onClick={() => void action('read')}>
                Refresh
              </button>
              {editable && (
                <>
                  <button disabled={blocked} onClick={() => void action('exit')}>
                    Save & exit
                  </button>
                  <button
                    className="primary"
                    disabled={blocked || done !== rows.length || !!stale}
                    onClick={() =>
                      void action('submit', 'Submit ' + name + ' to Owner and lock editing?')
                    }
                  >
                    Submit
                  </button>
                </>
              )}
              {review &&
                (stale ? (
                  <button
                    disabled={blocked}
                    onClick={() => void action('recount', 'Return changed items for recount?')}
                  >
                    Return for recount
                  </button>
                ) : (
                  <button
                    className="primary"
                    disabled={blocked || sheet.openShift}
                    onClick={() =>
                      void action(
                        'approve',
                        'Approve ' +
                          name +
                          '? This updates live inventory and single active batches for the entire session. ' +
                          gap +
                          ' batch mismatches.',
                      )
                    }
                  >
                    Approve & update stock
                  </button>
                ))}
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
    ...(review ? ['System', 'Count', 'Change', 'LKR', 'Staff'] : ['Count']),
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
