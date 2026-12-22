import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const plateSql = new URL('../supabase/migrations/20261221212500_trade_plate_tracking.sql', import.meta.url)
test('plate transition, office stamping and private receipt access on a fictional database', async () => {
  const db = new PGlite()
  const driver = '11111111-1111-1111-1111-111111111111'
  const staff = '22222222-2222-2222-2222-222222222222'
  try {
    await db.exec(`
      create role authenticated; create role anon;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table profiles(id uuid primary key,first_name text,last_name text,username text,role text);
      insert into profiles values('${driver}','Driver','Example','driver','driver'),('${staff}','Office','Example','office','admin');
      create function public.is_admin() returns boolean language sql security definer set search_path='' as $$
        select exists(select 1 from public.profiles where id=auth.uid() and role='admin') $$;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
      create table storage.objects(bucket_id text,name text);
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated;
      grant select,insert on storage.objects to authenticated;
      create table deliveries(id uuid default gen_random_uuid(),status text not null,is_trade boolean,delivered_at timestamptz);
      create function public.driver_portal(payload jsonb) returns jsonb language plpgsql as $$
        declare allowed text[]:=array['trade_picked_up_at','driver_signature'];
        begin return to_jsonb(allowed); end $$;
    `)
    const id = async (isTrade, status = 'en_route') => (await db.query('insert into deliveries(status,is_trade) values($1,$2) returning id',[status,isTrade])).rows[0].id
    const historic = await id(true,'delivered')
    await db.exec(await readFile(plateSql,'utf8'))
    await db.exec(await readFile(new URL('../supabase/migrations/20261222182500_office_plate_followup.sql',import.meta.url),'utf8'))
    const run = (sql, values) => db.query(sql,values)
    const login = uid => run("select set_config('test.uid',$1,false)",[uid])
    const one = async delivery => (await run('select * from deliveries where id=$1',[delivery])).rows[0]
    const setDone = (delivery, number, disposition) => run("update deliveries set status='delivered',delivered_at=now(),trade_plate_number=$2,trade_plate_disposition=$3 where id=$1",[delivery,number,disposition])
    const returnPlate = (delivery, receipt = null) => run('select mark_trade_plate_returned($1,$2)',[delivery,receipt])

    await login(driver)
    const trade = await id(true)
    const customerKeeps = await id(true)
    const withoutTrade = await id(false)
    await assert.rejects(() => setDone(trade,null,null),/plate number/i)
    await assert.rejects(() => setDone(trade,'!','client'),/trade_plate_pair_check/)
    await assert.rejects(() => setDone(trade,'AB12345','mvc_returned'),/trade handoff/i)
    await setDone(trade,'AB12345','mvc_pending')
    await assert.rejects(() => run("update deliveries set trade_plate_disposition='client' where id=$1",[trade]),/trade handoff/i)
    await setDone(customerKeeps,'NY7ABC','client')
    await setDone(withoutTrade,null,null)
    await assert.rejects(() => returnPlate(trade),/office admin/i)
    assert.equal((await one(historic)).trade_plate_number,null)
    assert.deepEqual((await run("select id from deliveries where trade_plate_disposition='mvc_pending'")).rows,[{id:trade}])
    assert.ok((await run("select driver_portal('{}') as fields")).rows[0].fields.includes('trade_plate_number'))

    const flagged = await id(true,'assigned')
    const flag = (delivery, reason) => run("update deliveries set status='delivered',delivered_at=now(),trade_plate_followup_reason=$2 where id=$1 and status <> 'delivered'",[delivery,reason])
    await assert.rejects(()=>flag(flagged,'Confirmed handoff'),/office admin/i)
    assert.equal((await one(flagged)).status,'assigned')
    await login(staff)
    await assert.rejects(()=>setDone(flagged,null,null),/plate number/i)
    await assert.rejects(()=>flag(flagged,' '),/office admin/i)
    await flag(flagged,'Confirmed customer handoff; plate details needed')
    let record=await one(flagged)
    assert.equal(record.status,'delivered')
    assert.equal(record.trade_plate_followup_by,staff)
    assert.ok(record.trade_plate_followup_at)
    assert.equal(record.trade_plate_disposition,null)
    assert.equal(record.trade_plate_number,null)
    const queue=()=>run("select id from deliveries where status='delivered' and is_trade and trade_plate_disposition is null and trade_plate_followup_reason is not null")
    assert.deepEqual((await queue()).rows,[{id:flagged}])
    await flag(flagged,'Repeated click')
    assert.equal((await one(flagged)).trade_plate_followup_reason,record.trade_plate_followup_reason)
    await login(driver)
    await assert.rejects(()=>run("update deliveries set trade_plate_number='ABC123',trade_plate_disposition='mvc_pending' where id=$1",[flagged]),/trade handoff/i)
    await login(staff)
    await run("update deliveries set trade_plate_number='ABC123',trade_plate_disposition='mvc_pending' where id=$1",[flagged])
    assert.deepEqual((await queue()).rows,[])
    assert.equal((await one(flagged)).trade_plate_followup_reason,record.trade_plate_followup_reason)
    assert.deepEqual((await one(flagged)).delivered_at,record.delivered_at)
    const clientFlag = await id(true,'assigned')
    await flag(clientFlag,'Confirmed delivery; checking plates')
    await run("update deliveries set trade_plate_number='XYZ789',trade_plate_disposition='client' where id=$1",[clientFlag])
    assert.deepEqual((await queue()).rows,[])
    const reopened = await id(true,'assigned')
    await flag(reopened,'Confirmed delivery')
    await run("update deliveries set status='assigned' where id=$1",[reopened])
    assert.equal((await one(reopened)).trade_plate_followup_reason,null)
    await assert.rejects(()=>setDone(reopened,null,null),/plate number/i)
    await flag(reopened,'Confirmed delivery')
    assert.deepEqual((await queue()).rows,[{id:reopened}])
    await assert.rejects(() => returnPlate(customerKeeps),/no longer waiting/i)
    await assert.rejects(() => returnPlate(trade,customerKeeps+'/receipt.pdf'),/not attached/i)
    const path = trade+'/receipt.pdf'
    await run("insert into storage.objects values('trade-plate-receipts',$1)",[path])
    await returnPlate(trade)
    const beforeReceipt = await one(trade)
    assert.equal(beforeReceipt.trade_plate_receipt_path,null)
    await returnPlate(trade,path)
    const result=await one(trade)
    assert.deepEqual(result.trade_plate_returned_at,beforeReceipt.trade_plate_returned_at)
    assert.equal(result.trade_plate_disposition,'mvc_returned')
    assert.equal(result.trade_plate_returned_by,staff)
    assert.equal(result.trade_plate_returned_name,'Office Example')
    assert.equal(result.trade_plate_receipt_path,path)
    assert.ok(result.trade_plate_returned_at)
    await assert.rejects(() => returnPlate(trade),/no longer waiting/i)
    assert.equal((await run("select public from storage.buckets where id='trade-plate-receipts'")).rows[0].public,false)
    assert.equal((await run("select has_function_privilege('anon','public.mark_trade_plate_returned(uuid,text)','execute') as allowed")).rows[0].allowed,false)
    await db.exec('set role authenticated')
    assert.equal((await run("select count(*)::int as n from storage.objects")).rows[0].n,1)
    await login(driver)
    assert.equal((await run("select count(*)::int as n from storage.objects")).rows[0].n,0)
    await assert.rejects(() => run("insert into storage.objects values('trade-plate-receipts','test.pdf')"),/row-level security/)
  } finally { await db.close() }
})
