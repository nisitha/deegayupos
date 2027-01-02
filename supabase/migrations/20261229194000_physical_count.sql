-- Branch physical counts. Apply once in a single transaction. No changes to existing inventory.
create schema count_ops;
revoke all on schema count_ops from public, anon, authenticated;
-- Pin the enrolled owner and staff IDs. Browser-editable metadata alone cannot grant access.
create table count_ops.enrolled as
 select id, role, assigned_branches from public.users where is_active and deleted_at is null and role in ('OWNER','STAFF');
create table count_ops.events (
 id bigint generated always as identity primary key, session_id uuid not null, actor uuid not null,
 kind text not null, details jsonb, at timestamptz default clock_timestamp()
);
alter table public.stocktake_sessions drop constraint stocktake_sessions_status_check,
 add constraint stocktake_sessions_status_check check(status in ('DRAFT','IN_PROGRESS','SUBMITTED','COMMITTED','CANCELLED')),
 add column submission uuid, add column submitted_by uuid, add column submitted_at timestamptz;
alter table public.stocktake_items add column revision int not null default 0,
 add column counted_by uuid, add column counted_at timestamptz, add column snapshot jsonb,
 add column count_unit text, add column pack_count int, add column loose_count int;
create unique index physical_count_active on public.stocktake_sessions(warehouse_id) where status in ('IN_PROGRESS','SUBMITTED');
create unique index physical_count_lines on public.stocktake_items(session_id,product_id) where snapshot is not null;
-- All count reads/writes go through a scoped RPC. The old commit RPC only accepts DRAFT.
revoke all on public.stocktake_items, public.stocktake_sessions from public,anon,authenticated;

create view count_ops.positions as
with batches as (
 select warehouse_id,product_id,count(*) n,sum(quantity_on_hand) qty,
 (array_agg(id order by id))[1] bid,max(updated_at) changed
 from public.product_batches where status='ACTIVE' group by 1,2
), linked as (
 select distinct cl.warehouse_id,child.stock_source_product_id pid from public.products child
 join public.stock_levels cl on cl.product_id=child.id
 where child.stock_source_product_id is not null and cl.quantity_on_hand<>0
), aliases as (
 select stock_source_product_id pid,string_agg(sku,', ' order by sku) codes
 from public.products where stock_source_product_id is not null group by 1
)
select w.id wid,p.id pid,p.name,p.sku,p.barcode,p.category_id,a.codes,p.cost_price,p.retail_price,
 coalesce(l.quantity_on_hand,b.qty,0) qty, b.bid, coalesce(b.n,0) batches, b.qty batch_qty,
 coalesce(m.is_active,false) special,
 case when m.is_active then 'units' when a.pid is not null or p.name ~* '(^|[^0-9])1\s*g\M' then 'g'
      when p.name ~* '(^|[^0-9])1\s*ml\M' then 'ml' else 'each' end unit,
 (coalesce(l.quantity_on_hand,0)<>0 or coalesce(b.qty,0)>0 or coalesce(m.is_active,false)
 or linked.pid is not null) listed,
 jsonb_build_array(l.id,l.quantity_on_hand,l.updated_at,b.bid,b.n,b.qty,b.changed,p.updated_at,m.is_active,case when m.is_active then (select max(ended_at) from public.cashier_shifts sh where sh.branch_id=w.branch_id) end) stamp
from public.warehouses w join public.products p on p.tenant_id=w.tenant_id
left join public.stock_levels l on l.warehouse_id=w.id and l.product_id=p.id
left join batches b on b.warehouse_id=w.id and b.product_id=p.id
left join public.modaka_item_configs m on m.product_id=p.id and m.tenant_id=p.tenant_id
left join linked on linked.pid=p.id and linked.warehouse_id=w.id
left join aliases a on a.pid=p.id
where p.stock_source_product_id is null and p.deleted_at is null and w.is_active and w.deleted_at is null;

