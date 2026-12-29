import { apiRequest, API_BASE_URL, ApiError } from './client'
import type {
  PathfinderMetadata,
  PathfinderInput,
  PathfinderEvaluation,
  PathfinderHistory,
  PathfinderDetail,
  PathfinderAIStatus,
  PathfinderAIParseResult,
  PathfinderAISummary,
  PathfinderAIOutreach,
} from './pathfinderTypes'
export const getPathfinderMetadata = (pin?: string, signal?: AbortSignal) => apiRequest<PathfinderMetadata>('/pathfinder/metadata' + (pin ? '?as_of=' + encodeURIComponent(pin) : ''), signal)
export const getPathfinderHistory = (pin: string, page: number, signal?: AbortSignal) => apiRequest<PathfinderHistory>('/pathfinder/evaluations?' + new URLSearchParams({ as_of: pin, page: String(page) }), signal)
export const getPathfinderStored = (id: string, signal?: AbortSignal) => apiRequest<PathfinderEvaluation>('/pathfinder/evaluations/' + encodeURIComponent(id), signal)
export const getPathfinderDetail = (href: string, signal?: AbortSignal) => apiRequest<PathfinderDetail>(href, signal)
export const getPathfinderAIStatus = (signal?: AbortSignal) => apiRequest<PathfinderAIStatus>('/pathfinder/ai/status', signal)

async function postAI<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(30_000)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  try {
    const response = await fetch(API_BASE_URL + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: combined,
    })
    const payload = await response.json()
    if (!response.ok) throw new ApiError(typeof payload.detail === 'string' ? payload.detail : 'Claude helper is unavailable right now.', response.status)
    return payload
  } catch (error) {
    if (signal?.aborted || error instanceof ApiError) throw error
    throw new ApiError(timeout.aborted ? 'Claude took too long to reply. Please try again.' : 'Unable to reach the Claude helper right now.')
  }
}

export const parsePathfinderIntent = (query: string, supplierId?: string | null, asOf?: string | null, signal?: AbortSignal) =>
  postAI<PathfinderAIParseResult>('/pathfinder/ai/parse-intent', { query, supplier_id: supplierId || null, as_of: asOf || null }, signal)

export const summarizePathfinderEvaluation = (origin: 'session' | 'stored', id: string, signal?: AbortSignal) =>
  postAI<PathfinderAISummary>('/pathfinder/ai/summarize', { origin, id }, signal)

export const draftPathfinderOutreach = (origin: 'session' | 'stored', id: string, companyId: string, signal?: AbortSignal) =>
  postAI<PathfinderAIOutreach>('/pathfinder/ai/draft-outreach', { origin, id, company_id: companyId }, signal)

export async function evaluatePathfinder(input: PathfinderInput, signal: AbortSignal): Promise<PathfinderEvaluation> {
  const timeout = AbortSignal.timeout(50_000)
  try {
    const response = await fetch(API_BASE_URL + '/pathfinder/evaluate', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(input), signal: AbortSignal.any([signal, timeout]) })
    const body = await response.json()
    if (!response.ok) throw new ApiError(typeof body.detail === 'string' ? body.detail : 'Review the evaluation inputs and try again.', response.status)
    return body
  } catch (error) {
    if (signal.aborted || error instanceof ApiError) throw error
    throw new ApiError(timeout.aborted ? 'Evaluation timed out. Try a smaller selection or retry.' : 'Unable to reach the evaluation service. Try again.')
  }
}
