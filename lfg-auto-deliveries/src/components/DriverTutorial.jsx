import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

const bucket = 'driver-training'
const tutorial = 'lfg-driver-tutorial-2026-12.mp4'
const playbackError = 'Couldn’t load the tutorial. Check your connection and try again.'

export default function DriverTutorial() {
  const dialog = useRef(null)
  const [open, setOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [source, setSource] = useState('')
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!open) return
    let current = true
    async function loadVideo() {
      try {
        const { data, error: urlError } = await supabase.storage.from(bucket).createSignedUrl(tutorial, 900)
        if (urlError || !data?.signedUrl) throw new Error('Tutorial unavailable')
        if (current) setSource(data.signedUrl)
      } catch {
        if (current) setError(true)
      }
    }
    void loadVideo()
    return () => { current = false }
  }, [open, attempt])

  function closeTutorial() {
    setOpen(false)
    setSource('')
    setError(false)
  }

  return <>
    <button type="button" className="btn ghost sm driver-tutorial-trigger" aria-haspopup="dialog" onClick={() => {
      dialog.current.showModal()
      setOpen(true)
    }}>Watch tutorial</button>
    <dialog ref={dialog} className="driver-tutorial-dialog" aria-labelledby="driver-tutorial-title" onClose={closeTutorial}>
      <header className="driver-tutorial-header">
        <div>
          <h2 id="driver-tutorial-title">Driver tutorial</h2>
          <p className="meta">3:15 · Watch only while parked.</p>
        </div>
        <button type="button" className="btn ghost sm" onClick={() => dialog.current.close()}>Close</button>
      </header>
      {open && !error && (source
        ? <video controls playsInline preload="metadata" src={source} aria-label="LFG Auto driver tutorial" onError={() => setError(true)} />
        : <p role="status">Loading video…</p>)}
      {open && error && <>
        <p role="status">{playbackError}</p>
        <button type="button" className="btn ghost sm" onClick={() => {
          setSource('')
          setError(false)
          setAttempt(value => value + 1)
        }}>Try again</button>
      </>}
    </dialog>
  </>
}
