import { useCallback, useRef, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { getTrajectoryMetadata } from '../../api/trajectoryIntelligence'
import { useTrajectoryIntelligence } from '../../hooks/useTrajectoryIntelligence'
import { awareUTC, utcInput } from '../../lib/trajectoryFormat'
import { timestamp } from '../../lib/accountFormat'
import { ErrorState, LoadingState } from '../Feedback'

export function TemporalReferenceControl({ companyId, asOf, apply }: { companyId: string; asOf: string; apply: (asOf: string) => void }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(() => utcInput(asOf))
  const [error, setError] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); trigger.current?.focus() }
  const load = useCallback((signal: AbortSignal) => getTrajectoryMetadata(companyId, asOf, signal), [companyId, asOf])
  const metadata = useTrajectoryIntelligence(`reference-metadata:${companyId}:${asOf}`, open, load)
  const minimum = metadata.data?.limits.minimum_query_time
  const maximum = metadata.data?.limits.maximum_query_time
  return <div className="temporal-reference-selector">
    <button ref={trigger} className="button secondary" aria-expanded={open} onClick={() => setOpen((previous) => !previous)}><CalendarClock size={14} /> Change date</button>
    {open && <section className="temporal-reference-editor" aria-label="Reference time selector" onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); close() } }}>
      <button className="trajectory-text-button" type="button" onClick={close}>Close date picker</button>
      <h3>See this account as of a date</h3>
      <p>Everything on this page uses the date you choose.</p>
      {metadata.loading ? <LoadingState message="Loading supported date bounds…" /> : metadata.error ? <ErrorState message={metadata.error.message} onRetry={metadata.retry} /> : <>
        <form onSubmit={(event) => {
          event.preventDefault()
          try {
            const next = awareUTC(value)
            if (!minimum || !maximum || Date.parse(next) < Date.parse(minimum) || Date.parse(next) > Date.parse(maximum)) throw new Error('Choose a reference within the supported bounds.')
            setError(''); apply(next); setOpen(false)
          } catch (reason) { setError(reason instanceof Error ? reason.message : 'Invalid reference time.') }
        }}>
          <label>Reference date and time (UTC)<input aria-label="Reference date and time (UTC)" type="datetime-local" step="1" required value={value} min={utcInput(minimum)} max={utcInput(maximum)} onChange={(event) => setValue(event.target.value)} /></label>
          <button className="button secondary" type="submit" disabled={!minimum || !maximum}>Use this date</button>
        </form>
        <p>Supported inputs: {timestamp(minimum ?? null)} — {timestamp(maximum ?? null)}.</p>
        <p>Available primary records: {timestamp(metadata.data?.coverage.timeline_primary_time_range.minimum ?? null)} — {timestamp(metadata.data?.coverage.timeline_primary_time_range.maximum ?? null)}. Coverage is not continuous history.</p>
      </>}
      {error && <p role="alert">{error}</p>}
      <p>This only changes what is shown. Company details are always the latest we have.</p>
    </section>}
  </div>
}
