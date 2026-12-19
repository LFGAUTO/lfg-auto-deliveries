import test from 'node:test'
import assert from 'node:assert/strict'
import { markReportedDelivery } from '../src/lib/issueStatus.js'

const job = { id: 'sample-job', status: 'at_dealer' }
function fixture(result, transportFailure = false) {
  const calls = []
  const query = {
    update(patch) { calls.push(['update', patch]); return this },
    eq(field, value) { calls.push(['eq', field, value]); return this },
    select(fields) { calls.push(['select', fields]); return this },
    async single() { if (transportFailure) throw Error('offline'); return result },
  }
  return { calls, db: { from(table) { calls.push(['from', table]); return query } } }
}
test('confirms only the exact delivery and persists previous status', async () => {
  const data = { ...job, status: 'issue' }
  const { db, calls } = fixture({ data })
  assert.deepEqual(await markReportedDelivery(db, job), { ok: true, delivery: data })
  assert.deepEqual(calls, [['from','deliveries'],['update',{status:'issue',prev_status:'at_dealer'}],['eq','id',job.id],['eq','status','at_dealer'],['select','*']])
})
test('does not claim success after a rejected update, missing row, wrong row or old status', async () => {
  for (const result of [{error:{message:'rejected'}},{data:null},{data:{id:'other',status:'issue'}},{data:job}]) {
    assert.deepEqual(await markReportedDelivery(fixture(result).db, job), { ok: false })
  }
})
test('handles a transport failure without re-submitting the issue', async () => {
  const { db, calls } = fixture({}, true)
  assert.deepEqual(await markReportedDelivery(db, job), { ok: false })
  assert.equal(calls.filter(c => c[0] === 'update').length, 1)
})
test('does not alter a delivered job or an already flagged job', async () => {
  for (const record of [{...job,delivered_at:'2026-12-18T19:00:00Z'},{...job,status:'issue'}]) {
    const { db, calls } = fixture({})
    assert.deepEqual(await markReportedDelivery(db, record), { ok: true })
    assert.deepEqual(calls, [])
  }
})
