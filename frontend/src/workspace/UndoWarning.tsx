import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { onUndoAtRisk, type LastImport } from '../api/workspace'
import { moment } from './format'
import { Overlay } from './LeadInfo'
import './discovery.css'

/** Asks before a save that would end the chance to undo the last file. */
export function UndoWarning() {
  const go = useNavigate()
  const [asked, setAsked] = useState<{ added: LastImport; answer: (save: boolean) => void } | null>(null)
  useEffect(() => {
    onUndoAtRisk((added) => new Promise((answer) => setAsked({ added, answer })))
    return () => onUndoAtRisk(null)
  }, [])
  if (!asked) return null
  const close = (save: boolean) => { asked.answer(save); setAsked(null) }
  return <Overlay title="Keep the option to undo?" close={() => close(false)}>
    <p>Saving this change will end the option to undo your previous import, added {moment(asked.added.at)}.</p>
    <div className="ws-buttons">
      <button className="ws-button small" onClick={() => close(true)}>Continue and save</button>
      <button className="ws-button quiet small" onClick={() => { close(false); go('/data/orders') }}>Review previous import</button>
      <button className="ws-button quiet small" onClick={() => close(false)}>Cancel</button>
    </div>
  </Overlay>
}
