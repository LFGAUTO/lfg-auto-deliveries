import { useState, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useToast } from './Toast'
import Modal from './Modal'
import SavedChoice from './SavedChoice'
import { compileDeliveryChoices, loadDeliveryChoices, selectDealer, uniqueChoices, choiceKey } from '../lib/deliveryChoices'

const EMPTY = {
  status: 'assigned', dealership_address: '', return_plan: '', paperwork_status: 'pending',
  customer_name: '', customer_phone: '', delivery_address: '',
  delivery_date: '', delivery_time: '', driver1_name: '', driver2_name: '',
  dealer_by_time: '', cust_window_start: '', cust_window_end: '', cust_window_text: '',
  dealership_name: '', dealership_contact: '', dealership_phone: '', lfg_broker_contact: '',
  vin: '', vyear: '', make: '', model: '', color: '',
  monthly_payment: '', miles_per_year: '', contract_type: '',
  is_trade: false, trade_kind: 'trade', trade_year: '', trade_make: '', trade_model: '', trade_vin: '', trade_notes: '',
  trade_destination: 'office', trade_return_dealer: '',
  cod_required: false, cod_amount: '', cod_made_out_to: 'Dealer', cod_type: 'Check', cod_received: false,
  pay_amount: 100, pay_exclude: false, pay_adjust: 0, pay_adjust_note: '',
  odometer: '', fuel_level: '', damage_noted: false, damage_notes: '',
  task_bluetooth: false, task_app: false, task_photo_client: false, task_photo_contract: false,
  admin_notes: '', driver_notes: '',
}

