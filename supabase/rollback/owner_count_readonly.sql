-- Emergency safe fallback after the owner-only migration.
-- Permit only the authenticated enrolled Owner to inspect saved counts from the original release (the new client fails closed).
-- Do not reopen the old staff or automatic batch-adjustment paths.
begin;
set local lock_timeout='3s';
create or replace function public.branch_count(op text,arg jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' set timezone='UTC' set lock_timeout='3s' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or actor::text is distinct from arg->>'actor' or not exists(
   select 1 from public.users u join count_ops.enrolled e on e.id=u.id and e.role='OWNER'
   where u.id=actor and u.role='OWNER' and u.is_active and u.deleted_at is null
 ) then raise exception 'Owner only' using errcode='42501'; end if;
 if op in ('branches','list','read') then
   return count_ops.branch_count(op,arg);
 end if;
 raise exception 'Physical count writes paused for maintenance';
end;
$$;
revoke all on function public.branch_count(text,jsonb) from public,anon;
grant execute on function public.branch_count(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
