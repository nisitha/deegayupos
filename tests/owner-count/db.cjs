const { setup, id, o, a, p, q, b, w, t } = require('./fixture.cjs'),
  assert = require('node:assert/strict');
(async () => {
  const { db, original, draft, rpc, read, rejected, setActor, setSession } = await setup();
  const sql = async (query) => {
    await db.exec('reset role');
    try {
      return (await db.query(query)).rows;
    } finally {
      await db.exec('set role authenticated');
    }
  };
  for (const op of [
    'branches',
    'list',
    'read',
    'start',
    'add',
    'find',
    'refresh',
    'save',
    'save_draft',
    'cancel',
    'resume',
    'submit',
    'approve',
    'finalize',
  ]) {
    await rejected(op, { session: original }, /Owner only/);
  }
  await rejected('branches', { actor: o }, /Owner only/);
  await assert.rejects(
    db.query("select count_ops.branch_count('branches','{}')"),
    /permission denied/,
  );
  await assert.rejects(db.query('select * from stocktake_items'), /permission denied/);
  setActor(o);
  assert.equal((await rpc('branches')).branches.length, 3);
  setSession(draft);
  assert.equal((await rpc('read', { branch: id(30) })).rows[0].qty, 3);
  await rejected('read', {}, /no rows/);
  setSession(original);
  let s = await read();
  assert.equal(s.status, 'SUBMITTED');
  await rpc('resume', { version: s.version });
  s = await read();
  assert.equal(s.rows[1].qty, 27);
  assert.equal(s.rows[0].qty, 0);
  const finalize = (s) => rpc('finalize', { version: s.version, confirm: s.code });
  await rejected('approve', {}, /Unsupported/);
  await rejected('finalize', { version: s.version }, /Confirm/);
  await sql(
    `insert into cashier_shifts(id,branch_id,cashier_id) values ('${id(99)}','${b}','${a}')`,
  );
  await assert.rejects(finalize(s), /Close/);
  await sql(`delete from cashier_shifts where id='${id(99)}'`);
  await sql(
    `update stock_levels set quantity_on_hand=17 where product_id='${p}' and warehouse_id='${w}'`,
  );
  await assert.rejects(finalize(s), /Stock changed/);
  assert.equal((await sql('select * from stock_movements')).length, 0);
  await sql(`update product_batches set quantity_on_hand=17 where product_id='${p}'`);
  await rpc('refresh', { version: s.version });
  s = await read();
  assert.equal(s.rows[1].qty, null);
  assert.equal(s.rows[0].qty, 0);
  const save = {
    version: s.version,
    changes: [{ id: s.rows[1].id, revision: s.rows[1].revision, qty: 28, packs: 1, loose: 3 }],
  };
  await rpc('save_draft', save);
  await rejected('save_draft', save, /changed/);
  await assert.rejects(finalize(s), /changed/);
  s = await read();
  assert.equal(s.rows[1].qty, 28);
  assert.equal((await sql('select * from stock_movements')).length, 0);
  await finalize(s);
  await finalize(s);
  assert.equal((await sql('select * from stock_movements')).length, 2);
  assert.equal((await sql("select * from count_ops.events where kind='finalize'")).length, 1);
  assert.equal(
    Number(
      (await sql(`select quantity_on_hand from product_batches where product_id='${p}'`))[0]
        .quantity_on_hand,
    ),
    28,
  );
  await sql(
    `insert into cashier_shifts(id,branch_id,cashier_id) values ('${id(8)}','${b}','${a}')`,
  );
  await sql(
    `insert into shift_modaka_entries(tenant_id,shift_id,branch_id,product_id) values ('${t}','${id(8)}','${b}','${p}')`,
  );
  assert.equal(
    Number((await sql('select opening_qty from shift_modaka_entries'))[0].opening_qty),
    28,
  );
  const branch = id(20);
  setSession(await rpc('start', { branch }));
  s = await rpc('read', { branch });
  const changes = s.rows
    .filter((r) => ['9', '2'].includes(r.sku))
    .map((r) => ({ id: r.id, revision: 0, qty: r.sku === '9' ? 15 : 1.25 }));
  await rpc('save_draft', { branch, version: s.version, changes });
  s = await rpc('read', { branch });
  await rpc('finalize', { branch, version: s.version, confirm: s.code });
  assert.equal((await rpc('read', { branch })).excluded.length, 1);
  const levels = await sql(
    `select product_id,quantity_on_hand from stock_levels where warehouse_id='${id(21)}'`,
  );
  for (const [pid, qty] of [
    [p, 10],
    [q, 1.25],
    [id(9), 11],
    [id(10), 42],
  ])
    assert.equal(Number(levels.find((x) => x.product_id === pid).quantity_on_hand), qty);
  assert.equal(
    Number(
      (await sql(`select quantity_on_hand from product_batches where product_id='${id(9)}'`))[0]
        .quantity_on_hand,
    ),
    13,
  );
  console.log(
    'PASS permissions, branches, draft + submission upgrade, zero, stale sale rollback, stale version, open shift, duplicate finalization, batches, Modaka shift, decimals, exclusions and blanks',
  );
  await db.exec('reset role');
  await db.exec(require('fs').readFileSync('supabase/rollback/owner_count_readonly.sql', 'utf8'));
  await db.exec('set role authenticated');
  assert.equal((await rpc('read', { branch })).status, 'COMMITTED');
  await rejected('finalize', { branch }, /paused/);
  await rejected('save_draft', { branch }, /paused/);
  setActor(a);
  await rejected('read', { branch }, /Owner only/);
  console.log('PASS read-only fallback, history retained and staff still blocked');
  await db.close();
})().catch((e) => {
  console.error(e.message, e.where, e.stack.slice(0, 300));
  process.exitCode = 1;
});