export default function DeliveryForm({ existing, drivers, onClose, onSaved }) {
  const { profile, userName } = useAuth()
  const toast = useToast()
  const [f, setF] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [d1Other, setD1Other] = useState(false)
  const [d2Other, setD2Other] = useState(false)
  const initializedDelivery = useRef(undefined)
  const [choices, setChoices] = useState(() => compileDeliveryChoices([]))
  const [choiceError, setChoiceError] = useState('')
  const [choicesLoading, setChoicesLoading] = useState(true)
  useEffect(() => {
    let active = true
    loadDeliveryChoices(supabase).then(data => { if (active) setChoices(data) })
      .catch(() => { if (active) setChoiceError('Saved choices could not load. You can still type entries and save the delivery.') })
      .finally(() => { if (active) setChoicesLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    // Polling and window focus refresh the roster with a new array. Initialize
    // once per delivery, never overwrite an open draft on background refresh.
    const deliveryId = existing?.id ?? null
    if (initializedDelivery.current === deliveryId) return
    initializedDelivery.current = deliveryId
    if (existing) {
      const merged = { ...EMPTY, ...existing }
      // Only normalize the fields this form edits; never touch DB-managed
      // timestamp columns (leaving them as-is keeps them out of our save payload).
      Object.keys(EMPTY).forEach(k => { if (merged[k] === null || merged[k] === undefined) merged[k] = EMPTY[k] })
      setF(merged)
      const names = drivers.map(d => d.name)
      setD1Other(!!merged.driver1_name && !names.includes(merged.driver1_name))
      setD2Other(!!merged.driver2_name && !names.includes(merged.driver2_name))
    } else {
      setF({ ...EMPTY })
      setD1Other(false)
      setD2Other(false)
    }
  }, [existing, drivers])

  const set = (k) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value
    setF(prev => ({ ...prev, [k]: v }))
  }

  async function save() {
    if (busy) return
    if (!f.customer_name.trim()) { toast('Customer name is required'); return }
    if (!existing?.archived && d1Other && !f.driver1_name.trim()) { toast('Type the Driver 1 name'); return }
    if (!existing?.archived && d2Other && !f.driver2_name.trim()) { toast('Type the Driver 2 name'); return }
    if (!existing?.archived && f.driver1_name && f.driver1_name === f.driver2_name) { toast('Choose two different drivers'); return }
    if (f.cust_window_start && f.cust_window_end && f.cust_window_end < f.cust_window_start) { toast('Delivery window ends before it starts'); return }
    setBusy(true)

    // Turn any blank into a real null. Critical for date/time/timestamp columns —
    // Postgres rejects "" for those, which was the "invalid input syntax for type
    // timestamp with time zone" error on Edit > Save.
    const clean = (v) => (typeof v === 'string' && v.trim() === '' ? null : v)

    // Only the fields this form actually edits. We deliberately DO NOT send the
    // status-timestamp columns (assigned_at, at_dealer_at, en_route_at,
    // delivered_at, trade_picked_up_at, created_at) — those are managed by the
    // status workflow, not by editing a delivery.
    const payload = {
      dealership_address: clean(f.dealership_address), return_plan: clean(f.return_plan),
      paperwork_status: f.paperwork_status,
      ...(!existing ? { status: 'assigned' } : {}),
      customer_name: f.customer_name.trim(),
      customer_phone: clean(f.customer_phone),
      delivery_address: clean(f.delivery_address),
      delivery_date: clean(f.delivery_date),
      delivery_time: clean(f.delivery_time),
      dealer_by_time: clean(f.dealer_by_time),
      cust_window_start: clean(f.cust_window_start),
      cust_window_end: clean(f.cust_window_end),
      cust_window_text: clean(f.cust_window_text),
      driver1_name: f.driver1_name.trim() || null,
      driver2_name: f.driver2_name.trim() || null,
      dealership_name: clean(f.dealership_name),
      dealership_contact: clean(f.dealership_contact),
      dealership_phone: clean(f.dealership_phone),
      lfg_broker_contact: f.lfg_broker_contact.trim() || null,
      vin: clean(f.vin),
      vyear: clean(f.vyear),
      make: clean(f.make),
      model: clean(f.model),
      color: clean(f.color),
      monthly_payment: clean(f.monthly_payment),
      miles_per_year: clean(f.miles_per_year),
      contract_type: clean(f.contract_type),
      is_trade: f.is_trade,
      trade_kind: f.trade_kind,
      trade_year: clean(f.trade_year),
      trade_make: clean(f.trade_make),
      trade_model: clean(f.trade_model),
      trade_vin: clean(f.trade_vin),
      trade_notes: clean(f.trade_notes),
      trade_destination: f.trade_destination,
      trade_return_dealer: clean(f.trade_return_dealer),
      cod_required: f.cod_required,
      cod_amount: clean(f.cod_amount),
      cod_made_out_to: f.cod_made_out_to,
      cod_type: f.cod_type,
      cod_received: f.cod_received,
      pay_amount: f.pay_amount === '' || f.pay_amount == null ? 100 : Number(f.pay_amount),
      pay_exclude: f.pay_exclude,
      pay_adjust: f.pay_adjust === '' || f.pay_adjust == null ? 0 : Number(f.pay_adjust),
      pay_adjust_note: clean(f.pay_adjust_note),
      admin_notes: clean(f.admin_notes),
    }

    // Archived pay and drivers use their dedicated, reason-required editors.
    if (existing?.archived) {
      for (const key of ['driver1_name','driver2_name','pay_amount','pay_adjust','pay_adjust_note','pay_exclude']) delete payload[key]
    }

    let res
    if (existing) {
      payload.updated_at = new Date().toISOString()
      res = await supabase.from('deliveries').update(payload).eq('id', existing.id).select().single()
    } else {
      res = await supabase.from('deliveries').insert({ ...payload, created_by: profile.id }).select().single()
    }
    setBusy(false)
    if (res.error) { toast("Couldn't save — please check the fields and try again."); return }

    await supabase.from('activity_log').insert({
      delivery_id: res.data.id, user_id: profile.id, user_name: userName,
      action: existing ? `edited ${f.customer_name}'s delivery` : `created the delivery for ${f.customer_name}`,
    })
    toast(existing ? 'Delivery updated' : 'Delivery created')
    onSaved?.()
    onClose()
  }

  // NOTE: these are plain helper FUNCTIONS that are CALLED ( {field(...)} ),
  // not components used as <Field/>. That keeps each input mounted while you
  // type, so focus is never lost. Do not convert these back to <Components/>.
  const section = (text) => <div className="section-title">{text}</div>
  const field = (k, label, type = 'text', extra = {}) => (
    <label className="fld"><span>{label}</span>
      <input type={type} value={f[k]} onChange={set(k)} {...extra} /></label>
  )
  const choice = (k, label, options, extra = {}) => <SavedChoice key={k} label={label} value={f[k]} options={options} {...extra}
    onChange={value => setF(prev => ({ ...prev, [k]: value }))} />
  const dealerRows = choices.dealer(f.dealership_name)?.rows || []
  const makes = uniqueChoices([...choices.values('make'), ...choices.values('trade_make')])
  const models = make => uniqueChoices([...choices.values('model', r => choiceKey(r.make) === choiceKey(make)), ...choices.values('trade_model', r => choiceKey(r.trade_make) === choiceKey(make))])
  const years = uniqueChoices([...Array.from({length: 20}, (_, i) => String(new Date().getFullYear() + 1 - i)), ...choices.values('vyear'), ...choices.values('trade_year')])
  const area = (k, label) => (
    <label className="fld"><span>{label}</span>
      <textarea value={f[k]} onChange={set(k)} /></label>
  )

  return (
    <Modal wide title={existing ? 'Edit Delivery' : 'New Delivery'} onClose={onClose}>
      <p className="meta">{choicesLoading ? 'Loading saved choices…' : 'Choose a saved value, or select “+ Type a new value…” to enter something new. New entries are remembered when you save the delivery.'}</p>
      {choiceError && <p className="error-banner" role="alert">{choiceError}</p>}
      {section('Deal & Customer')}
      {field('customer_name', 'Customer Name')}
      <div className="fg2">
        {field('customer_phone', 'Customer Phone', 'tel')}
        {!existing?.archived && <label className="fld"><span>Driver 1</span>
          <select value={d1Other ? '__other__' : f.driver1_name}
            onChange={e => {
              const v = e.target.value
              if (v === '__other__') { setD1Other(true); setF(p => ({ ...p, driver1_name: '' })) }
              else { setD1Other(false); setF(p => ({ ...p, driver1_name: v })) }
            }}>
            <option value="">— Unassigned —</option>
            {drivers.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
            <option value="__other__">Other (write in name)</option>
          </select></label>}
      </div>
      {!existing?.archived && <>
      {d1Other && field('driver1_name', 'Driver 1 Name (write in)', 'text', { placeholder: 'Type driver name' })}
      <label className="fld"><span>Driver 2 (optional)</span>
        <select value={d2Other ? '__other__' : f.driver2_name}
          onChange={e => {
            const v = e.target.value
            if (v === '__other__') { setD2Other(true); setF(p => ({ ...p, driver2_name: '' })) }
            else { setD2Other(false); setF(p => ({ ...p, driver2_name: v })) }
          }}>
          <option value="">— None —</option>
          {drivers.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
          <option value="__other__">Other (write in name)</option>
        </select></label>
      {d2Other && field('driver2_name', 'Driver 2 Name (write in)', 'text', { placeholder: 'Type driver name' })}
      </>}
      {field('delivery_address', 'Delivery Address')}
      <div className="fg2">
        {field('delivery_date', 'Delivery Date', 'date')}
        {field('dealer_by_time', 'Be At Dealer By', 'time')}
      </div>

      {section('Customer Delivery Window')}
      <div className="fg2">
        {field('cust_window_start', 'Window Start', 'time')}
        {field('cust_window_end', 'Window End', 'time')}
      </div>
      {choice('cust_window_text', 'Or type it (if no exact window)', choices.values('cust_window_text'), { placeholder: 'e.g. early afternoon' })}

      {choice('return_plan', 'After this run / ride home', choices.values('return_plan'), { placeholder: 'e.g. Next pickup at Bridgewater, then Uber home' })}
      {section('New Vehicle')}
      <div className="fg2">
        <SavedChoice label="Dealership Name" value={f.dealership_name} options={choices.dealers.map(d => d.name)} onChange={name => setF(prev => selectDealer(prev, name, choices))} />
        {choice('dealership_contact', 'Dealership Contact', dealerRows.map(r => r.dealership_contact))}
      </div>
      {choice('dealership_address', 'Dealer pickup address', dealerRows.map(r => r.dealership_address), { placeholder: 'Full address for driver navigation' })}
      <div className="fg2">
        {choice('dealership_phone', 'Dealer salesperson / phone', choices.values('dealership_phone'))}
        {field('vin', 'VIN')}
      </div>
      <label className="fld"><span>LFG broker contact</span><input value={f.lfg_broker_contact} onChange={set('lfg_broker_contact')} placeholder="LFG broker name and dispatch contact" maxLength={160} /></label>
      <div className="fg2">
        {choice('vyear', 'Year', years)}
        {choice('make', 'Make', makes)}
      </div>
      <div className="fg2">
        {choice('model', 'Model', models(f.make))}
        {choice('color', 'Color', choices.values('color'))}
      </div>
      <div className="fg2">
        {field('monthly_payment', 'Monthly Payment')}
        {choice('miles_per_year', 'Miles Per Year', [...choices.values('miles_per_year'), '7500', '10000', '12000', '15000'])}
      </div>
      {choice('contract_type', 'Type Of Contract', [...choices.values('contract_type'), 'Lease', 'Finance', 'Cash'])}

      {section('Lease Return / Trade')}
      <label className="check" style={{ marginBottom: 10 }}>
        <input type="checkbox" checked={f.is_trade} onChange={set('is_trade')} /> Lease Return or Trade?
      </label>
      {f.is_trade && (
        <>
          <label className="fld"><span>Which is it?</span>
            <select value={f.trade_kind} onChange={set('trade_kind')}>
              <option value="trade">Trade</option>
              <option value="lease_return">Lease Return</option>
            </select></label>
          <div className="fg2">{choice('trade_year', 'Year', years)}{choice('trade_make', 'Make', makes)}</div>
          <div className="fg2">{choice('trade_model', 'Model', models(f.trade_make))}{field('trade_vin', 'Trade / Lease Return VIN')}</div>
          <label className="fld"><span>Where does it go?</span>
            <select value={f.trade_destination} onChange={set('trade_destination')}>
              <option value="office">Back to Office</option>
              <option value="dealer">Dealer / other destination</option>
            </select></label>
          {f.trade_destination === 'dealer' && choice('trade_return_dealer', 'Return destination (name & full address)', uniqueChoices([...choices.values('trade_return_dealer'), ...choices.dealers.flatMap(d => d.rows.filter(r => r.dealership_address).map(r => d.name + ' — ' + r.dealership_address))]), { placeholder: 'e.g. Audi of Freehold' })}
          {area('trade_notes', 'Additional Trade Notes')}
        </>
      )}

      {section('COD / Payment')}
      <label className="check" style={{ marginBottom: 10 }}>
        <input type="checkbox" checked={f.cod_required} onChange={set('cod_required')} /> COD Required?
      </label>
      {f.cod_required && (
        <>
          <div className="fg2">
            {field('cod_amount', 'COD Amount')}
            <label className="fld"><span>Made Out To</span>
              <select value={f.cod_made_out_to} onChange={set('cod_made_out_to')}>
                <option>Dealer</option><option>LFG AUTO LLC</option>
              </select></label>
          </div>
          <label className="fld"><span>COD Type</span>
            <select value={f.cod_type} onChange={set('cod_type')}>
              <option>Check</option><option>Cash</option><option>Zelle</option><option>Venmo</option><option>Other</option>
            </select></label>
          <label className="check"><input type="checkbox" checked={f.cod_received} onChange={set('cod_received')} /> COD Received</label>
        </>
      )}

      {section('Paperwork return')}
      {['pending', 'not_required', 'e_contracts'].includes(f.paperwork_status || 'pending') ? <label className="fld"><span>Paperwork</span><select value={f.paperwork_status || 'pending'} onChange={set('paperwork_status')}><option value="pending">Original paperwork to return</option><option value="e_contracts">E-contracts · no paperwork to return</option><option value="not_required">No originals to return</option></select></label> : <p className="meta">Return already recorded: {f.paperwork_status}. See the closeout record.</p>}
      {!existing?.archived && <>
      {section('Driver Pay')}
      <div className="fg2">
        {choice('pay_amount', 'Driver pay ($ per driver)', [...choices.values('pay_amount'), '100'], { type: 'number' })}
        {field('pay_adjust', 'Bonus / Deduction (+/- $)', 'number')}
      </div>
      {Number(f.pay_adjust) !== 0 && area('pay_adjust_note', 'Reason for bonus/deduction')}
      <label className="check"><input type="checkbox" checked={f.pay_exclude} onChange={set('pay_exclude')} /> Exclude from payroll (don't pay — e.g. test delivery)</label>

      </>}
      {section('Notes')}
      {area('admin_notes', 'Admin Notes')}

      <div className="btnrow" style={{ marginTop: 18 }}>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn gold" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save Delivery'}</button>
      </div>
    </Modal>
  )
}

