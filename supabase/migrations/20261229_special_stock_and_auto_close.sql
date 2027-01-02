-- Apply before deploying the matching web client. Existing 16:30 UTC cron calls
-- auto_close_overdue_shifts(). This migration does not run it or backfill data.
begin;

-- Compare the original received count under the shift lock. Repeating a request
-- after a lost response cannot increment stock twice.
create or replace function public.receive_special_packs(
  p_shift_id uuid, p_branch_id uuid, p_items jsonb
) returns integer language plpgsql security invoker set search_path = '' as $body$
declare
  sh public.cashier_shifts%rowtype;
  wh uuid;
  line record;
  units numeric;
  balance numeric;
  received integer := 0;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Select at least one product';
  end if;
  select * into strict sh from public.cashier_shifts
    where id=p_shift_id and branch_id=p_branch_id and status='open' for update;
  select id into strict wh from public.warehouses
    where tenant_id=sh.tenant_id and branch_id=sh.branch_id and is_active;
  for line in
    select * from jsonb_to_recordset(p_items) as x(product_id uuid, packs integer, previous_units numeric)
    order by product_id
  loop
    if line.packs is null or line.packs <= 0 or line.previous_units is null then
      raise exception 'Invalid pack count';
    end if;
    units := line.packs::numeric * 25;
    update public.shift_modaka_entries
      set in_qty=in_qty+units, total_available_qty=opening_qty+in_qty+units,
          closing_qty=opening_qty+in_qty+units-sold_qty, updated_at=now()
      where shift_id=sh.id and branch_id=sh.branch_id and tenant_id=sh.tenant_id
        and product_id=line.product_id and in_qty=line.previous_units;
    if not found then
      raise exception 'Stock changed or product unavailable. Reload and check received packs before retrying.';
    end if;

    insert into public.stock_levels as sl
      (tenant_id,branch_id,warehouse_id,product_id,quantity_on_hand,updated_at)
      values (sh.tenant_id,sh.branch_id,wh,line.product_id,units,now())
      on conflict (warehouse_id,product_id) do update
        set quantity_on_hand=sl.quantity_on_hand+excluded.quantity_on_hand,
            branch_id=excluded.branch_id, updated_at=now()
        where sl.tenant_id=excluded.tenant_id
      returning quantity_on_hand into strict balance;

    insert into public.stock_movements
      (tenant_id,warehouse_id,product_id,movement_type,quantity,balance_before,balance_after,reference_id,notes)
      values (sh.tenant_id,wh,line.product_id,'PURCHASE_RECEIPT',units,balance-units,balance,
              sh.id::text,format('Special Stock In: %s packs of 25', line.packs));
    received := received+1;
  end loop;
  return received;
end;
$body$;
revoke all on function public.receive_special_packs(uuid,uuid,jsonb) from public;
grant execute on function public.receive_special_packs(uuid,uuid,jsonb) to anon, authenticated;

create or replace function public.auto_close_overdue_shifts()
returns jsonb language plpgsql security definer set search_path = '' as $body$
declare
  sh record;
  item record;
  wh uuid;
  totals record;
  units numeric;
  available numeric;
  retail numeric;
  counter_cash numeric;
  counter_units numeric;
  goods numeric;
  inflow numeric;
  expected numeric;
  remaining numeric;
  local_now timestamp := now() at time zone 'Asia/Colombo';
  closed_ids uuid[] := '{}';
  review_ids uuid[] := '{}';
