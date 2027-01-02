// Run with node --test scripts/test-modaka-close.cjs. No live Supabase client is loaded.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const web = createRequire(require.resolve('../apps/web/package.json'));
const ts = web('typescript');
const branch = '00f4cdcb-7d1c-4026-b57a-6e66c33b0c54';
const entry = { productId: 'red', openingQty: 100, inQty: 50, soldQty: 35, appliedRate: 250 };
const payload = {
  shiftId: 'shift', branchId: branch, openingFloat: 1000, declaredShiftSale: 5750,
  modakaEntries: [entry], reviewedBulkUnits: { red: 25 }, employeeName: 'Test',
  goodsPurchasedPaid: 300, otherExpenses: 200, countedDrawerCash: 8750, bankedAmount: 8000,
};
const sale = {
  id: 'bill', shift_id: 'shift', status: 'COMPLETED', total_amount: 5750,
  sale_payments: [{ payment_method: 'CASH', amount: 5750, status: 'SUCCESS' }],
  sale_items: [{ product_name: 'Red (25-Pack Bulk)', product_id: 'red', quantity: 1, subtotal: 6250 }],
};
function compile(file, imports) {
  const src = readFileSync(__dirname + '/../apps/web/src/lib/' + file + '.ts', 'utf8');
  const js = ts.transpile(src, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true });
  const out = {};
  new Function('exports', 'require', js)(out, name => {
    if (!(name in imports)) throw Error(name);
    return imports[name];
  });
  return out;
}
const tally = compile('shift-tally', {});
const writes = {};
let sales, failStock;
const db = {
  from(table) {
    const data = {
      cashier_shifts: { branch_id: branch, status: 'open', tenant_id: 'tenant' },
      warehouses: { id: 'warehouse' }, sales,
      shift_modaka_entries: [{ product_id: 'red', opening_qty: 100, in_qty: 50 }],
    };
    const q = new Proxy({}, { get(_, key) {
      if (key === 'then') return resolve => resolve({
        data: data[table], error: failStock && table === 'stock_levels' ? Error('stock failed') : null,
      });
      return value => {
        if (['upsert', 'update', 'delete'].includes(key)) writes[table] = value;
        return q;
      };
    }});
    return q;
  }
};
const { shiftsApi } = compile('api-client', {
  axios: web('axios'), './supabase': { supabase: db }, './shift-tally': tally, './sales-timeline': {},
});
async function close(overrides = {}, bills = [sale], fail = false) {
  for (const key of Object.keys(writes)) delete writes[key];
  sales = bills;
  failStock = fail;
  return shiftsApi.closeShiftHandover({ ...payload, ...overrides });
}
test('discounted pack plus ten retail units, stock-in, expenses and deposit', async () => {
  assert.equal((await close()).success, true);
  const row = writes.shift_modaka_entries[0];
  assert.equal(row.sold_qty, 35);
  assert.equal(row.total_amount, 2500);
  assert.equal(writes.stock_levels[0].quantity_on_hand, 115);
  assert.equal(writes.cashier_shifts.expected_cash_before_bank, 8750);
  assert.equal(writes.cashier_shifts.closing_float, 750);
  assert.equal(writes.cashier_shifts.cash_variance, 0);
});
test('card and split packs still consume physical stock', async () => {
  for (const cash of [0, 1500]) {
    const bill = { ...sale, sale_payments: [
      { payment_method: 'CARD', amount: 5750 - cash }, { payment_method: 'CASH', amount: cash },
    ] };
    assert.equal((await close({ declaredShiftSale: cash }, [bill])).success, true);
    assert.equal(writes.cashier_shifts.expected_cash_before_bank, 3000 + cash);
    assert.equal(writes.stock_levels[0].quantity_on_hand, 115);
  }
});
test('two packs with no retail cash and ignored voids, refunds and held bills', async () => {
  const ignored = ['VOIDED','REFUNDED','HELD'].map(status => ({ ...sale, status }));
  assert.equal((await close({ modakaEntries: [{ ...entry, soldQty: 50 }],
    declaredShiftSale: 11500, reviewedBulkUnits: { red: 50 } },
    [sale, { ...sale, id: 'second' }, ...ignored])).success, true);
  assert.equal(writes.cashier_shifts.modaka_total_amount, 0);
  assert.equal(writes.stock_levels[0].quantity_on_hand, 100);
});
test('invalid counts and stale preview block writes', async () => {
  for (const soldQty of [24, 151, 25.5]) {
    assert.equal((await close({ modakaEntries: [{ ...entry, soldQty }] })).success, false);
    assert.deepEqual(writes, {});
  }
  assert.equal((await close({ reviewedBulkUnits: {} })).success, false);
  assert.deepEqual(writes, {});
});
test('stock error prevents close and adjustment', async () => {
  assert.equal((await close({}, [sale], true)).success, false);
  assert.equal(writes.cashier_shifts, undefined);
  assert.equal(writes.shift_financial_adjustments, undefined);
});
test('ordinary counter sale and shortage', async () => {
  assert.equal((await close({ declaredShiftSale: 0, reviewedBulkUnits: {} }, [])).success, true);
  assert.equal(writes.cashier_shifts.modaka_total_amount, 8750);
  assert.equal(writes.shift_financial_adjustments.amount, 500);
  assert.equal(writes.shift_financial_adjustments.adjustment_type, 'salary_deduction');
});

test('receipt sends whole packs, branch and original count in one RPC', async () => {
  const calls = [];
  db.rpc = async (name, params) => {
    calls.push([name, params]);
    return { data: 1 };
  };
  const receive = inQty => shiftsApi.recordModakaStockIn('shift', [
    { productId: 'red', inQty, previousUnits: 75 },
  ], branch);
  assert.equal((await receive(26)).success, false);
  const [first, duplicate] = await Promise.all([receive(50), receive(50)]);
  assert.equal(first.success, true);
  assert.equal(duplicate.success, false);
  assert.deepEqual(calls, [['receive_special_packs', {
    p_shift_id: 'shift', p_branch_id: branch,
    p_items: [{ product_id: 'red', previous_units: 75, packs: 2 }],
  }]]);
  db.rpc = async () => ({ error: { message: 'Unavailable' } });
  assert.equal((await receive(50)).success, false);
});

test('interrupted auto-close never falls back to client-side writes', async () => {
  let queries = 0;
  const original = db.from;
  db.from = () => { queries++; throw Error('unexpected query'); };
  try {
    db.rpc = async () => ({ error: { message: 'Timeout' } });
    assert.equal((await shiftsApi.runAutoCloseOverdueShifts(true)).closedCount, 0);
    assert.equal(queries, 0);
    db.rpc = async name => {
      assert.equal(name, 'auto_close_overdue_shifts');
      return { data: { closed_count: 2 } };
    };
    assert.equal((await shiftsApi.runAutoCloseOverdueShifts(true)).closedCount, 2);
  } finally {
    db.from = original;
    delete db.rpc;
  }
});
