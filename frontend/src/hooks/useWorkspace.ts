import type { Info } from '../api/workspace'
import type { ApiState } from './useApi'
import { useOutletContext } from 'react-router-dom'
import type { ConnectionState } from './useConnection'

/** How often an open page asks whether saved records have changed. Shown to people, so keep it true. */
export const CHECK_SECONDS = 15

export interface WorkspaceContext {
  person: string | null
  business: ApiState<Info & { supplier_id: string | null; practice: boolean }>
  connection: ConnectionState
  refreshVersion: number
  refresh: () => void
  /** Whether this person may change data, and whether they may import, delete or switch sources. */
  canChange: boolean
  canManage: boolean
}

export function useWorkspace() {
  return useOutletContext<WorkspaceContext>()
}
