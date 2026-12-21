import './DriverMobile.css'
import DriverPractice from '../components/DriverPractice'
import DriverTutorial from '../components/DriverTutorial'
import { normalizeTradePlate, tradePlateError } from '../lib/tradePlates.js'
import { requiresCod } from '../lib/cod'
import { markReportedDelivery } from '../lib/issueStatus.js'
import { driverVisibleNotes } from '../lib/customerPhoto'
import DriverDealDetails, { dealMoney } from '../components/DriverDealDetails'
import DeliveryPhotos from '../components/DeliveryPhotos'
import { driverData, driverRequest } from '../lib/driverData'
import { payrollSettlement } from '../lib/payroll'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../components/Toast'
import { ISSUE_TYPES, vehicleLabel, fmtTime, fmtClock, custWindow, printDeliveryPacket } from '../lib/helpers'
import StatusPill from '../components/StatusPill'
import Modal from '../components/Modal'
import SignaturePad from '../components/SignaturePad'
import Closeout from '../components/Closeout'
import { PhoneAlerts, DriverAcknowledgment } from '../components/PushAlerts'
import { phoneRequest } from '../lib/push'
import useRefresh from '../hooks/useRefresh'
import { DISPATCH_PHONE, dayLabel, directions, driverNames, nextAction, tradeDestination, dateGroup } from '../lib/workflow'

async function uploadPhoto(file, prefix) {
  if (!file) return null
  const path = `${prefix}/${Date.now()}-${file.name.replace(/[^\w.\-]/g, '_')}`
  const { error } = await supabase.storage.from('delivery-photos').upload(path, file, { upsert: true })
  if (error) { console.error(error); return null }
  const { data } = supabase.storage.from('delivery-photos').getPublicUrl(path)
  return data.publicUrl
}

