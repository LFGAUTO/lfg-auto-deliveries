import { useState, useEffect } from 'react'
import Modal from './Modal'

const lessons = [
  ['Get ready','Sign in with your own email. For first-time setup, enter your email and tap Set up / reset my password. On your own phone, enable alerts and allow notifications. Use the app only while parked.','Start practice'],
  ['Check the assignment','Review notes, addresses and the trade return plan. While parked at the dealer, mark arrival, ask for the app-listed dealer contact and collect any applicable paperwork. Check with the listed LFG broker that you are in the customer group chat.','I’m at the dealer →'],
  ['Inspect the vehicle','Open Vehicle, VIN & paperwork and match the VIN in the app to the vehicle. Walk all the way around it and check for damage, keys and applicable paperwork. In this example you spot a new dent. What do you do?','Report issue','Vehicle checked · En route →','Call Jess and alert the dealer before leaving. Report the damage in the app and add a photo if you can. Do not leave until cleared.'],
  ['Leave the dealer','Once cleared, pull aside. Verify that the dealer secured the temporary tag and that nothing covers it. Leave the LFG frame off if it blocks any part of the tag. Remove rear dealer stickers using the supplied tools. While parked, send your ETA in the customer group chat, then tap Vehicle checked · En route before driving.','Vehicle checked · En route →'],
  ['At the customer','Park safely and verify the customer and vehicle. Open the handoff checklist.','Complete customer handoff →'],
  ['Check payment','This sample says COD collected · $500. What do you do?','Continue without collecting again','Collect $500','Never collect a second time. For an outstanding COD, verify the amount, payee and method. If you cannot collect, contact Jess and record the issue.'],
  ['Finish the handoff','Verify the trade and mark it received. Help with Bluetooth and the vehicle app, give the LFG box and ask for a review. Check only tasks you completed.','Continue →'],
  ['Document the delivery','This customer will send their own photo. The contract was signed electronically. What do you select?','Customer will send photo + E-Contract','Customer refused photo','A pending photo is different from a refusal. For paper contracts add a contract photo. Always photograph the trade when required.'],
  ['Confirm delivery','The sample trade photo has uploaded. On a real job, confirm vehicle condition, add your driver signature and any notes, then wait for uploads to finish.','Confirm Delivered'],
  ['Finish your returns','The sample uses an electronic contract with no originals to return. Select E-contracts. For paper jobs, record the actual UPS, dealer or office handoff. The sample trade has now been dropped at its listed destination.','Confirm trade dropped off'],
  ['Check payroll','Open Payroll to review Saturday through Friday. In this example, $100 delivery pay plus $25 extra pay shows $125 pending. Paid means dispatch recorded payment. Contact Jess about any discrepancy.','Finish practice']
]
const samples = [
  ['Driver account','Your own email','Enable alerts on your phone'],
  ['Assigned · Alex Sample','White SUV · Demo Motors','Dealer by 10 AM · Customer noon–1 PM'],
  ['Inspection · White SUV','Dent on passenger door','Parked at Demo Motors'],
  ['At dealer · Issue resolved','VIN and condition verified','Keys and paperwork collected'],
  ['En route · Alex Sample','Customer handoff','Noon–1 PM · Trade expected'],
  ['Customer payment','COD collected · $500','No balance to collect'],
  ['Handoff · Trade expected','Trade received','Bluetooth · LFG box · Vehicle app · Review'],
  ['Photos & documents','Customer will send a photo','E-contract · Trade photo required'],
  ['Ready for review','Trade photo uploaded','Condition confirmed · Driver signed'],
  ['Finish your returns','Trade at LFG office','E-contract · No original paperwork'],
  ['Payroll · Saturday to Friday','$125 pending','$100 delivery + $25 extra']
]
export default function DriverPractice(){
  const [step,setStep]=useState(-1)
  const [hint,setHint]=useState(false)
  const [title,body,action,wrong,feedback]=lessons[step] || []
  useEffect(()=>()=>{if(step>=0)window.speechSynthesis?.cancel()},[step])
  function go(i){setHint(false);setStep(i)}
  function listen(){
    window.speechSynthesis.cancel()
    const voice=new SpeechSynthesisUtterance((title+'. '+samples[step].join('. ')+'. '+body+(hint?' '+feedback:'')).replaceAll('LFG','El Ef Gee').replaceAll('COD','C O D'))
    voice.lang='en-US'
    window.speechSynthesis.speak(voice)
  }
  return <>
    <button className="btn ghost sm" onClick={()=>go(0)}>Practice a delivery</button>
    {step>=0 && <Modal title="Driver training" onClose={()=>go(-1)}>
      <p className="meta">Practice only · {step<lessons.length ? `Step ${step+1} of ${lessons.length}` : "Complete"}</p>
      {step===lessons.length ? <><h2>Practice complete</h2><p>Nothing was saved to the live board.</p><button className="btn gold" onClick={()=>go(-1)}>Return to deliveries</button></> :
      <div key={step}>
        <progress style={{width:'100%',accentColor:'#dbb967'}} value={step+1} max={lessons.length} />
        <h2 className="gold">{title}</h2>
        <div className="practice-sample"><small>{samples[step][0]}</small><strong>{samples[step][1]}</strong><span>{samples[step][2]}</span></div>
        <p style={{lineHeight:1.6}}>{body}</p>
        {hint && <p role="status" className="driver-note">{feedback}</p>}
        <div style={{display:'grid',gap:10,marginTop:16}}>
          {wrong && step%2===0 && <button className="btn ghost" onClick={()=>setHint(true)}>{wrong}</button>}
          <button className={'btn '+(wrong?'ghost':'gold')} onClick={()=>go(step+1)}>{action}</button>
          {wrong && step%2!==0 && <button className="btn ghost" onClick={()=>setHint(true)}>{wrong}</button>}
        </div>
        <div className="quick-actions">
          {!!step && <button className="btn ghost sm" onClick={()=>go(step-1)}>Back</button>}
          {'speechSynthesis' in window && <button className="btn ghost sm" onClick={listen}>Read aloud</button>}
        </div>
      </div>}
    </Modal>}
  </>
}