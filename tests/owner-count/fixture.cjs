const { PGlite } = require('@electric-sql/pglite'),
  fs = require('fs'),
  assert = require('node:assert/strict');
const db = new PGlite(),
  id = (n) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0'),
  t = '0fef1423-5d89-4147-8af8-17c7e641c88a',
  b = id(2),
  w = id(3),
  a = id(4),
  o = id(5),
  p = id(6),
  q = id(7);
async function setup() {
  await db.exec(
    "create role authenticated;create role anon; create schema auth; create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;" +
      fs.readFileSync(__dirname + '/schema.sql', 'utf8'),
  );
  await db.exec(`insert into users(id,email,password_hash,full_name,role,assigned_branches) values ('${a}','a','-','staff','STAFF','["${b}"]'),('${o}','o','-','boss','OWNER','[]');
insert into branches(id,tenant_id,code,name) values ('${b}','${t}','BR-ALW','Alawwa');
insert into warehouses(id,tenant_id,branch_id,name) values ('${w}','${t}','${b}','Main');
insert into products(id,tenant_id,name,sku,slug,retail_price) values ('${p}','${t}','Modaka','108','h',20),('${q}','${t}','Apple 1g','2','q',1);
insert into stock_levels(tenant_id,warehouse_id,product_id,quantity_on_hand) values ('${t}','${w}','${p}',20),('${t}','${w}','${q}',-1);
insert into product_batches(tenant_id,branch_id,warehouse_id,product_id,quantity_on_hand) values ('${t}','${b}','${w}','${p}',20);
insert into modaka_item_configs(tenant_id,product_id) values ('${t}','${p}');`);
  await db.exec(fs.readFileSync('supabase/migrations/20261229194000_physical_count.sql', 'utf8'));
  let actor = a,
    session;
  async function rpc(op, args = {}) {
    await db.exec("set test.uid='" + actor + "'");
    return (
      await db.query('select public.branch_count($1,$2) j', [
        op,
        JSON.stringify({ actor, branch: b, session, ...args }),
      ])
    ).rows[0].j;
  }
  const read = () => rpc('read'),
    rejected = (op, args, re) => assert.rejects(rpc(op, args), re);
  await db.exec('set role authenticated');
  session = await rpc('start');
  const original = session;
  let s = await read();
  for (const row of s.rows)
    await rpc('save', {
      id: row.id,
      revision: 0,
      qty: row.pid === p ? 27 : 0,
      ...(row.pid === p ? { packs: 1, loose: 2 } : {}),
    });
  await rpc('submit', { version: (await read()).version });
  await db.exec(`reset role;
insert into branches(id,tenant_id,code,name) values ('${id(20)}','${t}','BR-GIR','Giriulla'),('${id(30)}','${t}','BR-DAB','Dambadeniya');
insert into warehouses(id,tenant_id,branch_id,name) values ('${id(21)}','${t}','${id(20)}','Giri'),('${id(31)}','${t}','${id(30)}','Damba');
insert into products(id,tenant_id,name,sku,slug,retail_price) values ('${id(9)}','${t}','Conflicting batch','9','c',3),('${id(10)}','${t}','Blank item','10','d',5);
insert into stock_levels(tenant_id,warehouse_id,product_id,quantity_on_hand) values ('${t}','${id(21)}','${p}',10),('${t}','${id(21)}','${q}',12),('${t}','${id(21)}','${id(9)}',11),('${t}','${id(21)}','${id(10)}',42);
insert into product_batches(tenant_id,branch_id,warehouse_id,product_id,quantity_on_hand) values ('${t}','${id(20)}','${id(21)}','${id(9)}',13);
set role authenticated;`);
  actor = o;
  session = await rpc('start', { branch: id(30) });
  const draft = session;
  await rpc('save', {
    branch: id(30),
    id: (await rpc('read', { branch: id(30) })).rows[0].id,
    revision: 0,
    qty: 3,
    packs: 0,
    loose: 3,
  });
  await db.exec('reset role');
  await db.exec(
    fs.readFileSync('supabase/migrations/20261230100000_owner_physical_count.sql', 'utf8'),
  );
  await db.exec('set role authenticated');
  actor = a;
  return {
    db,
    original,
    draft,
    rpc,
    read,
    rejected,
    setActor: (v) => (actor = v),
    setSession: (v) => (session = v),
  };
}
module.exports = { setup, id, o, a, p, q, b, w, t };
