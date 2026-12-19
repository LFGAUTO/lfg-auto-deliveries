-- Add a separate, optional LFG broker contact; dealer values are not backfilled.
alter table public.deliveries add column if not exists lfg_broker_contact text;
