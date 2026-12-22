import { useState } from 'react'
import { normalizeTradePlate, tradePlateError } from '../lib/tradePlates.js'

// Used only in the office. Drivers follow the existing mandatory handoff flow.
export default function OfficePlateDetails({ delivery, allowFollowup=false, onSave, onCancel }) {
  const [plate,setPlate]=useState(delivery.trade_plate_number || '')
  const [disposition,setDisposition]=useState(delivery.trade_plate_disposition || '')
  const [reason,setReason]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function save(defer) {
    if (busy) return
    if (allowFollowup && !reason.trim()) {setError('Enter the reason for the office status correction.');return}
    if (!defer) {
      const message=tradePlateError(true,plate,disposition)
      if(message){setError(message);return}
    } else if(plate.trim() || disposition) {
      setError('To flag missing details, clear the incomplete plate fields or complete both fields.'); return
    }
    setError('');setBusy(true)
    try {
      const patch=defer ? {trade_plate_followup_reason:reason.trim()} : {trade_plate_number:normalizeTradePlate(plate),trade_plate_disposition:disposition}
      const ok=await onSave(patch,reason.trim(),defer)
      if(!ok)setError('Could not save. Refresh the delivery and try again.')
    } catch {setError('Could not save. Refresh the delivery and try again.')}
    finally {setBusy(false)}
  }
  return <section className="section">
    {allowFollowup && <><p>Only mark Delivered when the customer handoff actually happened. This does not confirm paperwork, payment or trade return tasks.</p>
      <label className="fld"><span>Reason for office status correction (required)</span><textarea value={reason} maxLength={500} disabled={busy} onChange={e=>setReason(e.target.value)} /></label></>}
    <label className="fld"><span>Old vehicle plate number</span><input value={plate} disabled={busy} maxLength={20} autoComplete="off" onChange={e=>setPlate(e.target.value.toUpperCase())} /></label>
    <label className="fld"><span>What happened to the plates?</span><select value={disposition} disabled={busy} onChange={e=>setDisposition(e.target.value)}>
      <option value="">Choose one</option><option value="mvc_pending">LFG kept plates for MVC return</option><option value="client">Plates given back to client</option>
    </select></label>
    {error && <p role="alert" className="error-banner">{error}</p>}
    <div className="row">
      <button className="btn gold" disabled={busy} onClick={()=>save(false)}>{busy?'Saving…':allowFollowup?'Delivered — save plate details':'Save plate details'}</button>
      {allowFollowup && <button className="btn ghost" disabled={busy} onClick={()=>save(true)}>Delivered — flag missing plate</button>}
      <button className="btn ghost" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
    {allowFollowup && <p className="meta">Flagging missing details creates a separate office follow-up. It does not record plate custody or mark plates returned.</p>}
  </section>
}
