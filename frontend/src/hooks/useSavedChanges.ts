import { useCallback, useEffect, useRef } from 'react'
import { loadVersion } from '../api/workspace'
import { CHECK_SECONDS } from './useWorkspace'

const HOUR = 3_600_000
const typing = () => document.activeElement?.matches('input:not([type=checkbox]):not([type=radio]), textarea, select') ?? false

/**
 * Notices records saved in another tab or by another person, and calls `reload`.
 * It asks only while the page is visible, and waits while someone is filling in a field.
 * Returns what to call after saving something here, so our own change is not reported back to us.
 */
export function useSavedChanges(reload: () => void) {
  const seen = useRef<string | null | undefined>(undefined), loaded = useRef(0)

  const refresh = useCallback(() => {
    // The version is read before the page data, so a later save by someone else is still noticed.
    void loadVersion(new AbortController().signal).then(({ version }) => { seen.current = version }, () => undefined)
      .finally(() => { loaded.current = Date.now(); reload() })
  }, [reload])

  useEffect(() => {
    const stop = new AbortController()
    let asking = false
    loaded.current = Date.now()
    async function check() {
      if (document.hidden || asking || typing()) return
      asking = true
      try {
        const { version } = await loadVersion(stop.signal)
        const first = seen.current === undefined, different = !first && version !== seen.current
        seen.current = version
        // Scores age, so a page left open for an hour is worked out again.
        if (!stop.signal.aborted && (different || Date.now() - loaded.current > HOUR)) { loaded.current = Date.now(); reload() }
      } catch { /* offline: the next check tries again */ } finally { asking = false }
    }
    const onShow = () => { if (!document.hidden) void check() }
    void check()
    const timer = window.setInterval(() => void check(), CHECK_SECONDS * 1000)
    document.addEventListener('visibilitychange', onShow)
    return () => { stop.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', onShow) }
  }, [reload])

  return refresh
}
