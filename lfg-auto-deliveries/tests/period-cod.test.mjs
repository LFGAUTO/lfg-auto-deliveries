import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { easternDay } from '../src/lib/workflow.js'
import { requiresCod } from '../src/lib/cod.js'
const read = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
const reports = read('pages/Reports.jsx')
const {bounds,inDay} = Function('easternDay', reports.slice(reports.indexOf('function bounds'), reports.indexOf('const money')) + '\nreturn {bounds,inDay}')(easternDay)
for (const [label,first,today,cut] of [
  ['payroll',6,'2026-12-18','2026-12-19T05:00:00Z'],
  ['timesheet',0,'2026-12-18','2026-12-20T05:00:00Z'],
  ['month',null,'2026-12-31','2027-01-01T05:00:00Z'],
  ['summer payroll',6,'2026-07-03','2026-07-04T04:00:00Z'],
  ['spring DST',0,'2026-03-08','2026-03-15T04:00:00Z'],
  ['fall DST',0,'2026-11-01','2026-11-08T05:00:00Z'],
  ['leap February',null,'2024-02-29','2024-03-01T05:00:00Z']
]) test(label,()=>{
  const periods = val => [0,1].map(i=>inDay(val,...bounds(i,first,today)))
  assert.deepEqual(periods(new Date(Date.parse(cut)-1).toISOString()),[true,false])
  assert.deepEqual(periods(cut),[false,true])
  assert.deepEqual(periods(cut.slice(0,10)),[false,true])
  assert.doesNotMatch(reports,/delivered_at\.slice/)
})
test('COD on packet, archive and exports',()=>{
  const helpers=read('lib/helpers.js')
  let output=''
  const print=Function('requiresCod','window','driverVisibleNotes','easternDay',helpers.replace(/^import .*$/gm,'').replaceAll('export ','')+'\nreturn printDeliveryPacket')(requiresCod,{open:()=>({document:{write:s=>output=s,close(){}}})},()=>'',easternDay)
  for(const [amount,required,expected] of [[null,true,false],['',true,false],['$0.00',true,false],['150',false,false],['150',true,true],['verify',true,true]]){
    print({cod_required:required,cod_amount:amount})
    assert.equal(output.includes('COD / Payment'),expected)
    assert.equal(output.includes('No COD'),!expected)
  }
  assert.match(read('pages/Archive.jsx'),/requiresCod\(view\)/)
  for(const page of ['Archive','Deliveries']) assert.match(read('pages/'+page+'.jsx'),/COD: requiresCod\(d\)/)
})