export default function DriverPortal() {
  const { profile, userName, signOut, isAdmin, driverName } = useAuth()
  const db = isAdmin ? supabase : driverData
  const toast = useToast()
  const [rows, setRows] = useState([])
  const [alertPhone, setAlertPhone] = useState(null)
  const [pushJobs, setPushJobs] = useState([])
  async function loadPushJobs() { if (alertPhone) { try { const result = await phoneRequest('jobs'); setPushJobs(result.jobs) } catch { /* Normal deliveries remain usable when alerts cannot refresh. */ } } }
  useRefresh(loadPushJobs)
  useEffect(() => { loadPushJobs() }, [alertPhone])
  const linkedDelivery = new URLSearchParams(window.location.search).get('delivery')
  useEffect(() => { if (linkedDelivery && rows.length) document.getElementById('delivery-' + linkedDelivery)?.scrollIntoView({ block: 'center' }) }, [linkedDelivery, rows.length])
  const [drivers, setDrivers] = useState([])
  const [pick, setPick] = useState(() => localStorage.getItem('lfg-driver-name') || 'all')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [statusError, setStatusError] = useState(null)
  const actor = isAdmin ? (pick !== 'all' && pick !== '__un__' ? pick : null) : driverName
  useEffect(() => { localStorage.setItem('lfg-driver-name', pick) }, [pick])
  const [deliverFor, setDeliverFor] = useState(null)
  const [issueFor, setIssueFor] = useState(null)

  async function load() {
    const { data, error } = await db.from('deliveries')
      .select('*').or('archived.eq.false,closeout_required.eq.true')
      .order('delivery_date', { ascending: true })
    if (error) { setLoadError('Could not load deliveries. Check your connection or contact Jess.'); setLoading(false); return }
    setLoadError(''); setLoading(false); setRows(data || [])
    const { data: drv } = await db.from('drivers_roster').select('*').order('name')
    setDrivers(drv || [])
  }
  useRefresh(load)

  // This driver's own pay total for the current Sat–Fri week
  const [payInfo, setPayInfo] = useState(null)
  useEffect(() => {
    const realName = actor
    if (!realName) { setPayInfo(null); return }
    let current = true
    ;(async () => {
      const {data:r,error}=isAdmin ? await supabase.rpc('driver_payroll',{payload:{driver_name:realName,week_offset:0}}) : await driverRequest({action:'payroll'})
      if(!current) return
      if(error || !r){setPayInfo(null);return}
      const payment=payrollSettlement(r.payment,r.total,r.count)
      setPayInfo({driver:realName,total:Number(r.total),count:r.count,extras:r.extras || [],paid:payment.settled,changed:payment.changed,balance:payment.balance,label:r.label})
    })()
    return () => { current=false }
  }, [actor, isAdmin, rows])

  async function logActivity(deliveryId, action) {
    await db.from('activity_log').insert({ delivery_id: deliveryId, user_id: profile.id, user_name: actor || userName, action })
  }

  const STATUS_LABEL = { assigned: 'Assigned', at_dealer: 'At Dealer', en_route: 'En Route', delivered: 'Delivered', issue: 'Issue' }

  async function setStatus(d, status, stampField) {
    setStatusError(null)
    if (!actor) { setStatusError({id:d.id,message:'Choose your name in the Driver menu above, then tap again.'}); return }
    if (!driverNames(d).includes(actor)) { setStatusError({id:d.id,message:'Choose one of the drivers assigned to this delivery.'}); return }
    if (busyId) return
    const label = STATUS_LABEL[status] || status
    const patch = { status }
    if (stampField) patch[stampField] = new Date().toISOString()
    setBusyId(d.id)
    try {
      const { data, error } = await db.from('deliveries').update(patch)
        .eq('id', d.id).eq('status', d.status).select('*').single()
      if (error || !data) throw new Error(error?.message || 'Delivery changed. Refresh and try again.')
      // Reflect the confirmed save before any secondary activity-log request.
      setRows(current => current.map(row => row.id === d.id ? data : row))
      toast(label + ' saved')
      void logActivity(d.id, `marked ${d.customer_name} — ${label}`).catch(() => {})
    } catch (error) {
      setStatusError({id:d.id,message:'Could not save ' + label + ': ' + error.message + '. Tap again to retry.'})
    } finally { setBusyId(null) }
  }



  return (
    <div className="app driver-mobile">
      <div className="topbar">
        <div className="brand"><span className="mark">L</span> LFG <span className="gold">AUTO</span></div>
        <div className="row" style={{ alignItems: 'center', gap: 12 }}>
          <span className="who">{userName}</span>
          <button className="btn ghost sm" onClick={signOut}>Sign Out</button>
        </div>
      </div>

      <div className="content">
        <nav className="run-tabs" aria-label="Driver navigation">
          <a href="/driver" aria-current="page">Deliveries</a>
          <a href={isAdmin && actor ? `/driver/payroll?driver=${encodeURIComponent(actor)}` : "/driver/payroll"}>Payroll</a>
          <DriverTutorial />
          <DriverPractice />
          {isAdmin && <a href="/">Dispatch</a>}
        </nav>
        <div className="run-title"><h1>{actor ? 'Your day, '+actor : 'Deliveries'}</h1><a href={`tel:${DISPATCH_PHONE}`}>Call Jess</a></div>
                {isAdmin && <label className="fld driver-picker"><span>Driver</span><select value={pick} onChange={e => setPick(e.target.value)}><option value="all">All drivers · view only</option>{drivers.map(dr => <option key={dr.id} value={dr.name}>{dr.name}</option>)}<option value="__un__">Unassigned · view only</option></select></label>}
        {isAdmin && !actor && <p className="meta">View only · Select a driver to update a job.</p>}
        {!isAdmin && <p className="meta">Use controls only while parked.</p>}
                {payInfo && payInfo.driver===actor && <div className="earnings-bar"><div><strong>${payInfo.total.toFixed(2)} this week</strong><p className="meta">{payInfo.count} deliveries{payInfo.extras?.length ? ' + '+payInfo.extras.length+' extra pay entries' : ''} · {payInfo.label}</p></div><span>{payInfo.paid ? 'Paid' : payInfo.changed ? (payInfo.balance > 0 ? `$${payInfo.balance.toFixed(2)} pending` : 'Pay adjustment under review') : 'Pending'}</span></div>}
                {payInfo?.driver===actor && payInfo?.extras?.length>0 && <details className="card"><summary>Extra pay this week</summary>{payInfo.extras.map((x,i)=><p key={i} className="meta">{x.work_date} · {x.category}{x.description?' — '+x.description:''} · ${Number(x.amount).toFixed(2)}</p>)}</details>}
        <details className="run-more run-alerts"><summary>{alertPhone?'Phone alerts · '+alertPhone:'Set up phone alerts'}</summary>
                  <PhoneAlerts fixedDriver={isAdmin ? null : driverName} drivers={drivers} onPhone={name => { setAlertPhone(name); isAdmin && linkedDelivery && setPick(name) }} />
        </details>
        {loading && <p role="status">Loading deliveries…</p>}
        {loadError && <div className="error-banner" role="alert">{loadError}<button className="btn ghost sm" onClick={load}>Retry</button></div>}
        {(() => {
          const shown = rows.filter(d => (d.is_ready || d.closeout_required) && (isAdmin ? ((d.id === linkedDelivery && !actor) || pick === 'all' || (pick === '__un__' ? !driverNames(d).length : driverNames(d).includes(pick))) : driverNames(d).includes(actor)))
          return <>{!loading && !loadError && !shown.length && <div className="empty-state">You’re all caught up. New live deliveries appear here automatically.</div>}
          {['Today', 'Overdue', 'Upcoming', 'Date needed', 'Finish your returns'].map(group => {
            const jobs = shown.filter(d => dateGroup(d) === group)
            if (!jobs.length) return null
            return <section key={group}><h2 className="section-title">{group} · {jobs.length}</h2><div className="driver-jobs">{jobs.map(d => <article id={"delivery-" + d.id} className="card driver-job" key={d.id}>
                            {actor && <DriverAcknowledgment job={pushJobs.find(j => j.delivery_id === d.id && j.revision === d.push_revision)} phone={alertPhone} onSaved={loadPushJobs} />}
              <div className="run-head"><div><span className="eyebrow">{dayLabel(d.delivery_date)}</span>
                <h3>{d.customer_name}</h3></div><StatusPill status={d.status} /></div>
              <p className="run-car">{vehicleLabel(d)}{d.color ? ' · '+d.color : ''}</p>
              {!d.delivered_at && <>
                <div className="run-stops">
                  <div><div><small>Dealer by {fmtClock(d.dealer_by_time)||'time TBD'}</small><strong>{d.dealership_name || 'Dealer needed'}</strong><span>{d.dealership_address || 'Pickup address needed'}</span></div>
                  {d.dealership_address && <a href={directions(d.dealership_address)} target="_blank" rel="noreferrer" aria-label="Navigate to dealer">Map ↗</a>}</div>
                  <div><div><small>Customer · {custWindow(d)||'Confirm with Jess'}</small><strong>{d.delivery_address || 'Address needed'}</strong></div>
                  {d.delivery_address && <a href={directions(d.delivery_address)} target="_blank" rel="noreferrer" aria-label="Navigate to customer">Map ↗</a>}</div>
                </div>
                {d.is_trade && <p className="run-note"><b>Trade / lease return · </b>{tradeDestination(d)} {d.trade_notes}</p>}
                {d.return_plan && <p className="run-note"><b>After this run · </b>{d.return_plan}</p>}
                              {driverVisibleNotes(d.admin_notes) && <div className="driver-note">{driverVisibleNotes(d.admin_notes)}</div>}
              </>}
              {!requiresCod(d) ? <div className="run-clear">No COD</div> : !d.delivered_at && <div className={'run-cod'+(d.cod_received?' collected':'')}>
                <strong>{d.cod_received?'COD collected':'Collect at handoff'} · {dealMoney(d.cod_amount)}</strong>
                {!d.cod_received && <span>{d.cod_type || 'Confirm method'} · Payable to {d.cod_made_out_to || 'Confirm with Jess'}</span>}
              </div>}
              {!d.delivered_at && <div className="run-dock">
                              {statusError?.id === d.id && <p className="error-banner" role="alert">{statusError.message}</p>}
                <div className="run-caption">{d.customer_name} · {nextAction(d)}</div>
                {d.status === 'at_dealer' && <p className="run-caption">Check Vehicle, VIN &amp; paperwork for contacts and VIN. When cleared, send your ETA in the customer group chat while parked.</p>}
                              {d.status === 'assigned' && <button disabled={!actor || !!busyId} className="btn gold xl" onClick={() => setStatus(d, 'at_dealer', 'at_dealer_at')}>{busyId === d.id ? 'Saving arrival…' : 'I’m at the dealer →'}</button>}
                              {d.status === 'at_dealer' && <button disabled={!actor || !!busyId} className="btn gold xl" onClick={() => { if (!actor) { setStatusError({id:d.id,message:'Choose your name in the Driver menu above, then tap again.'}); return } if (confirm('Confirm the app VIN matches the car, the walkaround is clear, applicable paperwork and keys are collected, and you sent the ETA in the customer group chat while parked.')) setStatus(d, 'en_route', 'en_route_at') }}>{busyId === d.id ? 'Saving departure…' : 'Vehicle checked · En route →'}</button>}
                              {d.status === 'en_route' && <button disabled={!actor} className="btn gold xl" onClick={() => setDeliverFor(d)}>Complete customer handoff →</button>}
              </div>}

              <div className="run-tools">
                {d.customer_phone ? <a className="btn ghost" href={`tel:${d.customer_phone.replace(/[^+0-9]/g,'')}`}>Call customer</a> : <span className="meta">No customer phone</span>}
                <a className="btn ghost" href={`tel:${DISPATCH_PHONE}`}>Call Jess</a>
                <button disabled={!actor} className="btn danger" onClick={()=>setIssueFor(d)}>Report issue</button>
              </div>
                            {d.delivered_at && <Closeout delivery={d} readOnly={!actor} actor={actor} onSaved={load} />}
              <details className="run-more">
                <summary>Vehicle, VIN &amp; paperwork</summary>
                <p className="meta">Drivers: {driverNames(d).join(' & ') || 'Unassigned'}<br/>Customer phone: {d.customer_phone || 'Not provided'}</p>
                              <DriverDealDetails delivery={d} />
                <button className="btn ghost" onClick={()=>printDeliveryPacket(d)}>Checklist PDF</button>
              </details>
                            <DeliveryPhotos delivery={d} />

            </article>)}</div></section>
          })}</>
        })()}

      </div>

      {deliverFor && <DeliverModal d={deliverFor} onClose={() => setDeliverFor(null)}
        onDone={async (patch) => {
          const { error, data } = await db.from('deliveries').update({
            ...patch, status: 'delivered', delivered_at: new Date().toISOString(), archived: true, closeout_required: true, completed_by_name: actor,
          }).eq('id', deliverFor.id).eq('status', 'en_route').select('id').single()
          if (error || !data) { toast('Handoff was not saved: ' + (error?.message || 'Delivery changed. Refresh and try again.')); return false }
          await logActivity(deliverFor.id, `completed ${deliverFor.customer_name}'s delivery`)
          toast('Customer handoff saved. Return tasks stay open.'); setDeliverFor(null); load(); return true
        }} />}

      {issueFor && <IssueModal d={issueFor} onClose={() => setIssueFor(null)}
        onDone={async ({ type, note, photo_url }) => {
          const { error: issueError } = await db.from('issues').insert({ delivery_id: issueFor.id, type, note, photo_url, created_by: profile.id, created_by_name: actor || userName })
          if (issueError) { toast('Issue could not be saved'); return }
          const job = issueFor
          const marked = await markReportedDelivery(db, job)
          if (marked.ok && marked.delivery) setRows(current => current.map(row => row.id === job.id ? marked.delivery : row))
          if (marked.ok) {
            toast('Issue reported')
          } else {
            const message = 'Your issue report was saved, but the delivery status could not be confirmed. Do not submit it again. Call Jess before leaving.'
            setStatusError({ id: job.id, message })
            toast(message)
          }
          setIssueFor(null)
          void logActivity(job.id, `reported an issue on ${job.customer_name}: ${type}`).catch(() => {})
          void load()
        }} />}
    </div>
  )
}

