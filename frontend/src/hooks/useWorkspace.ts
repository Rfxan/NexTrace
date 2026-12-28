import { useOutletContext } from 'react-router-dom'
import type { ConnectionState } from './useConnection'

export interface WorkspaceContext {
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
