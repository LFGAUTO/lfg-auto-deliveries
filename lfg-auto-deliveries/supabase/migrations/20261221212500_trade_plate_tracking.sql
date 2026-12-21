-- Add plate tracking without backfilling or reopening historical deliveries.
begin;

alter table public.deliveries
  add column if not exists trade_plate_number text,
  add column if not exists trade_plate_disposition text,
  add column if not exists trade_plate_returned_at timestamptz,
  add column if not exists trade_plate_returned_by uuid,
  add column if not exists trade_plate_returned_name text,
  add column if not exists trade_plate_receipt_path text;

alter table public.deliveries add constraint trade_plate_pair_check check (
  (trade_plate_number is null and trade_plate_disposition is null)
  or (trade_plate_number is not null and trade_plate_disposition is not null
      and trade_plate_number ~ '^[A-Z0-9]{1,12}$'
      and trade_plate_disposition in ('mvc_pending', 'client', 'mvc_returned'))
);

create index trade_plate_office_queue on public.deliveries
  (trade_plate_disposition, delivered_at, id)
  where trade_plate_disposition in ('mvc_pending', 'mvc_returned');

-- Preserve the installed personal-driver RPC and only expand its existing allowlist.
do $$
declare source text; anchor text := '''trade_picked_up_at'',''driver_signature''';
begin
  source := pg_get_functiondef('public.driver_portal(jsonb)'::regprocedure);
  if position(anchor in source)=0 or (length(source)-length(replace(source,anchor,'')))<>length(anchor) then
    raise exception 'Driver portal plate allowlist anchor missing or ambiguous';
  end if;
  execute replace(source,anchor,'''trade_picked_up_at'',''trade_plate_number'',''trade_plate_disposition'',''driver_signature''');
end $$;

create function public.enforce_trade_plates() returns trigger language plpgsql set search_path='' as $$
declare handoff boolean;
begin
  handoff := new.status = 'delivered' and old.status is distinct from 'delivered';
  if handoff and new.is_trade and (new.trade_plate_number is null or new.trade_plate_disposition is null) then
    raise exception 'Plate number and plate disposition are required for a trade-in or lease return.' using errcode='23514';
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
create trigger enforce_trade_plates before update on public.deliveries
  for each row execute function public.enforce_trade_plates();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('trade-plate-receipts','trade-plate-receipts',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do nothing;
create policy plate_receipts_admin_read on storage.objects for select to authenticated
  using (bucket_id='trade-plate-receipts' and public.is_admin());
create policy plate_receipts_admin_upload on storage.objects for insert to authenticated
  with check (bucket_id='trade-plate-receipts' and public.is_admin());

create function public.mark_trade_plate_returned(delivery_id uuid, receipt_path text default null)
returns void language plpgsql security definer set search_path='' as $$
declare actor_name text;
begin
  if not public.is_admin() then raise exception 'Office admin only.' using errcode='42501'; end if;
  select coalesce(nullif(trim(concat_ws(' ',first_name,last_name)),''),username,auth.uid()::text)
    into actor_name from public.profiles where id=auth.uid();
  if receipt_path is not null and (split_part(receipt_path,'/',1) <> delivery_id::text
    or not exists(select 1 from storage.objects where bucket_id='trade-plate-receipts' and name=receipt_path))
  then raise exception 'Receipt is not attached to this delivery.'; end if;
  update public.deliveries set trade_plate_disposition='mvc_returned',
    trade_plate_returned_at=now(), trade_plate_returned_by=auth.uid(),
    trade_plate_returned_name=actor_name, trade_plate_receipt_path=receipt_path
  where id=delivery_id and trade_plate_disposition='mvc_pending';
  if found then return; end if;
  -- MVC may mail the receipt after surrender. Add it later without restamping the return.
  if receipt_path is not null then
    update public.deliveries set trade_plate_receipt_path=receipt_path
    where id=delivery_id and trade_plate_disposition='mvc_returned' and trade_plate_receipt_path is null;
    if found then return; end if;
  end if;
  raise exception 'This plate is no longer waiting for MVC or already has a receipt.';
end $$;
revoke all on function public.mark_trade_plate_returned(uuid,text) from public,anon;
grant execute on function public.mark_trade_plate_returned(uuid,text) to authenticated;
notify pgrst, 'reload schema';
commit;
