import { useState, useEffect } from 'react'
import Modal from './Modal'

const lessons = [
  ['Get ready','Sign in with your own email. For first-time setup, enter your email and tap Set up / reset my password. On your own phone, enable alerts and allow notifications. Use the app only while parked.','Start practice'],
  ['Check the assignment','Alex Sample · White SUV · Dealer by 10 AM · Customer window noon to 1 PM. Review notes, addresses and the trade return plan. Acknowledge the alert when prompted. Contact Jess if anything is missing. Tap arrival only after parking at the dealer.','I’m at the dealer →'],
  ['Inspect the vehicle','Match the VIN to the paperwork. Check for damage, keys and documents. In this example you spot a new dent. What do you do?','Report issue','Vehicle checked · En route →','Stop and report the damage with a photo. Contact Jess before leaving.'],
  ['Leave the dealer','Jess has resolved the issue. The VIN, condition, keys and paperwork are now confirmed. Update the app before driving, then use navigation to reach the customer.','Vehicle checked · En route →'],
  ['At the customer','Park safely and verify the customer and vehicle. Open the handoff checklist.','Complete customer handoff →'],
  ['Check payment','This sample says COD collected · $500. What do you do?','Continue without collecting again','Collect $500','Never collect a second time. For an outstanding COD, verify the amount, payee and method. If you cannot collect, contact Jess and record the issue.'],
  ['Finish the handoff','Verify the trade and mark it received. Help with Bluetooth and the vehicle app, give the LFG box and ask for a review. Check only tasks you completed.','Continue →'],
  ['Document the delivery','This customer will send their own photo. The contract was signed electronically. What do you select?','Customer will send photo + E-Contract','Customer refused photo','A pending photo is different from a refusal. For paper contracts add a contract photo. Always photograph the trade when required.'],
  ['Confirm delivery','The sample trade photo has uploaded. On a real job, confirm vehicle condition, add your driver signature and any notes, then wait for uploads to finish.','Confirm Delivered'],
  ['Finish your returns','The sample uses an electronic contract with no originals to return. Select E-contracts. For paper jobs, record the actual UPS, dealer or office handoff. The sample trade has now been dropped at its listed destination.','Confirm trade dropped off'],
  ['Check payroll','Open Payroll to review Saturday through Friday. In this example, $100 delivery pay plus $25 extra pay shows $125 pending. Paid means dispatch recorded payment. Contact Jess about any discrepancy.','Finish practice']
]
export default function DriverPractice(){
  const [step,setStep]=useState(-1)
  const [hint,setHint]=useState(false)
  const [title,body,action,wrong,feedback]=lessons[step] || []
  useEffect(()=>()=>{if(step>=0)window.speechSynthesis?.cancel()},[step])
  function go(i){setHint(false);setStep(i)}
  function listen(){
    window.speechSynthesis.cancel()
    const voice=new SpeechSynthesisUtterance((title+'. '+body+(hint?' '+feedback:'')).replaceAll('LFG','El Ef Gee').replaceAll('COD','C O D'))
    voice.lang='en-US'
    window.speechSynthesis.speak(voice)
  }
  return <>
    <button className="btn ghost sm" onClick={()=>go(0)}>Practice a delivery</button>
    {step>=0 && <Modal title="Driver training" onClose={()=>go(-1)}>
      <p className="meta">Practice only · No real deliveries, photos or pay</p>
      {step===lessons.length ? <><h2>Practice complete</h2><p>Nothing was saved to the live board.</p><button className="btn gold" onClick={()=>go(-1)}>Return to deliveries</button></> :
      <div key={step}>
        <progress style={{width:'100%',accentColor:'#dbb967'}} value={step+1} max={lessons.length} />
        <h2 className="gold">{title}</h2>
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