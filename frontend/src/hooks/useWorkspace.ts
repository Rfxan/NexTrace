import { useOutletContext } from 'react-router-dom'
import type { ConnectionState } from './useConnection'

export interface WorkspaceContext {
  connection: ConnectionState
  refreshVersion: number
  refresh: () => void
  /** Whether this person may change data, and whether they may import, delete or switch sources. */
  canChange: boolean
  canManage: boolean
  /** Beginner-friendly inline formula and algorithm callouts. */
  explainMode: boolean
  toggleExplainMode: () => void
  /** Opens the quick enquiry slide-over drawer from anywhere in the workspace. */
  openEnquiry: (prefillName?: string) => void
}

export function useWorkspace() {
  return useOutletContext<WorkspaceContext>()
}
