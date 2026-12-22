-- Office-only, explicit missing-plate exception. No historical rows backfilled.
begin;
alter table public.deliveries
  add column if not exists trade_plate_followup_reason text,
  add column if not exists trade_plate_followup_at timestamptz,
  add column if not exists trade_plate_followup_by uuid;
create index trade_plate_details_needed on public.deliveries(delivered_at,id)
  where status='delivered' and is_trade and trade_plate_disposition is null
  and trade_plate_followup_reason is not null;
create or replace function public.enforce_trade_plates() returns trigger language plpgsql set search_path='' as $$
declare handoff boolean;
begin
  handoff := new.status = 'delivered' and old.status is distinct from 'delivered';
  -- Stamping is server-owned. Only a deliberate office correction may set a follow-up.
  if new.trade_plate_followup_at is distinct from old.trade_plate_followup_at
    or new.trade_plate_followup_by is distinct from old.trade_plate_followup_by
  then raise exception 'Office follow-up stamps are server managed.' using errcode='42501'; end if;
  if new.trade_plate_followup_reason is distinct from old.trade_plate_followup_reason
    and not (handoff and new.is_trade and new.trade_plate_number is null
      and new.trade_plate_disposition is null and public.is_admin()
      and auth.uid() is not null and length(trim(coalesce(new.trade_plate_followup_reason,''))) between 1 and 500)
  then raise exception 'Only an office admin can flag missing plate details during a delivery correction.' using errcode='42501'; end if;

  if handoff and new.is_trade and (new.trade_plate_number is null or new.trade_plate_disposition is null) then
    if not (public.is_admin() and auth.uid() is not null
      and new.trade_plate_number is null and new.trade_plate_disposition is null
      and new.trade_plate_followup_reason is distinct from old.trade_plate_followup_reason
      and length(trim(coalesce(new.trade_plate_followup_reason,''))) between 1 and 500)
    then raise exception 'Plate number and plate disposition are required for a trade-in or lease return.' using errcode='23514'; end if;
    new.trade_plate_followup_reason := trim(new.trade_plate_followup_reason);
    new.trade_plate_followup_at := now();
    new.trade_plate_followup_by := auth.uid();
  end if;
  -- Reopening a mistaken delivery resets the exception so it cannot silently authorize a second handoff.
  if old.status='delivered' and new.status is distinct from 'delivered' then
    new.trade_plate_followup_reason := null;
    new.trade_plate_followup_at := null;
    new.trade_plate_followup_by := null;
  end if;
  if old.trade_plate_disposition = 'mvc_returned' and (
    new.trade_plate_number is distinct from old.trade_plate_number
    or new.trade_plate_disposition is distinct from old.trade_plate_disposition
  ) then
    raise exception 'Plates already returned to MVC cannot be changed.' using errcode='23514';
  end if;
  if (new.trade_plate_number is distinct from old.trade_plate_number
    or new.trade_plate_disposition is distinct from old.trade_plate_disposition)
    and not public.is_admin()
    and (not handoff or not new.is_trade or new.trade_plate_disposition not in ('mvc_pending','client'))
  then raise exception 'Only the trade handoff can record plates.' using errcode='42501'; end if;
  if new.trade_plate_disposition = 'mvc_returned' and old.trade_plate_disposition is distinct from 'mvc_returned' then
    if not public.is_admin() or old.trade_plate_disposition is distinct from 'mvc_pending'
      or new.trade_plate_number is distinct from old.trade_plate_number
      or new.trade_plate_returned_at is null or new.trade_plate_returned_by is distinct from auth.uid()
      or nullif(new.trade_plate_returned_name,'') is null
    then raise exception 'Only an office admin can mark collected plates returned.' using errcode='42501'; end if;
  end if;
  return new;
end $$;
notify pgrst, 'reload schema';
commit;
