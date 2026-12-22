import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { normalizeTradePlate } from '../lib/tradePlates.js'
import OfficePlateDetails from '../components/OfficePlateDetails'
import { fmtDateTime } from '../lib/helpers'

const bucket = 'trade-plate-receipts'
const receiptExtensions = { 'application/pdf':'pdf', 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp', 'image/heic':'heic', 'image/heif':'heif' }
const fields = 'id,customer_name,trade_year,trade_make,trade_model,trade_vin,trade_plate_number,trade_plate_disposition,trade_plate_returned_at,trade_plate_returned_name,trade_plate_receipt_path,trade_plate_followup_reason,trade_plate_followup_at,delivered_at,archived'

export default function PlateReturns() {
  const [queue, setQueue] = useState(() => new URLSearchParams(window.location.search).get('queue')==='details_needed'?'details_needed':'mvc_pending')
  const [rows, setRows] = useState([])
  const [query, setQuery] = useState('')
  const [version, setVersion] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState(null)
  const [file, setFile] = useState(null)
  const [uploaded, setUploaded] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    setLoading(true); setRows([])
    ;(async () => {
      const items = []
      for (let start = 0; active; start += 500) {
        let request=supabase.from('deliveries').select(fields)
        request=queue==='details_needed' ? request.eq('status','delivered').eq('is_trade',true).is('trade_plate_disposition',null).not('trade_plate_followup_reason','is',null) : request.eq('trade_plate_disposition',queue)
        const { data, error: loadError } = await request.order('delivered_at', {ascending:queue !== 'mvc_returned'}).order('id').range(start,start+499)
        if (!active) return
        if (loadError) { setError('Could not load the plate list. Try again.'); setLoading(false); return }
        items.push(...data)
        if (data.length < 500) break
      }
      if (active) { setRows(items); setLoading(false) }
    })()
    return () => { active = false }
  }, [queue, version])

  const needle = query.trim().toLowerCase()
  const shown = rows.filter(row => !needle || [row.customer_name,row.trade_year,row.trade_make,row.trade_model,row.trade_vin].join(' ').toLowerCase().includes(needle)
    || (normalizeTradePlate(needle) && (row.trade_plate_number || '').includes(normalizeTradePlate(needle))))
  function choose(row) { setSelected(row); setFile(null); setUploaded(null); setError(''); setNotice('') }
  async function markReturned() {
    if (!selected || busy) return
    const receiptOnly = selected.trade_plate_disposition === 'mvc_returned'
    if (receiptOnly && !file && !uploaded) { setError('Choose a receipt to attach.'); return }
    setError(''); setBusy(true)
    try {
      let receipt = uploaded
      if (file && !receipt) {
        const ext = receiptExtensions[file.type]
        if (!ext || file.size > 10 * 1024 * 1024) throw Error('Choose a PDF or photo under 10 MB.')
        const key = selected.id + '/' + crypto.randomUUID() + '.' + ext
        const {error: uploadError} = await supabase.storage.from(bucket).upload(key,file,{contentType:file.type})
        if (uploadError) throw Error('Could not save the receipt. Try again.')
        receipt = key
        setUploaded(key)
      }
      const {error: updateError} = await supabase.rpc('mark_trade_plate_returned',{delivery_id:selected.id,receipt_path:receipt})
      if (updateError) throw Error('Could not mark the plates returned. Refresh the list and try again.')
      choose(null)
      setNotice(receiptOnly ? 'Receipt saved for ' + selected.trade_plate_number + '.' : 'Marked ' + selected.trade_plate_number + ' returned to MVC.')
      setVersion(v => v + 1)
    } catch(e) { setError(e.message) }
    finally { setBusy(false) }
  }
  async function saveDetails(row,patch) {
    const {data,error: saveError}=await supabase.from('deliveries').update(patch).eq('id',row.id).eq('status','delivered').eq('is_trade',true).is('trade_plate_disposition',null).not('trade_plate_followup_reason','is',null).select('id').single()
    if(saveError || !data) return false
    choose(null);setNotice(patch.trade_plate_disposition==='mvc_pending'?'Plate details saved · moved to Waiting for MVC.':'Plate details saved · returned to client.');setVersion(v=>v+1);return true
  }
  async function viewReceipt(row) {
    setError('')
    const {data,error: receiptError} = await supabase.storage.from(bucket).createSignedUrl(row.trade_plate_receipt_path,60)
    if (receiptError || !data?.signedUrl) { setError('Could not open the receipt.'); return }
    const a = document.createElement('a')
    a.href = data.signedUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.click()
  }
  return <>
    <h1 className="h1">Plates to Return</h1>
    <p className="sub">Track confirmed collected plates, MVC returns and office plate details still needed. Unknown custody stays separate.</p>
    <div className="row">
      <button className={'btn ' + (queue === 'mvc_pending' ? 'gold' : 'ghost')} onClick={() => {if (!busy) {choose(null); setQueue('mvc_pending')}}}>Waiting for MVC</button>
      <button className={'btn ' + (queue === 'details_needed' ? 'gold' : 'ghost')} onClick={() => {if (!busy) {choose(null); setQueue('details_needed')}}}>Plate Details Needed</button>
      <button className={'btn ' + (queue === 'mvc_returned' ? 'gold' : 'ghost')} onClick={() => {if (!busy) {choose(null); setQueue('mvc_returned')}}}>Returned to MVC</button>
    </div>
    <label className="fld"><span>Search by plate, client or trade vehicle</span><input value={query} onChange={e => setQuery(e.target.value)} /></label>
    {error && <p role="alert">{error} <button className="btn ghost sm" onClick={() => {setError('');setVersion(v=>v+1)}}>Refresh</button></p>}
    {notice && <p role="status">{notice}</p>}
    {loading ? <p>Loading plates…</p> : !shown.length && !error ? <p>No matching plates.</p> : null}
    <div className="grid">
      {shown.map(row => <article className="card" key={row.id}>
        <h2>{row.trade_plate_number || 'Plate details needed'}</h2>
        <p><strong>{row.customer_name}</strong> · {[row.trade_year,row.trade_make,row.trade_model].filter(Boolean).join(' ') || 'Trade / lease return'}</p>
        {row.trade_vin && <p className="meta">Trade VIN ending {row.trade_vin.slice(-6)}</p>}
        {queue==='details_needed' ? <p className="meta">Flagged {fmtDateTime(row.trade_plate_followup_at)} · {row.trade_plate_followup_reason}</p> : <p className="meta">{row.trade_plate_returned_at ? 'Returned ' + fmtDateTime(row.trade_plate_returned_at) + ' · ' + row.trade_plate_returned_name : 'Collected ' + (row.delivered_at ? fmtDateTime(row.delivered_at) : 'at handoff')}</p>}
        <div className="row">
          <Link className="btn ghost sm" to={(row.archived ? '/archive' : '/deliveries') + '?delivery=' + encodeURIComponent(row.id)}>Open deal</Link>
          {queue === 'details_needed' && <button className="btn gold sm" onClick={()=>choose(row)}>Enter plate details</button>}
          {queue === 'mvc_pending' && <button className="btn gold sm" disabled={busy} onClick={() => choose(row)}>Record MVC return</button>}
          {queue === 'mvc_returned' && !row.trade_plate_receipt_path && <button className="btn ghost sm" disabled={busy} onClick={() => choose(row)}>Receipt pending · Add receipt</button>}
          {row.trade_plate_receipt_path && <button className="btn ghost sm" onClick={() => viewReceipt(row)}>View receipt</button>}
        </div>
        {selected?.id === row.id && queue==='details_needed' && <OfficePlateDetails delivery={row} onCancel={()=>choose(null)} onSave={patch=>saveDetails(row,patch)} />}
        {selected?.id === row.id && queue!=='details_needed' && <div className="section">
          <p>{queue === 'mvc_pending' ? 'Only confirm after the plates have been returned to MVC.' : 'Attach the receipt without changing the recorded return date.'}</p>
          <label className="fld"><span>{queue === 'mvc_pending' ? 'Receipt (optional)' : 'Receipt (required)'}</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif" disabled={busy} onChange={e => {setFile(e.target.files[0]);setUploaded(null)}} /></label>
          <div className="row">
            <button className="btn gold sm" disabled={busy} onClick={markReturned}>{busy ? 'Saving…' : queue === 'mvc_pending' ? 'Confirm returned to MVC' : 'Save receipt'}</button>
            <button className="btn ghost sm" disabled={busy} onClick={() => choose(null)}>Cancel</button>
          </div>
        </div>}
      </article>)}
    </div>
  </>
}
