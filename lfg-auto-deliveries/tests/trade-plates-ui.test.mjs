import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

test('trade and lease-return handoff cannot skip the plate, while a regular delivery can', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://example.test/driver' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  globalThis.localStorage = dom.window.localStorage
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { default: React, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const folder = await mkdtemp(path.resolve('.plate-ui-'))
  const root = createRoot(document.getElementById('root'))
  try {
    const compiled = await build({ entryPoints:['src/pages/DriverPortal.jsx'], bundle:true, write:false, format:'esm', platform:'node',
      jsx:'automatic', packages:'external', loader:{'.css':'empty'}, plugins:[{
        name:'isolated-ui', setup(b) {
          b.onResolve({filter:/\/supabase$/}, () => ({path:'db',namespace:'mock'}))
          b.onResolve({filter:/components\/(Toast|SignaturePad)$/}, a => ({path:a.path,namespace:'mock'}))
          b.onLoad({filter:/.*/,namespace:'mock'}, a => ({contents:a.path==='db'?'export const supabase = {}':a.path.endsWith('Toast')?'export const useToast=()=>()=>{}':'export default function SignaturePad(){return null}',loader:'js'}))
        },
      }] })
    const file=path.join(folder,'driver.mjs')
    await writeFile(file,compiled.outputFiles[0].text)
    const { DeliverModal } = await import(pathToFileURL(file))
    const label = (text,el) => [...document.querySelectorAll('label')].find(l=>l.textContent.includes(text))?.querySelector(el)
    const click = async text => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===text);assert.ok(b,text);await act(async()=>b.click()) }
    const render = async (kind) => {
      const id=kind || 'regular'
      localStorage.setItem('lfg_deliver_draft_'+id,JSON.stringify({ tradeReceived:true, sig:'ok', ok:true, eContract:true, refusedPic:true, tradeUrl:'fixture' }))
      const d={id, customer_name:'Sample Customer', is_trade:!!kind, trade_kind:kind}
      await act(async()=>root.render(React.createElement(DeliverModal,{key:id,d,onClose(){},onDone(patch){result=patch;return true}})))
    }
    let result
    for (const [kind,disposition] of [['trade_in','mvc_pending'],['lease_return','client']]) {
      await render(kind)
      const plate=label('Plate number','input'), select=label('What happened','select')
      assert.ok(plate && select)
      assert.equal(label('Plate state','select'),undefined)
      for (const control of ['Continue →','2. Photos','3. Sign off']) {
        await click(control)
        assert.match(document.querySelector('[role=alert]').textContent,/Enter.*plate number/)
        assert.equal(label('Plate number','input').closest('[hidden]'),null)
      }
      await act(async()=>{
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(plate,'ab-12345')
        plate.dispatchEvent(new window.Event('input',{bubbles:true}))
      })
      await click('2. Photos')
      assert.match(document.querySelector('[role=alert]').textContent,/Choose whether/)
      await act(async()=>{
        select.value=disposition
        select.dispatchEvent(new window.Event('change',{bubbles:true}))
      })
      await click('Continue →')
      assert.equal(label('Plate number','input').closest('[hidden]').hidden,true)
      await click('3. Sign off')
      await click('Confirm Delivered')
      assert.equal(result.trade_plate_number,'AB12345')
      assert.equal(result.trade_plate_disposition,disposition)
    }
    await render(null)
    assert.equal(label('Plate number','input'),undefined)
    await click('3. Sign off')
    await click('Confirm Delivered')
    assert.equal(Object.hasOwn(result,'trade_plate_number'),false)
  } finally {
    await act(async()=>root.unmount()); dom.window.close(); await rm(folder,{recursive:true,force:true})
  }
})