create function public.branch_count(op text, arg jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' set timezone='UTC' set lock_timeout='3s' as $$
declare
 actor uuid:=auth.uid(); boss boolean; allowed jsonb; br uuid:=(arg->>'branch')::uuid;
 wh uuid; tenant uuid; sid uuid:=(arg->>'session')::uuid; s public.stocktake_sessions%rowtype;
 line public.stocktake_items%rowtype; r record; result jsonb; v numeric; packs int; loose int;
begin
 select u.role='OWNER',u.assigned_branches into boss,allowed from public.users u
 join count_ops.enrolled e on e.id=u.id and e.role=u.role
 where u.id=actor and u.is_active and u.deleted_at is null;
 if boss is null or actor is distinct from (arg->>'actor')::uuid then raise exception 'Sign in with your POS email and password.'; end if;
 if op='branches' then
   return (select jsonb_build_object('owner',boss,'branches',coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name) order by b.name),'[]'))
     from public.branches b where b.is_active and b.deleted_at is null and b.tenant_id='0fef1423-5d89-4147-8af8-17c7e641c88a' and b.code in ('BR-ALW','BR-DAB','BR-GIR')
     and (boss or (allowed ? b.id::text and exists(select 1 from count_ops.enrolled e where e.id=actor and e.assigned_branches ? b.id::text))));
 end if;
 if not boss and not coalesce(allowed ? br::text and exists(select 1 from count_ops.enrolled e where e.id=actor and e.assigned_branches ? br::text),false)
 then raise exception 'Branch access denied'; end if;
 select w.id,b.tenant_id into strict wh,tenant from public.branches b join public.warehouses w
 on w.branch_id=b.id and w.tenant_id=b.tenant_id where b.id=br and b.is_active and b.deleted_at is null
 and b.tenant_id='0fef1423-5d89-4147-8af8-17c7e641c88a' and b.code in ('BR-ALW','BR-DAB','BR-GIR') and w.is_active and w.deleted_at is null;
 if op='list' then
   select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]') into result from (
     select h.id,h.session_code,h.status,h.created_at,h.committed_at,h.submitted_at,
      count(i.id) total,count(i.counted_qty) done from public.stocktake_sessions h
      left join public.stocktake_items i on i.session_id=h.id where h.warehouse_id=wh and h.tenant_id=tenant
      and h.session_code like 'PC-%' group by h.id order by h.created_at desc limit 100) q;
   return result;
 end if;
 if op in ('approve','cancel','recount') and not boss then raise exception 'Owner only'; end if;
 if op='start' then
   insert into public.stocktake_sessions(tenant_id,branch_id,warehouse_id,session_code,status,created_by_user_id)
   values(tenant,br,wh,'PC-'||to_char(now() at time zone 'Asia/Colombo','YYMMDD')||'-'||upper(left(gen_random_uuid()::text,8)),'IN_PROGRESS',actor)
   returning id into sid;
   insert into public.stocktake_items(tenant_id,session_id,product_id,batch_id,batch_number,expiry_date,cost_price,selling_price,system_qty,snapshot,count_unit)
   select tenant,sid,x.pid,x.bid,coalesce(pb.batch_number,'OPENING-LEGACY'),pb.expiry_date,coalesce(pb.cost_price,x.cost_price,0),
     coalesce(pb.selling_price,x.retail_price,0),x.qty,x.stamp,x.unit from count_ops.positions x
     left join public.product_batches pb on pb.id=x.bid where x.wid=wh and x.listed;
   if not found then raise exception 'No stock found for this branch'; end if;
   insert into count_ops.events(session_id,actor,kind) values(sid,actor,op);
   return to_jsonb(sid);
 end if;
 select * into strict s from public.stocktake_sessions where id=sid and warehouse_id=wh and branch_id=br and tenant_id=tenant
   and session_code like 'PC-%' for update;
 if op='read' then
   select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'pid',i.product_id,'name',p.name,'sku',p.sku,
    'barcode',p.barcode,'alias',x.codes,'unit',i.count_unit,'batch',i.batch_number,'expiry',i.expiry_date,
    'qty',i.counted_qty,'packs',i.pack_count,'loose',i.loose_count,'notes',i.notes,'revision',i.revision,'by',u.full_name,
    'stale',s.status in ('IN_PROGRESS','SUBMITTED') and i.snapshot is distinct from x.stamp)
    ||case when boss then jsonb_build_object('system',i.system_qty,'cost',i.cost_price,'batchQty',x.batch_qty,'batches',x.batches)
      else '{}'::jsonb end order by lower(trim(p.name)),p.sku,p.id),'[]') into result
    from public.stocktake_items i join public.products p on p.id=i.product_id
    left join count_ops.positions x on x.wid=wh and x.pid=i.product_id
    left join public.users u on u.id=i.counted_by where i.session_id=sid;
   return jsonb_build_object('status',s.status,'code',s.session_code,'rows',result,'submission',s.submission,
    'version',s.updated_at,'started',s.created_at,'submittedBy',(select full_name from public.users where id=s.submitted_by),
    'approvedBy',(select full_name from public.users where id=s.committed_by_user_id),'openShift',exists(select 1 from public.cashier_shifts where branch_id=br and status='open'));
 end if;
 if op='approve' and s.status='COMMITTED' then return '"COMMITTED"'::jsonb; end if;
 if s.status not in ('IN_PROGRESS','SUBMITTED') then raise exception 'Session is locked'; end if;
 if op in ('submit','approve','cancel','recount','refresh') and (arg->>'version')::timestamptz is distinct from s.updated_at then
    raise exception 'Session changed. Refresh and review before continuing.'; end if;
 if op in ('save','add','submit','find') and s.status<>'IN_PROGRESS' then raise exception 'Session submitted. Refresh to review.'; end if;
 if op='find' then
   if length(trim(coalesce(arg->>'term','')))<2 then raise exception 'Enter at least two characters'; end if;
   return (select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (select pid,name,sku,unit from count_ops.positions x
     where wid=wh and concat_ws(' ',name,sku,barcode,codes) ilike '%'||(arg->>'term')||'%'
     and not exists(select 1 from public.stocktake_items i where i.session_id=sid and i.product_id=x.pid)
     order by lower(name),pid limit 25) q);
 elsif op='add' then
   insert into public.stocktake_items(tenant_id,session_id,product_id,batch_id,batch_number,expiry_date,cost_price,selling_price,system_qty,snapshot,count_unit)
   select tenant,sid,x.pid,x.bid,coalesce(pb.batch_number,'OPENING-LEGACY'),pb.expiry_date,coalesce(pb.cost_price,x.cost_price,0),
     coalesce(pb.selling_price,x.retail_price,0),x.qty,x.stamp,x.unit from count_ops.positions x
     left join public.product_batches pb on pb.id=x.bid where x.wid=wh and x.pid=(arg->>'pid')::uuid;
   if not found then raise exception 'Unknown product'; end if;
 elsif op='save' then
   select * into strict line from public.stocktake_items where session_id=sid and id=(arg->>'id')::uuid for update;
   if line.revision is distinct from (arg->>'revision')::int then raise exception 'Row changed on another device. Refresh and check your count.'; end if;
   select * into strict r from count_ops.positions where wid=wh and pid=line.product_id;
   v:=(arg->>'qty')::numeric; packs:=(arg->>'packs')::int; loose:=(arg->>'loose')::int;
   if v<0 or v>9999999 or v<>round(v,3) or (r.unit not in ('g','ml') and v<>trunc(v))
     or (r.special and v is not null and (packs is null or loose is null or packs<0 or loose<0 or v<>packs::numeric*25+loose))
     then raise exception 'Invalid quantity'; end if;
   if line.snapshot is distinct from r.stamp then raise exception 'Stock moved. Refresh and recount this item.'; end if;
   update public.stocktake_items set counted_qty=v,pack_count=packs,loose_count=loose,notes=left(arg->>'notes',400),
    revision=revision+1,counted_by=actor,counted_at=clock_timestamp() where id=line.id;
 elsif op in ('refresh','recount') then
   if (op='refresh' and s.status<>'IN_PROGRESS') or (op='recount' and s.status<>'SUBMITTED')
      then raise exception 'Refresh the session'; end if;
   update public.stocktake_items i set counted_qty=null, counted_by=null,counted_at=null,
    pack_count=null,loose_count=null,revision=revision+1,snapshot=x.stamp,system_qty=x.qty,
    batch_id=x.bid,batch_number=coalesce(pb.batch_number,'OPENING-LEGACY'),expiry_date=pb.expiry_date,
    cost_price=coalesce(pb.cost_price,x.cost_price,0),selling_price=coalesce(pb.selling_price,x.retail_price,0),count_unit=x.unit
    from count_ops.positions x left join public.product_batches pb on pb.id=x.bid
    where i.session_id=sid and x.wid=wh and x.pid=i.product_id and
      (i.snapshot is distinct from x.stamp or (op='recount' and i.id=(arg->>'id')::uuid));
   if not found then raise exception 'Select an item for recount or refresh the page.'; end if;
   update public.stocktake_sessions set status='IN_PROGRESS',submission=null,submitted_at=null,submitted_by=null where id=sid;
 elsif op='cancel' then
   update public.stocktake_sessions set status='CANCELLED' where id=sid;
 elsif op in ('submit','approve') then
   if op='approve' then
     if s.status<>'SUBMITTED' or s.submission is null or s.submission is distinct from (arg->>'submission')::uuid
       then raise exception 'Review the latest submission'; end if;
     lock table public.cashier_shifts, public.stock_levels, public.product_batches in share row exclusive mode;
     if exists(select 1 from public.cashier_shifts where branch_id=br and status='open')
       then raise exception 'Close the branch shift before approval.'; end if;
   end if;
   if not exists(select 1 from public.stocktake_items where session_id=sid) or
     exists(select 1 from public.stocktake_items i left join count_ops.positions x on x.wid=wh and x.pid=i.product_id
       where i.session_id=sid and (i.counted_qty is null or i.snapshot is distinct from x.stamp))
     then raise exception 'Missing counts or stock changed. Refresh and recount.'; end if;
   if op='submit' then
     update public.stocktake_sessions set status='SUBMITTED',submission=gen_random_uuid(),submitted_by=actor,submitted_at=clock_timestamp() where id=sid;
   else
     update public.stocktake_items set variance_qty=counted_qty-system_qty,
        variance_value=round((counted_qty-system_qty)*cost_price,2) where session_id=sid;
     for r in select i.*,x.batches,x.batch_qty from public.stocktake_items i
       join count_ops.positions x on x.wid=wh and x.pid=i.product_id
       where i.session_id=sid and (i.variance_qty<>0 or x.batch_qty<>i.counted_qty)
     loop
       if r.batches>1 then raise exception 'Multiple active batches. Owner must reconcile batches before approval.'; end if;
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
       if r.variance_qty<>0 then
         insert into public.stock_movements(tenant_id,warehouse_id,product_id,batch_id,movement_type,quantity,balance_before,balance_after,reference_id,notes)
           values(tenant,wh,r.product_id,r.batch_id,
             (case when r.variance_qty>0 then 'ADJUSTMENT_ADD' else 'ADJUSTMENT_SUB' end)::public."StockMovementType",
             abs(r.variance_qty),r.system_qty,r.counted_qty,sid::text,s.session_code);
       end if;
     end loop;
     update public.stocktake_sessions set status='COMMITTED',committed_at=clock_timestamp(),committed_by_user_id=actor,
      (total_variance_qty,total_variance_value)=(select sum(variance_qty),sum(variance_value) from public.stocktake_items where session_id=sid) where id=sid;
   end if;
 else raise exception 'Unknown action';
 end if;
 update public.stocktake_sessions set updated_at=clock_timestamp() where id=sid returning * into s;
 insert into count_ops.events(session_id,actor,kind,details) values(sid,actor,op,arg-'actor');
 return jsonb_build_object('version',s.updated_at,'revision',line.revision+1,'status',s.status);
end;
$$;
revoke all on function public.branch_count(text,jsonb) from public,anon;
grant execute on function public.branch_count(text,jsonb) to authenticated;

-- A verified count supersedes the previous shift closing until the next shift closes.
create function count_ops.carry_count() returns trigger language plpgsql security definer set search_path='' as $$
declare opening numeric;
begin
 select i.counted_qty into opening from public.stocktake_sessions s join public.stocktake_items i on i.session_id=s.id
 join public.cashier_shifts sh on sh.id=new.shift_id and sh.branch_id=s.branch_id and sh.status='open'
 where s.status='COMMITTED' and s.branch_id=new.branch_id and i.product_id=new.product_id and i.count_unit='units'
 and s.committed_at>coalesce((select max(ended_at) from public.cashier_shifts where branch_id=new.branch_id and status='closed'),'-infinity')
 order by s.committed_at desc limit 1;
 if opening is not null and new.in_qty=0 and new.sold_qty=0 then
   new.opening_qty:=opening; new.total_available_qty:=opening; new.closing_qty:=opening;
 end if;
 return new;
end;
$$;
create trigger approved_count_opening before insert on public.shift_modaka_entries for each row execute function count_ops.carry_count();
