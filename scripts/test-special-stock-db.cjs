// Isolated PostgreSQL regression test. Requires @electric-sql/pglite via NODE_PATH.
const { PGlite } = require('@electric-sql/pglite');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const [tenant, branch, warehouse, shift, product, bill] = [1,2,3,4,5,6].map(n => "'" + id(n) + "'");
test('special receipts and 22:00 Colombo automatic close', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const one = async sql => (await db.query(sql)).rows[0];
  await db.exec(`
    create role anon; create role authenticated;
    create table cashier_shifts(id uuid, tenant_id uuid, branch_id uuid, status text, shift_date date,
      started_at timestamptz, ended_at timestamptz, opening_float numeric, other_expenses numeric,
      banked_amount numeric, pos_total_bills int,pos_voided_bills int,pos_gross_sales numeric,
      pos_cash_sales numeric,pos_card_sales numeric,pos_qr_sales numeric,pos_credit_sales numeric,
      declared_shift_sale numeric,modaka_total_sold_qty numeric,modaka_total_amount numeric,
      goods_purchased_paid numeric,total_cash_available numeric,expected_cash_before_bank numeric,
      expected_remaining_drawer_cash numeric,closing_float numeric,closing_drawer_float numeric,
      counted_drawer_cash numeric,counted_remaining_drawer_cash numeric,cash_variance numeric,tally_status text,
      salary_deduction_amount numeric,extra_income_amount numeric,handover_notes text,updated_at timestamptz);
    create table warehouses(id uuid, tenant_id uuid,branch_id uuid,is_active boolean);
    create table shift_modaka_entries(id uuid,tenant_id uuid,branch_id uuid,shift_id uuid,product_id uuid,
      opening_qty numeric,in_qty numeric,sold_qty numeric,applied_rate numeric,total_available_qty numeric,
      closing_qty numeric,total_amount numeric,updated_at timestamptz);
    create table stock_levels(tenant_id uuid,branch_id uuid,warehouse_id uuid,product_id uuid,
      quantity_on_hand numeric,updated_at timestamp,unique(warehouse_id,product_id));
    create table stock_movements(tenant_id uuid,warehouse_id uuid,product_id uuid,movement_type text,
      quantity numeric,balance_before numeric,balance_after numeric,reference_id varchar(128),notes text);
    create table sales(id uuid,shift_id uuid,tenant_id uuid,branch_id uuid,status text,total_amount numeric,
      invoice_number text,legacy_sale_id text,deleted_at timestamp);
    create table sale_items(sale_id uuid,product_id uuid,quantity numeric,product_name text);
    create table sale_payments(sale_id uuid,payment_method text,amount numeric,status text);
    create table goods_received_notes(shift_id uuid,branch_id uuid,tenant_id uuid,total_cost numeric,
      return_credit_applied numeric,payment_method text,deleted_at timestamp);
    create table branch_access_requests(shift_id uuid,status text);
    insert into cashier_shifts values(${shift},${tenant},${branch},'open','2026-10-01','2026-10-01 08:00+05:30',null,1000,200,800);
    insert into warehouses values(${warehouse},${tenant},${branch},true);
    insert into shift_modaka_entries values(gen_random_uuid(),${tenant},${branch},${shift},${product},100,0,0,250);
    insert into stock_levels values(${tenant},${branch},${warehouse},${product},100);
    insert into branch_access_requests values(${shift},'APPROVED');
  `);
  const migration = readFileSync(__dirname + '/../supabase/migrations/20261229_special_stock_and_auto_close.sql','utf8');
  await db.exec(migration);
  await db.exec(migration);
  const receive = items => db.query(`select receive_special_packs(${shift},${branch},$1::jsonb)`, [JSON.stringify(items)]);
  const line = { product_id:id(5), packs:2, previous_units:0 };
  await assert.rejects(receive([line,{...line,product_id:id(9)}]));
  assert.equal((await one('select count(*) n from stock_movements')).n,0);
  await receive([line]);
  await assert.rejects(receive([line]));
  assert.equal(Number((await one('select quantity_on_hand q from stock_levels')).q),150);
  const movement = await one('select * from stock_movements');
  assert.deepEqual([+movement.balance_before,+movement.quantity,+movement.balance_after],[100,50,150]);
  await db.exec(`
    insert into sales values(${bill},${shift},${tenant},${branch},'COMPLETED',5750,'INV-TEST'),
      (gen_random_uuid(),${shift},${tenant},${branch},'VOIDED',999,'VOID'),
      (gen_random_uuid(),${shift},${tenant},${branch},'REFUNDED',500,'REFUND');
    insert into sale_payments values(${bill},'CASH',2000,'SUCCESS'),(${bill},'CARD',3750,'SUCCESS'),
      (${bill},'CASH',999,'FAILED');
    insert into sale_items values(${bill},${product},1,'Red (25-Pack Bulk)');
    insert into goods_received_notes values(${shift},${branch},${tenant},500,100,'CASH'),
      (${shift},${branch},${tenant},700,0,'CHEQUE');
    update shift_modaka_entries set sold_qty=35;
  `);
  const close = async () => (await one('select auto_close_overdue_shifts() result')).result;
  const result = await close();
  assert.equal(result.closed_count,1,JSON.stringify(result));
  const s = await one('select * from cashier_shifts');
  assert.deepEqual([+s.pos_cash_sales,+s.pos_card_sales,+s.pos_voided_bills,+s.modaka_total_amount,
    +s.goods_purchased_paid,+s.expected_cash_before_bank,+s.closing_float],[2000,3750,1,2500,400,4900,4100]);
  assert.equal(s.tally_status,'unverified');
  assert.equal(s.counted_drawer_cash,null);
  assert.equal(s.cash_variance,null);
  assert.equal(s.ended_at.toISOString(),'2026-10-01T16:30:00.000Z');
  assert.equal((await one('select status from branch_access_requests')).status,'EXPIRED');
  assert.equal(Number((await one('select quantity_on_hand q from stock_levels')).q),115);
  assert.equal((await close()).closed_count,0);
  await assert.rejects(receive([{...line,previous_units:50}]));
  await db.exec("update cashier_shifts set status='open'; update shift_modaka_entries set sold_qty=151");
  assert.deepEqual((await close()).review_shift_ids,[id(4)]);
  await db.exec('update shift_modaka_entries set sold_qty=0');
  assert.equal((await close()).closed_count,1);
  const m = await one('select * from shift_modaka_entries');
  assert.deepEqual([+m.sold_qty,+m.closing_qty,+m.total_amount],[25,125,0]);
});
