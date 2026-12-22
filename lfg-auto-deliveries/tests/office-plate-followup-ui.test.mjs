import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {JSDOM} from 'jsdom'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
test('office correction explicitly saves verified details or flags missing without inventing custody',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/deliveries'})
 globalThis.window=dom.window;globalThis.document=dom.window.document
 Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true})
 globalThis.IS_REACT_ACT_ENVIRONMENT=true
 const {default:React,act}=await import('react')
 const {createRoot}=await import('react-dom/client')
 const root=createRoot(document.getElementById('root'))
 const folder=await mkdtemp(path.resolve('.office-plate-ui-'))
 try{
  const compiled=await build({entryPoints:['src/components/OfficePlateDetails.jsx'],bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',packages:'external'})
  const file=path.join(folder,'office.mjs');await writeFile(file,compiled.outputFiles[0].text)
  const {default:OfficePlateDetails}=await import(pathToFileURL(file))
  const actions=[]
  const render=async (allow,key='new')=>await act(async()=>root.render(React.createElement(OfficePlateDetails,{key,delivery:{},allowFollowup:allow,onCancel(){},onSave(...args){actions.push(args);return true}})))
  const click=async text=>{let b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===text);assert.ok(b,text);await act(async()=>b.click())}
  const input=async (selector,value)=>{let el=document.querySelector(selector);assert.ok(el);await act(async()=>{Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,value);el.dispatchEvent(new window.Event(selector==='select'?'change':'input',{bubbles:true}))})}
  await render(true)
  await click('Delivered — flag missing plate')
  assert.match(document.querySelector('[role=alert]').textContent,/reason/)
  assert.equal(actions.length,0)
  await input('textarea','Confirmed handoff; plate details needed')
  await click('Delivered — flag missing plate')
  assert.deepEqual(actions.shift(),[{trade_plate_followup_reason:'Confirmed handoff; plate details needed'},'Confirmed handoff; plate details needed',true])
  await input('input','abc-123')
  await click('Delivered — flag missing plate')
  assert.match(document.querySelector('[role=alert]').textContent,/clear the incomplete/)
  await click('Delivered — save plate details')
  assert.match(document.querySelector('[role=alert]').textContent,/Choose whether/)
  await input('select','mvc_pending');await click('Delivered — save plate details')
  assert.deepEqual(actions.shift(),[{trade_plate_number:'ABC123',trade_plate_disposition:'mvc_pending'},'Confirmed handoff; plate details needed',false])
  await render(false,'followup')
  assert.equal(document.body.textContent.includes('flag missing plate'),false)
  await input('input','xyz789');await input('select','client');await click('Save plate details')
  assert.deepEqual(actions.shift(),[{trade_plate_number:'XYZ789',trade_plate_disposition:'client'},'',false])
 }finally{await act(async()=>root.unmount());dom.window.close();await rm(folder,{force:true,recursive:true})}
})