export function DeliverModal({ d, onClose, onDone }) {
  const toast = useToast()
  const KEY = `lfg_deliver_draft_${d.id}`
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } })()

  const [phase, setPhase] = useState(0)
  const [codReceived, setCodReceived] = useState(!!d.cod_received || (saved.codAmount === d.cod_amount && !!saved.codReceived))
  const [codException, setCodException] = useState(saved.codException || '')
  const [tradeReceived, setTradeReceived] = useState(saved.tradeReceived ?? !!d.trade_picked_up_at)
  const [plate, setPlate] = useState(d.trade_plate_number || '')
  const [plateDisposition, setPlateDisposition] = useState(d.trade_plate_disposition === 'mvc_returned' ? 'mvc_pending' : d.trade_plate_disposition || '')
  const [plateError, setPlateError] = useState('')
  const [sig, setSig] = useState(saved.sig || null)
  const [ok, setOk] = useState(saved.ok || false)
  const [notes, setNotes] = useState(saved.notes || '')
  const [tasks, setTasks] = useState(saved.tasks || { bt: false, box: false, app: false, review: false })
  const [eContract, setEContract] = useState(saved.eContract || false)
  const [refusedPic, setRefusedPic] = useState((saved.refusedPic ?? !!d.client_photo_refused) && !(saved.pendingPic ?? d.client_photo_pending))
  const [pendingPic, setPendingPic] = useState(saved.pendingPic ?? !!d.client_photo_pending)
  // each photo keeps a File (just-picked) AND a url (once uploaded). Either counts as "have it".
  const [clientFile, setClientFile] = useState(null)
  const [clientUrl, setClientUrl] = useState(saved.clientUrl || null)
  const [contractFile, setContractFile] = useState(null)
  const [contractUrl, setContractUrl] = useState(saved.contractUrl || null)
  const [tradeFile, setTradeFile] = useState(null)
  const [tradeUrl, setTradeUrl] = useState(saved.tradeUrl || null)
  const [extraFiles, setExtraFiles] = useState([])
  const [extraUrls, setExtraUrls] = useState(saved.extraUrls || [])
  const [uploading, setUploading] = useState(0)
  const [busy, setBusy] = useState(false)

  // Auto-save the parts we safely can (urls + fields) so a reload doesn't wipe progress.
  useEffect(() => {
    const draft = { codAmount:d.cod_amount, codReceived, codException, tradeReceived, sig, ok, notes, tasks, eContract, refusedPic, pendingPic, clientUrl, contractUrl, tradeUrl, extraUrls }
    try { localStorage.setItem(KEY, JSON.stringify(draft)) } catch {}
  }, [codReceived, codException, tradeReceived, sig, ok, notes, tasks, eContract, refusedPic, pendingPic, clientUrl, contractUrl, tradeUrl, extraUrls])

  const tog = (k) => () => setTasks(p => ({ ...p, [k]: !p[k] }))

  // Pick = remember the file right away (so it counts), then upload in the background.
  function pick(file, folder, setFile, setUrl) {
    if (!file) return
    setFile(file)
    setUrl(null)
    setUploading(n => n + 1)
    uploadPhoto(file, folder).then(url => { setUploading(n => n - 1); if (url) setUrl(url) })
      .catch(() => setUploading(n => n - 1))
  }
  function pickExtra(files) {
    if (!files.length) return
    setExtraFiles(prev => [...prev, ...files])
    setUploading(n => n + 1)
    ;(async () => {
      const urls = []
      for (const f of files) {
        try { const u = await uploadPhoto(f, 'extra'); if (u) urls.push(u) } catch {}
      }
      setUploading(n => n - 1)
      if (urls.length !== files.length) toast('Some additional photos failed. Please select the missing photos again.')
      setExtraFiles([])
      setExtraUrls(prev => [...prev, ...urls])
    })()
  }

  // Make sure we end up with a real url: use the uploaded one, else upload the file now.
  async function ensure(url, file, folder) {
    if (url) return url
    if (file) { try { return await uploadPhoto(file, folder) } catch { return null } }
    return null
  }

  function checkPlate() {
    const message = tradePlateError(d.is_trade, plate, plateDisposition)
    setPlateError(message)
    if (message) { setPhase(0); return false }
    return true
  }
  function goToPhase(next) {
    if (next > 0 && !checkPlate()) return
    setPhase(next)
  }

  async function submit() {
    if (!checkPlate()) return
    if (uploading) { toast('Wait for photo uploads to finish'); return }
    if (requiresCod(d) && !codReceived && !codException.trim()) { toast('Confirm COD collected or explain the payment issue'); return }
    if (d.is_trade && !tradeReceived) { toast('Confirm trade received or report an issue to Jess'); return }
    if (!sig) { toast('Driver signature required'); return }
    if (!ok) { toast('Confirm acceptable condition'); return }
    if (!clientFile && !clientUrl && !refusedPic && !pendingPic) { toast('Add a client photo, or select refused / customer will send their own photo'); return }
    if (!contractFile && !contractUrl && !eContract) { toast('Contract photo required (or mark E-Contract)'); return }
    if (d.is_trade && !tradeFile && !tradeUrl) { toast('Trade / lease return photo required'); return }
    setBusy(true)
    const client_photo_url = (refusedPic || pendingPic) ? null : await ensure(clientUrl, clientFile, 'client')
    const contract_photo_url = eContract ? null : await ensure(contractUrl, contractFile, 'contract')
    const trade_photo_url = d.is_trade ? await ensure(tradeUrl, tradeFile, 'trade') : null
    // extras: keep any already uploaded, plus upload any files not yet uploaded
    const already = extraUrls.length
    const extra_photos = [...extraUrls]
    for (let i = already; i < extraFiles.length; i++) { const u = await ensure(null, extraFiles[i], 'extra'); if (u) extra_photos.push(u) }
    if (!client_photo_url && !refusedPic && !pendingPic) { setBusy(false); toast('Client photo did not upload - retry'); return }
    if (!contract_photo_url && !eContract) { setBusy(false); toast('Contract photo did not upload - retry'); return }
    if (d.is_trade && !trade_photo_url) { setBusy(false); toast('Trade photo did not upload - retry'); return }
    const success = await onDone({
      cod_received: codReceived, cod_exception: codReceived ? null : codException.trim() || null,
      ...(d.is_trade ? { trade_plate_number: normalizeTradePlate(plate), trade_plate_disposition: d.trade_plate_disposition === 'mvc_returned' ? 'mvc_returned' : plateDisposition } : {}),
      trade_picked_up_at: d.is_trade ? d.trade_picked_up_at || new Date().toISOString() : null,
      driver_signature: sig, delivered_condition_ok: true,
      driver_notes: notes || null,
      client_photo_url, contract_photo_url, trade_photo_url,
      extra_photos,
      task_bluetooth: tasks.bt, task_lfg_box: tasks.box, task_app: tasks.app, task_review: tasks.review,
      task_photo_client: !!client_photo_url, task_photo_contract: !!contract_photo_url,
      e_contract: eContract, client_photo_refused: refusedPic, client_photo_pending: pendingPic,
    })
    if (success) { try { localStorage.removeItem(KEY) } catch {} }
    setBusy(false)
  }

  const photoRow = (label, file, url, onFile) => (
    <label className="fld"><span>{label}{url ? ' - uploaded' : file ? ' - selected' : ''}</span>
      <input type="file" accept="image/*" disabled={uploading > 0 || busy} onChange={e => onFile(e.target.files[0])} />
      {url && <a href={url} target="_blank" rel="noreferrer" className="meta" style={{ color: '#9bd' }}>view photo</a>}
    </label>
  )

  const extraCount = Math.max(extraFiles.length, extraUrls.length)

  return (
    <Modal title="Complete Delivery" onClose={onClose}>
      <div className="sub">{d.customer_name} - {vehicleLabel(d)}</div>
      <div className="handoff-tabs">{['Handoff', 'Photos', 'Sign off'].map((label, i) => <button key={label} className={'btn sm ' + (phase === i ? 'gold' : 'ghost')} onClick={() => goToPhase(i)}>{i + 1}. {label}</button>)}</div>
      <div hidden={phase !== 2}>
      <label className="fld"><span>Driver Signature</span></label>
      {phase === 2 && <SignaturePad initialValue={sig} onChange={setSig} />}
      {sig && <div className="meta" style={{ color: '#7bd88f', marginTop: -4 }}>Signature saved (sign again only if you need to redo it)</div>}
      </div><div hidden={phase !== 0}>
      <label className="check" style={{ margin: '14px 0' }}>
        <input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} /> Delivered in acceptable condition
      </label>
      {!requiresCod(d) && <p className="driver-note">No COD</p>}
      {requiresCod(d) && <div className="payment-callout"><strong>{codReceived ? "COD collected" : "Collect"} {dealMoney(d.cod_amount)} · {d.cod_type || 'Payment method not provided'}</strong>{!codReceived && <p>Payable to {d.cod_made_out_to || 'Not provided'}</p>}<label className="check"><input type="checkbox" disabled={!!d.cod_received} checked={codReceived} onChange={e => setCodReceived(e.target.checked)} />COD collected</label>{!codReceived && <label className="fld"><span>Payment issue (if not collected)</span><textarea value={codException} onChange={e => setCodException(e.target.value)} /></label>}</div>}
      {d.is_trade && <label className="check"><input type="checkbox" checked={tradeReceived} onChange={e => setTradeReceived(e.target.checked)} />Trade vehicle and keys received</label>}
      {d.is_trade && <div className="payment-callout">
        <strong>Trade / lease-return plates</strong>
        <label className="fld"><span>Plate number (required)</span>
          <input value={plate} disabled={busy || d.trade_plate_disposition === 'mvc_returned'} required autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={20} aria-invalid={!!plateError} onChange={e => {setPlate(e.target.value.toUpperCase()); setPlateError('')}} />
        </label>
        {d.trade_plate_disposition === 'mvc_returned' ? <p className="meta">Already returned to MVC.</p> :
        <label className="fld"><span>What happened to the plates?</span>
          <select value={plateDisposition} disabled={busy} required onChange={e => {setPlateDisposition(e.target.value); setPlateError('')}}>
            <option value="">Choose one</option>
            <option value="mvc_pending">LFG kept plates for MVC return</option>
            <option value="client">Plates given back to client</option>
          </select>
        </label>}
        {plateError && <p role="alert" className="driver-note">{plateError}</p>}
      </div>}
      <div className="section-title">Delivery Tasks</div>
      <label className="check"><input type="checkbox" checked={tasks.bt} onChange={tog('bt')} /> Set up Bluetooth</label>
      <label className="check"><input type="checkbox" checked={tasks.box} onChange={tog('box')} /> Gave LFG Box</label>
      <label className="check"><input type="checkbox" checked={tasks.app} onChange={tog('app')} /> Installed Vehicle App</label>
      <label className="check"><input type="checkbox" checked={tasks.review} onChange={tog('review')} /> Asked for Review</label>
      <div style={{ height: 10 }} />
      </div><div hidden={phase !== 1}>
      <label className="check"><input type="checkbox" checked={eContract} onChange={e => setEContract(e.target.checked)} /> E-Contract (no paper contract to photo)</label>
      <label className="check"><input type="checkbox" checked={refusedPic} onChange={e => {setRefusedPic(e.target.checked); if(e.target.checked) setPendingPic(false)}} /> Customer refused photo</label>
      <label className="check"><input type="checkbox" checked={pendingPic} onChange={e => {setPendingPic(e.target.checked); if(e.target.checked) setRefusedPic(false)}} /> Customer will take their own photo and send it to us</label>
      {pendingPic && <p className="meta">For example, it is too dark outside. You can complete delivery; the customer photo will remain pending.</p>}
      <div style={{ height: 10 }} />
      {!refusedPic && !pendingPic && photoRow('Client Photo (required)', clientFile, clientUrl, f => pick(f, 'client', setClientFile, setClientUrl))}
      {!eContract && photoRow('Contract Photo (required)', contractFile, contractUrl, f => pick(f, 'contract', setContractFile, setContractUrl))}
      {d.is_trade && photoRow('Trade / Lease Return Photo (required)', tradeFile, tradeUrl, f => pick(f, 'trade', setTradeFile, setTradeUrl))}
      <label className="fld"><span>Additional Photos (optional - pick any from your phone){extraCount ? ` - ${extraCount} added` : ''}</span>
        <input type="file" accept="image/*" multiple disabled={uploading > 0 || busy} onChange={e => pickExtra([...e.target.files])} /></label>
      </div><div hidden={phase !== 2}>
      <label className="fld"><span>Notes (optional)</span><textarea value={notes} onChange={e => setNotes(e.target.value)} /></label>
      <button className="btn green xl" onClick={submit} disabled={busy || uploading > 0}>
        {busy ? 'Saving...' : uploading > 0 ? 'Confirm Delivered (photos finishing...)' : 'Confirm Delivered'}
      </button>
      </div>
      {phase < 2 && <button className="btn gold" onClick={() => goToPhase(phase + 1)}>Continue →</button>}
      <div style={{ marginTop: 12, padding: 10, borderRadius: 8, background: 'rgba(201,162,39,.12)', border: '1px solid #5a4a17', color: '#e8d9a8', fontSize: 13, textAlign: 'center', fontWeight: 700 }}>
        MUST COMPLETE IN FULL TO HAVE THIS DELIVERY ADDED TO THE TIMESHEET
      </div>
      <div className="meta" style={{ textAlign: 'center', marginTop: 8 }}>Your checklist progress saves automatically.{d.is_trade ? ' For privacy, re-enter the plate if you close this screen before saving.' : ''}</div>
    </Modal>
  )
}
function IssueModal({ d, onClose, onDone }) {
  const toast = useToast()
  const [type, setType] = useState(ISSUE_TYPES[0])
  const [note, setNote] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit() {
    if (!note.trim()) { toast('A note is required'); return }
    setBusy(true)
    const photo_url = await uploadPhoto(file, 'issue')
    await onDone({ type, note, photo_url })
    setBusy(false)
  }

  return (
    <Modal title="Report an Issue" onClose={onClose}>
      <div className="sub">{d.customer_name} · {vehicleLabel(d)}</div>
      <label className="fld"><span>Issue Type</span>
        <select value={type} onChange={e => setType(e.target.value)}>{ISSUE_TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
      <label className="fld"><span>What happened? (required)</span><textarea value={note} onChange={e => setNote(e.target.value)} /></label>
      <label className="fld"><span>Photo (optional)</span><input type="file" accept="image/*" onChange={e => setFile(e.target.files[0])} /></label>
      <button className="btn danger xl" onClick={submit} disabled={busy}>{busy ? 'Sending…' : 'Submit Issue'}</button>
    </Modal>
  )
}