begin
  for sh in
    select s.*, (s.shift_date + time '22:00') at time zone 'Asia/Colombo' as cutoff
    from public.cashier_shifts s
    where s.status='open' and (s.shift_date < local_now::date or
      (s.shift_date=local_now::date and local_now::time >= time '22:00'
       and s.started_at < (s.shift_date + time '22:00') at time zone 'Asia/Colombo'))
    order by s.started_at for update skip locked
  loop
    -- Each shift has its own subtransaction. Bad counts must not close other
    -- branches incorrectly or leave half-written counter snapshots.
    begin
      select id into strict wh from public.warehouses
        where tenant_id=sh.tenant_id and branch_id=sh.branch_id and is_active;

      with bills as (
        select s.id,s.status,s.total_amount,
          case when p.n=0 then s.total_amount
            else greatest(0,least(s.total_amount,coalesce(p.cash,0))) end cash,
          p.card,p.qr,p.credit
        from public.sales s
        cross join lateral (
          select count(*) n, sum(amount) filter(where status='SUCCESS' and payment_method='CASH') cash,
            sum(amount) filter(where status='SUCCESS' and payment_method='CARD') card,
            sum(amount) filter(where status='SUCCESS' and payment_method='QR_PAYMENT') qr,
            sum(amount) filter(where status='SUCCESS' and payment_method in ('STORE_CREDIT','CUSTOMER_CREDIT')) credit
          from public.sale_payments where sale_id=s.id
        ) p
        where s.shift_id=sh.id and s.tenant_id=sh.tenant_id and s.branch_id=sh.branch_id
          and s.deleted_at is null and s.legacy_sale_id is null and s.invoice_number not ilike 'LEG-SALE-%'
          and s.status in ('COMPLETED','VOIDED')
      )
      select count(*) filter(where status='VOIDED') voided,
        count(*) filter(where status='COMPLETED' and cash>0) bills,
        coalesce(sum(total_amount) filter(where status='COMPLETED'),0) gross,
        coalesce(sum(cash) filter(where status='COMPLETED'),0) cash,
        coalesce(sum(card) filter(where status='COMPLETED'),0) card,
        coalesce(sum(qr) filter(where status='COMPLETED'),0) qr,
        coalesce(sum(credit) filter(where status='COMPLETED'),0) credit
        into totals from bills;

      counter_cash := 0;
      counter_units := 0;
      for item in
        with packs as (
          select i.product_id,sum(i.quantity)*25 bulk
          from public.sale_items i join public.sales s on s.id=i.sale_id
          where s.shift_id=sh.id and s.tenant_id=sh.tenant_id and s.branch_id=sh.branch_id
            and s.deleted_at is null and s.legacy_sale_id is null and s.invoice_number not ilike 'LEG-SALE-%'
            and s.status='COMPLETED' and i.product_name like '%25-Pack%'
          group by i.product_id
        )
        select e.*,coalesce(p.bulk,0) bulk from
          (select * from public.shift_modaka_entries where shift_id=sh.id
           and tenant_id=sh.tenant_id and branch_id=sh.branch_id) e
          full join packs p using(product_id)
        order by e.product_id
      loop
        available := item.opening_qty+item.in_qty;
        -- A missed manual count can prove only POS units. Never add the same
        -- packs to an existing inclusive declaration.
        units := greatest(item.sold_qty,item.bulk);
        if item.id is null or units>available or units<0 or item.bulk<>trunc(item.bulk) then
          raise exception 'Check special stock count';
        end if;
        retail := round((units-item.bulk)*item.applied_rate,2);
        update public.shift_modaka_entries set total_available_qty=available,
          sold_qty=units, closing_qty=available-units, total_amount=retail, updated_at=now()
          where id=item.id;
        counter_cash := counter_cash+retail;
        counter_units := counter_units+units;

        -- Never overwrite a later shift's inventory when catching up old shifts.
        if not exists(select 1 from public.cashier_shifts newer
          where newer.branch_id=sh.branch_id and newer.started_at>sh.started_at) then
          insert into public.stock_levels(tenant_id,branch_id,warehouse_id,product_id,quantity_on_hand,updated_at)
            values(sh.tenant_id,sh.branch_id,wh,item.product_id,available-units,now())
            on conflict(warehouse_id,product_id) do update set
              quantity_on_hand=excluded.quantity_on_hand,branch_id=excluded.branch_id,updated_at=now();
        end if;
      end loop;

      select coalesce(sum(greatest(0,g.total_cost-coalesce(g.return_credit_applied,0))),0)
        into goods from public.goods_received_notes g where g.shift_id=sh.id
          and g.branch_id=sh.branch_id and g.tenant_id=sh.tenant_id
          and g.deleted_at is null and g.payment_method='CASH';
      inflow := round(coalesce(sh.opening_float,0)+totals.cash+counter_cash,2);
      expected := round(inflow-goods-coalesce(sh.other_expenses,0),2);
      remaining := expected-coalesce(sh.banked_amount,0);

      update public.cashier_shifts set status='closed',
        ended_at=case when started_at>=sh.cutoff then now() else sh.cutoff end,
        pos_total_bills=totals.bills,pos_voided_bills=totals.voided,
        pos_gross_sales=totals.gross,pos_cash_sales=totals.cash,pos_card_sales=totals.card,
        pos_qr_sales=totals.qr,pos_credit_sales=totals.credit,declared_shift_sale=totals.cash,
        modaka_total_sold_qty=counter_units,modaka_total_amount=counter_cash,
        goods_purchased_paid=goods,total_cash_available=inflow,expected_cash_before_bank=expected,
        expected_remaining_drawer_cash=remaining,closing_float=greatest(0,remaining),
        closing_drawer_float=greatest(0,remaining), counted_drawer_cash=null,
        counted_remaining_drawer_cash=null,cash_variance=null,tally_status='unverified',
        salary_deduction_amount=0,extra_income_amount=0,
        handover_notes=concat_ws(E'\n',nullif(sh.handover_notes,''),
          '[AUTO-CLOSED AT 10:00 PM] Estimated carry-forward. Verify drawer and physical counter stock.'),
        updated_at=now() where id=sh.id;
      update public.branch_access_requests set status='EXPIRED'
        where shift_id=sh.id and status in ('PENDING','APPROVED');
      closed_ids := array_append(closed_ids,sh.id);
    exception when others then
      raise warning 'Auto-close skipped shift % (SQLSTATE %)',sh.id,sqlstate;
      review_ids := array_append(review_ids,sh.id);
    end;
  end loop;
  return jsonb_build_object('closed_count',cardinality(closed_ids),'closed_shift_ids',closed_ids,
    'review_shift_ids',review_ids,'colombo_now',local_now);
end;
$body$;
commit;
