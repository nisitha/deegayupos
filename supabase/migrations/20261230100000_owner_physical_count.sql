-- Requires the deployed physical_count migration. Apply in a single transaction.
-- Keep the tested snapshot, lookup, validation and audit implementation private.
alter function public.branch_count(text,jsonb) set schema count_ops;
revoke all on function count_ops.branch_count(text,jsonb) from public, anon, authenticated;
alter table public.stocktake_items add column excluded_from_update boolean not null default false;

create function public.branch_count(op text,arg jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' set timezone='UTC' set lock_timeout='3s' as $$
declare
 actor uuid:=auth.uid(); sid uuid; br uuid; wh uuid; tenant uuid; s public.stocktake_sessions%rowtype;
 r record; result jsonb; edit jsonb; skipped jsonb; applied int:=0;
begin
 if actor is null or actor::text is distinct from arg->>'actor' or not exists(
   select 1 from public.users u join count_ops.enrolled e on e.id=u.id and e.role='OWNER'
   where u.id=actor and u.role='OWNER' and u.is_active and u.deleted_at is null
 ) then raise exception 'Owner only' using errcode='42501'; end if;
 if op in ('branches','start','list','find','add','refresh','cancel') then
   return count_ops.branch_count(op,arg);
 end if;
 if op is null or op not in ('read','save_draft','resume','finalize') then raise exception 'Unsupported count action'; end if;
 sid:=(arg->>'session')::uuid; br:=(arg->>'branch')::uuid;
 select w.id,b.tenant_id into strict wh,tenant from public.branches b join public.warehouses w
 on w.branch_id=b.id and w.tenant_id=b.tenant_id where b.id=br and b.is_active and b.deleted_at is null
 and b.tenant_id='0fef1423-5d89-4147-8af8-17c7e641c88a' and b.code in ('BR-ALW','BR-DAB','BR-GIR') and w.is_active and w.deleted_at is null;

 select * into strict s from public.stocktake_sessions where id=sid and warehouse_id=wh and branch_id=br and tenant_id=tenant
   and session_code like 'PC-%' for update;

 if op='read' then
   result:=count_ops.branch_count('read',arg);
   select coalesce(jsonb_agg(i.id),'[]') into skipped from public.stocktake_items i
     where i.session_id=sid and i.excluded_from_update;
   return result||jsonb_build_object('excluded',skipped,'ownerWorkflow',true);
 end if;
 if op='finalize' and s.status='COMMITTED' then return jsonb_build_object('status','COMMITTED'); end if;
 if s.status not in ('IN_PROGRESS','SUBMITTED') or (arg->>'version')::timestamptz is distinct from s.updated_at
 then raise exception 'Count changed or closed. Reload before continuing.'; end if;
 if op='save_draft' then
   if s.status<>'IN_PROGRESS' or jsonb_typeof(arg->'changes') is distinct from 'array' or jsonb_array_length(arg->'changes')=0
   then raise exception 'No editable draft changes'; end if;
   for edit in select value from jsonb_array_elements(arg->'changes') loop
     if not (edit ? 'qty') then raise exception 'Quantity required'; end if;
     result:=count_ops.branch_count('save',edit||jsonb_build_object('actor',actor,'branch',br,'session',sid));
   end loop;
   return result;
 elsif op='resume' then
   if s.status<>'SUBMITTED' then raise exception 'Only earlier submissions can be reopened'; end if;
   -- Retain the former submitter, timestamp and token for history.
   update public.stocktake_sessions set status='IN_PROGRESS',updated_at=clock_timestamp() where id=sid;
   insert into count_ops.events(session_id,actor,kind,details) values(sid,actor,op,jsonb_build_object('submission',s.submission));
   return jsonb_build_object('status','IN_PROGRESS');
 end if;
 if arg->>'confirm' is distinct from s.session_code then raise exception 'Confirm this count before updating stock'; end if;
 lock table public.cashier_shifts, public.stock_levels, public.product_batches in share row exclusive mode;
 if exists(select 1 from public.cashier_shifts where branch_id=br and status='open')
 then raise exception 'Close the branch shift before updating stock.'; end if;
 -- Compare the complete saved snapshot under the same locks as the stock writes.
 -- Missing lines stay null. A mismatched batch is never silently reconciled.
 for r in select i.*,x.batches,x.batch_qty,x.stamp,i.counted_qty-i.system_qty as delta
   from public.stocktake_items i left join count_ops.positions x on x.wid=wh and x.pid=i.product_id
   where i.session_id=sid and i.counted_qty is not null order by i.id
 loop
   if r.stamp is null or r.snapshot is distinct from r.stamp then
     raise exception 'Stock changed. Reload and recount changed products.'; end if;
   if r.batches>1 or (r.batch_qty is not null and r.batch_qty<>r.system_qty) then
     update public.stocktake_items set excluded_from_update=true where id=r.id;
     continue;
   end if;
   applied:=applied+1;
   update public.stocktake_items set variance_qty=r.delta,variance_value=round(r.delta*r.cost_price,2) where id=r.id;
   if r.delta=0 then continue; end if;
       if r.batch_id is not null and r.batch_qty<>r.counted_qty then
         update public.product_batches set quantity_on_hand=r.counted_qty,
           status=case when r.counted_qty=0 then 'DEPLETED' else 'ACTIVE' end,updated_at=clock_timestamp(),updated_by_user_id=actor where id=r.batch_id;
         insert into public.product_batch_audit_logs(tenant_id,batch_id,branch_id,warehouse_id,product_id,action,old_values,new_values,reason,changed_by_user_id)
           values(tenant,r.batch_id,br,wh,r.product_id,'STOCKTAKE_ADJUST',jsonb_build_object('quantity_on_hand',r.batch_qty),
             jsonb_build_object('quantity_on_hand',r.counted_qty),s.session_code,actor);
       end if;
       insert into public.stock_levels(tenant_id,warehouse_id,branch_id,product_id,quantity_on_hand)
       values(tenant,wh,br,r.product_id,r.counted_qty)
       on conflict (warehouse_id,product_id) do update set quantity_on_hand=excluded.quantity_on_hand,updated_at=clock_timestamp();

         insert into public.stock_movements(tenant_id,warehouse_id,product_id,batch_id,movement_type,quantity,balance_before,balance_after,reference_id,notes)
           values(tenant,wh,r.product_id,r.batch_id,
             (case when r.delta>0 then 'ADJUSTMENT_ADD' else 'ADJUSTMENT_SUB' end)::public."StockMovementType",
             abs(r.delta),r.system_qty,r.counted_qty,sid::text,s.session_code);

 end loop;
 if applied=0 then raise exception 'No eligible counts. Check blank quantities and batch discrepancies.'; end if;
 update public.stocktake_sessions set status='COMMITTED',committed_at=clock_timestamp(),committed_by_user_id=actor,updated_at=clock_timestamp(),
   (total_variance_qty,total_variance_value)=(select sum(variance_qty),sum(variance_value) from public.stocktake_items where session_id=sid)
   where id=sid;
 insert into count_ops.events(session_id,actor,kind,details)
   values(sid,actor,op,jsonb_build_object('version',s.updated_at,'code',s.session_code,'applied',applied));
 return jsonb_build_object('status','COMMITTED');
end;
$$;
revoke all on function public.branch_count(text,jsonb) from public,anon;
grant execute on function public.branch_count(text,jsonb) to authenticated;

-- Partial counts must not replace valid earlier openings with blanks or excluded quantities.
create or replace function count_ops.carry_count() returns trigger language plpgsql security definer set search_path='' as $$
declare opening numeric;
begin
 select i.counted_qty into opening from public.stocktake_sessions s join public.stocktake_items i on i.session_id=s.id
 join public.cashier_shifts sh on sh.id=new.shift_id and sh.branch_id=s.branch_id and sh.status='open'
 where s.status='COMMITTED' and s.branch_id=new.branch_id and i.product_id=new.product_id and i.count_unit='units'
 and i.counted_qty is not null and not i.excluded_from_update
 and s.committed_at>coalesce((select max(ended_at) from public.cashier_shifts where branch_id=new.branch_id and status='closed'),'-infinity')
 order by s.committed_at desc limit 1;
 if opening is not null and new.in_qty=0 and new.sold_qty=0 then
   new.opening_qty:=opening; new.total_available_qty:=opening; new.closing_qty:=opening;
 end if;
 return new;
end;
$$;

notify pgrst,'reload schema';
