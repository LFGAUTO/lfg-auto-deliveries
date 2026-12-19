create table public.delivery_payment_history(
 id bigint generated always as identity primary key,
 changed_at timestamptz not null default now(),
 changed_by uuid, event text not null, driver_name text not null, week_start date not null,
 previous_record jsonb, new_record jsonb
);
alter table public.delivery_payment_history enable row level security;
revoke all on public.delivery_payment_history from public, anon, authenticated;
grant select on public.delivery_payment_history to authenticated;
create policy history_admin on public.delivery_payment_history for select to authenticated using (public.is_admin());
create function public.record_delivery_payment_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.delivery_payment_history(changed_by,event,driver_name,week_start,previous_record,new_record)
 values(auth.uid(),tg_op,coalesce(new.driver_name,old.driver_name),coalesce(new.week_start,old.week_start),to_jsonb(old),to_jsonb(new));
 return null;
end $$;
revoke all on function public.record_delivery_payment_change() from public,anon,authenticated;
create trigger payment_history after insert or update or delete on public.payroll_paid for each row execute function public.record_delivery_payment_change();
insert into public.delivery_payment_history(event,driver_name,week_start,new_record)
 select 'BASELINE',p.driver_name,p.week_start,to_jsonb(p) from public.payroll_paid p;
create function public.delivery_roster_status() returns table(driver text,login_active boolean,alerts_enabled boolean,last_login timestamptz)
language sql stable security definer set search_path='' as $$
 select r.name::text,exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.driver_roster_id=r.id and p.role='driver' and p.status='active' and (u.banned_until is null or u.banned_until<now())),
 exists(select 1 from public.delivery_push_devices d where d.driver_name=r.name and d.active),
 (select max(u.last_sign_in_at) from public.profiles p join auth.users u on u.id=p.id where p.driver_roster_id=r.id and p.role='driver' and p.status='active')
 from public.drivers_roster r where public.is_admin()
$$;
revoke all on function public.delivery_roster_status() from public,anon,authenticated;
grant execute on function public.delivery_roster_status() to authenticated;