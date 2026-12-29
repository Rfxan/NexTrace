import { API_BASE_URL, ApiError, apiRequest } from './client'

export interface Info { as_of: string; supplier: string | null; sample_data: boolean }
export interface Company {
  id: number; name: string; industry: string | null; industry_guessed?: boolean; company_size: string | null; confidence: number
  city: string | null; state: string | null; pin_code: string | null
}
export type Status = 'Active' | 'Reorder due' | 'Gone quiet' | 'No orders'
export interface Customer extends Company {
  order_count: number; value_paise: string; last_order: string | null
  days_since_order: number | null; usual_gap_days: number | null; status: Status
}
export interface Action {
  company_id: number; company: string; city: string | null; kind: string
  reason: string; next_step: string; is_customer: boolean
}
export interface Month { month: string; value_paise: string; orders: number }
export interface Today extends Info {
  sales_periods: Record<'Daily' | 'Weekly' | 'Yearly', { start: string; value_paise: string; orders: number }[]>
  months: Month[]; statuses: Record<Status, number>; lead_priority: Record<Priority, number>
  actions: Action[]
  metrics: {
    sales_90_days_paise: string; previous_90_days_paise: string; customers: number
    reorder_due: number; gone_quiet: number; leads: number; high_priority_leads: number
  }
}
export type Stage = 'new' | 'contacted' | 'qualified' | 'quoted' | 'won' | 'lost'
export interface Pipeline { stage: Stage; owner: string; note: string; follow_up: string | null; updated_at: string | null }
export type Priority = 'High Priority' | 'Medium Priority' | 'Low Priority' | 'Limited Evidence'
export interface Observation { text: string; date: string; source: string; kind?: string; points?: number }
export interface Factor { name: string; maximum: number; rule: string }
export interface Contribution extends Factor {
  key: string; points: number; reason: string; missing: boolean; records: Observation[]
}
export interface IndustryCustomer {
  customer_id: number; customer: string; orders: number; first: string; latest: string; sales_paise: string
}
export interface IndustryOrderPage {
  as_of: string; industry: string; customer: IndustryCustomer; industry_sales_paise: string; industry_orders: number
  items: { reference: string; date: string; status: string; source: string; paise: string
    products: { name: string; quantity: number }[] }[]
}
export interface IndustryRules {
  minimum: number; limit: number; maximum: number; score_maximum: number
  tiers: { first: number; last: number; points: number }[]
}
export interface Benchmark {
  orders: number; customer_summaries: IndustryCustomer[]; eligible: boolean; reason: string; rank_points: number
  industry: string; rank: number; sales_paise: string; customers: number; points: number
  purchases?: { customer_id: number; customer: string; date: string; paise: string }[]
}
export interface Lead extends Company {
  industry_impact: { points: number; without_score: number; without_priority: Priority | null; changed: boolean }
  score: number; priority: Priority; method: string; evaluated_at: string; components: Contribution[]
  reasons: { kind: string; text: string }[]; missing: string[]; next_step: string; industry_issue: string | null
  last_activity: Observation | null; signal_count: number; engagement_count: number
  offers: { name: string; basis: 'Inferred' | 'Observed'; evidence: Observation }[]
  nearby_customers: number; interest: string | null; pipeline: Pipeline
  asked: boolean; last_seen_days: number; event_count: number
}
export interface Discovery extends Info {
  industry_rules: IndustryRules; items: Lead[]; benchmarks: Benchmark[]; bands: Record<Priority, number>; method: string
  supplier_id: number | null; factors: Factor[]
}
export interface Signal {
  type: string; title: string; published_at: string; last_seen: string; status: string
  current: boolean; source: string; source_status: string
}
export interface RecordDetails {
  id: number; name: string; gstin: string | null; email: string | null; phone: string | null
  address: string | null; pin_code: string | null; source: string; observed_at: string; value_paise: string
}
export interface LinkedRecord extends RecordDetails { source_status: string; confidence: number; status: string; reason: string; orders: number }
export type FactState = 'guess' | 'confirmed' | 'single' | 'disputed' | 'old' | 'weak' | 'unknown'
export interface Fact {
  attribute: string; label: string; state: FactState; note: string
  values: { value: string; confidence: number; disputed: boolean; last_seen: string; sources: { name: string; status: string; last_seen: string; weight: number }[] }[]
}
export type FactorKey = 'project' | 'browsing' | 'history' | 'external' | 'peers'
export interface EvidenceRef {
  kind: 'order' | 'website_action' | 'public_signal' | 'project'; record_id: number; evidence_id: number | null
  detail: string; date: string; source: string; source_status: string
}
/** Value (0 to 1) times max_points gives earned_points. Peers carry counts only, never another customer's records. */
export interface RankingFactor {
  key: FactorKey; label: string; scope: 'this_supplier' | 'every_supplier' | 'whole_account'
  weight: number; value: number; max_points: number; earned_points: number; basis: string | null; halved_by_conflict: boolean
  latest_date: string | null; sources: string[]; evidence: EvidenceRef[]; evidence_total: number
}
/** See docs/PRODUCT_RANKING_API.md. `score` is a fixed-weight ranking, not a chance of buying. */
export interface RankedProduct {
  product: string; parts: Record<FactorKey, number>; category: string; price_paise: string; because: string[]; sources: string[]; strength: 'Strong' | 'Fair' | 'Weak'
  product_id: number; rank: number; score: number; points_before_confidence: number; identity_confidence: number
  factors: RankingFactor[]; missing: { factor: FactorKey; reason: string }[]
  availability: { status: string; available: boolean | null; label: string }
  purchases: { orders: number; last_order: string | null; days_since: number | null }
  account_context: { other_supplier_orders: number; unknown_supplier_orders: number }
  stored: { origin: 'cached'; scope: 'every_supplier'; score: number; status: string; as_of: string; generated_at: string; policy_version: null } | null
  purchase_type: 'new' | 'repeat'; past_spend_paise: string; intent_date: string | null
  urgency: { label: string; detail: string }; next_action: string; ahead_of: Comparison | null
}
export interface Comparison { first: string; second: string; difference: number; tied: boolean; factors: { key: FactorKey; label: string; difference: number }[] }
/** One product's place for one customer now, listed or not. */
export interface ProductStanding {
  product_id: number; product: string; category: string; sku: string; price_paise: string; rank: number | null; score: number | null; reason: string | null; ranked_products: number
  factors: { key: FactorKey; label: string; points: number; most: number }[]; supplier_id: number | null; policy_version: string; input_cutoff: string
}
export type SellSort = 'score' | 'intent' | 'spend'
export interface Ranking {
  origin: 'fresh'; calculated_at: string; input_cutoff: string; policy_version: string; policy_kind: 'fixed_weights'
  weights: Record<FactorKey, number>; minimum_score: number; supplier_id: number | null; supplier: string | null
  sales_scope: 'this_supplier' | 'every_supplier'; sort: string; tie_break: string; eligible_products: number
  excluded: { not_in_catalogue: number; too_little_evidence: number }; empty_reason: string | null; uses_stored: string[]
  active_sort: SellSort; sorts: { id: SellSort; label: string; tie_break: string }[]
  comparison: Comparison | null
}
export interface Brief extends Info {
  company: Customer
  pitch: {
    why: string; offer: string | null; ask: string; careful: string | null
    contact_now: boolean; contact_reason: string | null
    offer_basis: 'request' | 'reorder' | 'ranking' | null; offer_product_id: number | null; offer_note: string | null
  }
  facts: Fact[]
  warnings: { kind: string; text: string; record_id: number | null }[]
  contacts: { name: string; role: string | null; email: string | null; phone: string | null }[]
  products: { product_id: number; name: string; category: string; quantity: number; orders: number; last_order: string; value_paise: string }[]
  products_total_paise: string; months: Month[]
  pitches: RankedProduct[]; ranking: Ranking
  signals: Signal[]
  browsing: { event_type: string; event_time: string; product: string; sure: number; how: string; source: string }[]
  stage: BuyingStage
  browsing_total: number
  records: LinkedRecord[]
  possible_records: { id: number; name: string; source: string; confidence: number }[]
}
export interface BuyingStage { name: string | null; step: number; why: string; seen: string | null; source: string | null; confidence: number | null; how: string | null }
export interface Visits extends Info {
  items: (Customer & { context: string; stage: string | null; cities: string[]; categories: string[]; doubt?: string
    lead_score: number | null; action: { rank: number; kind: string; reason: string; next_step: string } | null })[]
  options: Record<'stages' | 'cities' | 'districts' | 'pins' | 'industries' | 'categories', string[]>
}
export interface DataSummary extends Info {
  sources: { id: number; name: string; status: string; reliability: number; collected_at: string | null; records: Record<string, number> }[]
  identity: { records: number; linked: number; companies: number; uncertain: number }
  evidence: number; people: number; to_review: number
  privacy: {
    held: { what: string; purpose: string; total: number; next_expiry: string; expired: number }[]
    requests: { completed_at: string; deleted_contacts: number; deleted_visits: number }[]
  }
  imports: { source: string; status: string; processed: number; completed_at: string }[]
}
export interface ReviewItem {
  kind: 'wrong_join' | 'unplaced' | 'related'; question: string; record: RecordDetails
  current: { company_id: number; company: string } | null
  candidates: { company_id: number; company: string; record: RecordDetails; confidence: number; rule: string; same: string[]; name_match: string; gstin_conflict: boolean }[]
}
export interface Picture { status: Status; orders: number; value_paise: string }
/** One saved change and what it did to What to sell. See docs/RECOMMENDATION_CHANGES_API.md. */
export interface ProductChange {
  product_id: number; product: string; movement: 'new' | 'up' | 'down' | 'same' | 'removed' | 'unavailable'
  rank_before: number | null; rank_after: number | null; score_before: number | null; score_after: number | null
  score_change: number | null; same_reason: string | null; unranked_reason: string | null; triggered: boolean; factors: { key: FactorKey; label: string; before: number; after: number }[]
}
export interface RecommendationChange {
  id: number | null; company_id: number; company: string; supplier_id: number | null; saved_at: string; input_cutoff: string; policy_version: string; same_catalogue: boolean
  trigger: { kind: string; label: string; record_id: number | null; record_date: string | null; more: number }; products: ProductChange[]; changed: boolean
}
export interface LeadChange {
  company_id: number; company: string; movement: 'new' | 'customer' | 'removed' | 'up' | 'down' | 'same'
  rank_before: number | null; rank_after: number | null; score_before: number | null; score_after: number | null; score_change: number | null
  priority_before: string | null; priority_after: string | null; factors: { key: string; label: string; before: number; after: number; reason: string | null }[]
}
export interface LeadEffect { items: LeadChange[]; changed: number; shifted: number; total_before: number; total_after: number }
export interface SavedEffect { items: RecommendationChange[]; compared: number; not_compared: number }
export interface FileInputTrace {
  header: number
  columns: { source: string; fields: string[] }[]
  preview: { line: number; values: string[] }[]
  read: number; accepted: number; rejected: number; duplicates: number; skipped: number
}
export interface SalesSnapshot { sales_paise: string; orders: number; buyers: number }
export interface ImportChange<T extends SalesSnapshot = SalesSnapshot> {
  before: T; after: T; delta: SalesSnapshot
}
export interface ImportSales {
  supplier_id: number
  completed: ImportChange
  top: number; min_customers: number
  industries: (ImportChange<SalesSnapshot & { rank: number | null }> & { industry: string; rank_change: number | null })[]
  exclusions: { company_id: number; reason: string }[]
}
export interface FileReceipt extends Pick<Lines, 'problems' | 'warnings' | 'problem_count'> {
  kind: FileKind | 'orders'; at: string; cutoff: string; input: FileInputTrace
  already_imported: number; affected_ids: number[]
  matches?: { matched: number; new: number; unresolved: number }
  invoices?: number; unresolved_orders?: number; invoice_paise?: string; sales?: ImportSales | null
  visits?: { count: number; actions: number; unknown: number }
  catalogue?: { added: number; updated: number }
}

export interface ImportResult {
  orders: number; company_ids: number[]; warnings?: string[]; leads?: LeadEffect; recommendations?: SavedEffect | null
  customers: {
    written_as: string; outcome: 'joined' | 'opened' | 'review' | 'unknown'; company_id: number | null; company: string | null
    confidence: number | null; reason: string | null; orders: number; value_paise: string; before: Picture | null; after: Picture | null
  }[]
}
/** What a file check found: every refused line counted by reason, and the first lines in full. */
export interface Lines {
  problem_count: number; problem_kinds: { count: number; line: number; message: string }[]
  problems: { line: number; message: string }[]; warnings: { line: number; message: string; important?: boolean }[]
}
export interface OrderCheck extends Lines {
  input: FileInputTrace
  orders: number; customers: number; value_paise: string; already_imported: number
  preview: { order_number: string; order_date: string; customer: string; value_paise: string }[]
}
export type FileKind = 'visits' | 'records' | 'products'
export interface FileCheck extends Lines {
  input: FileInputTrace
  rows: number; already_imported: number; preview: { title: string; note: string }[]
}
export interface FileResult {
  company_ids: number[]; changes: { company_id: number; company: string; before: string | null; after: string }[]
  products?: number; updated?: number; visits?: number; items?: { visit: string; actions: number; company_id: number | null; company: string | null; confidence: number; reason: string }[]
  records?: number; leads?: LeadEffect; recommendations?: SavedEffect | null; customers?: (ImportResult['customers'][number] & { added: string[] })[]
}
export interface FoundPerson {
  kind: 'contact' | 'record' | 'device' | 'address'; id: number; name: string | null; email: string | null; phone: string | null; role: string | null
  customer: 'theirs' | 'maybe' | null; company_id: number | null; company: string | null; source: string; purpose: string; keep_until: string | null; visits: number
}
export interface Score {
  records: number; companies: number; match_rate: number; false_merge_rate: number; joined_pairs: number; wrongly_joined_pairs: number
  cases: { case: string; kind: 'same' | 'different'; total: number; right: number; flagged: number }[]
  confidence: { band: string; joins: number; right: number }[]
}
type ScoreLine = Pick<Score, 'records' | 'match_rate' | 'false_merge_rate' | 'joined_pairs' | 'wrongly_joined_pairs'>
/** What happened to each record written differently from its company's main record. */
export interface AfterImport { joined: number; first: number; listed: number; missed: number; second_pages: number; look_alikes: number; look_alikes_questioned: number }
export interface RealNames { companies: number; pin_codes: number; sharing_an_office: number; records: number; match_rate: number; false_merge_rate: number; joined_pairs: number; wrongly_joined_pairs: number; same_company_pairs: number
  after_import: AfterImport; records_with_a_question: number }
export interface Accuracy { real_names: { now: RealNames; before: RealNames } | null; current: Score; previous: Score; after_import: AfterImport; in_batches: ScoreLine; other_sets: ScoreLine[] }
export interface SessionState { sign_in_required: boolean; person: { name: string; role: string } | null; can_change: boolean; can_manage: boolean }
export interface SearchResult { kind: 'company' | 'pin' | 'pin_unknown' | 'question'; question: string | null; pin_code: string | null; companies: Company[]; suggestions: string[]
  waiting: number; area: { place: string | null; near: { pin: string; companies: number } | null } | null
}

const get = <T,>(path: string) => (signal: AbortSignal) => apiRequest<T>(`/workspace/${path}`, signal)
export const loadChanges = (signal: AbortSignal, companyId?: number) =>
  apiRequest<{ items: RecommendationChange[] }>(`/workspace/changes${companyId ? `?company_id=${companyId}&limit=1` : '?limit=50'}`, signal)
export const loadStanding = (customer: string, product: string) => get<ProductStanding>(`customers/${customer}/products/${product}`)
export const loadVersion = get<{ version: string | null }>('version')
export const loadToday = get<Today>('today')
export const loadLeads = get<Discovery>('leads?include_purchases=false')
export const loadIndustryOrders = (params: string, signal: AbortSignal) =>
  apiRequest<IndustryOrderPage>('/workspace/industry-orders?' + params, signal)
export const loadData = get<DataSummary>('data')
export interface EvalMetric {
  value: number | null; numerator: number; denominator: number; definition: string
}
export interface EvalScopeMetrics {
  k: number; eligible_customers: number; customers_with_outcomes: number; customers_without_outcomes: number
  customers_with_predictions: number; customers_with_empty_predictions: number
  hit_customers: number; miss_customers: number; total_hits: number
  total_prediction_slots_all: number; total_prediction_slots_with_outcomes: number; total_outcome_products: number
  hit_rate_at_k: EvalMetric; precision_at_k: EvalMetric; recall_at_k: EvalMetric; coverage: EvalMetric
}
export interface EvalStrategy {
  id: string; label: string; description: string
  overall: EvalScopeMetrics; repeat: EvalScopeMetrics; first_time: EvalScopeMetrics
}
export interface EvalWorkedExample {
  company_id: number; company: string
  predicted: { id: number; name: string; score: number }[]
  purchased: { id: number; name: string; type: 'repeat' | 'first_time' }[]
  hits: string[]; misses: string[]
}
export interface WhatToSellEvaluation {
  status: 'ok' | 'insufficient_data'
  reason?: string
  scoring_policy?: string
  policy_version: string
  run_timestamp: string | null
  source_db?: string
  source_sha256?: string
  dataset_type: string
  is_synthetic: boolean
  supplier?: { id: number; name: string }
  top_k?: number
  cutoff?: string
  window_end?: string
  window_days?: number
  counts?: {
    eligible_customers: number; eligible_products: number; pre_cutoff_orders: number
    outcome_orders: number; customers_with_outcomes: number
    customers_with_repeat_outcomes: number; customers_with_first_time_outcomes: number
  }
  exclusions?: {
    post_cutoff_record_links: number; untrusted_record_links: number
    late_observed_pre_cutoff_orders: number; stored_opportunities_table_read: boolean
  }
  strategies: EvalStrategy[]
  hit_rates?: Record<string, Record<string, Record<'overall' | 'repeat' | 'first_time', EvalMetric>>>
  worked_examples: { hits: EvalWorkedExample[]; misses: EvalWorkedExample[] }
  reconstruction_gaps: string[]
  caveats: string[]
}
export const loadWhatToSellEvaluation = get<WhatToSellEvaluation>('evaluation/what-to-sell')
export const loadBrief = (id: string, sellSort: SellSort = 'score') =>
  get<Brief>(`customers/${encodeURIComponent(id)}${sellSort !== 'score' ? `?sell_sort=${sellSort}` : ''}`)
export type CustomerRow = Customer & { purchased: string[]; follow_up: string | null }
export const scheduleCustomer = (id: number, follow_up: string | null) =>
  send<{ follow_up: string | null }>('PUT', '/workspace/customers/' + id + '/follow-up', { follow_up })
export const loadCustomers = (params: string) => get<Info & { items: CustomerRow[]; counts: Partial<Record<Status, number>> }>(`customers?${params}`)
export const loadVisits = (params: string) => get<Visits>(`visits?${params}`)
export const searchWorkspace = (q: string) => apiRequest<SearchResult>(`/workspace/search?q=${encodeURIComponent(q)}`)

type AskAboutUndo = (added: LastImport) => Promise<boolean>
let askAboutUndo: AskAboutUndo | null = null
/** The page shell says how to ask. */
export const onUndoAtRisk = (ask: AskAboutUndo | null) => { askAboutUndo = ask }
/** Saving anything ends the chance to undo the last file, so ask first. Without a file to undo, nothing is asked. */
export async function sendCarefully<T>(...change: Parameters<typeof send>): Promise<T> {
  const added = askAboutUndo && await loadLastImport(new AbortController().signal).then((r) => r.import, () => null)
  if (added && !await askAboutUndo!(added)) throw new Error('Not saved. You can still undo your last file.')
  return send<T>(...change)
}
/** Send a change. Problems come back as a sentence the person can act on. */
export async function send<T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, minutes = 2): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method, headers: { 'Content-Type': 'application/json', 'X-NexTrace-Import': '1' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(minutes * 60_000),
    })
  } catch {
    throw new ApiError(minutes > 2 ? 'The connection was lost before the answer came. NexTrace may still be adding the file. Wait a few minutes, then choose it again: whatever was added is skipped.' : 'Could not reach NexTrace. Check that it is running, then look whether the change was saved before trying again.')
  }
  const answer: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = answer && typeof answer === 'object' && 'detail' in answer ? answer.detail : null
    throw new ApiError(typeof detail === 'string' ? detail : 'This was not saved. Check what you entered and try again.', response.status)
  }
  return answer as T
}
export const saveLead = (id: number, value: Omit<Pipeline, 'updated_at'>) => send<Pipeline>('PUT', `/workspace/leads/${id}`, value)
export const decide = (recordId: number, action: 'join' | 'separate' | 'move' | 'split', companyId: number | null, reason: string) =>
  sendCarefully<{ company_id: number | null; company: string | null }>('POST', `/workspace/review/${recordId}`, { action, company_id: companyId, reason })
export const keepApart = (items: { record_id: number; company_id: number }[]) =>
  sendCarefully<{ settled: number; already_decided: number; new_pages: number }>('POST', '/workspace/review/separate', { items })
export interface LastImport { kind: 'orders' | FileKind; count: number; companies: number; at: string }
export const loadLastImport = get<{ import: LastImport | null }>('last-import')
export const undoImport = () => send<LastImport>('POST', '/workspace/last-import/undo', undefined, 15)
export async function readExcel(file: File): Promise<{ text: string; sheet: string; other_sheets: string[] }> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/workspace/files/excel`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-NexTrace-Import': '1' }, body: file, signal: AbortSignal.timeout(15 * 60_000) })
  } catch { throw new ApiError('Could not reach NexTrace. Nothing was changed. Check that it is running, then choose the file again.') }
  const answer = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(typeof answer?.detail === 'string' ? answer.detail : 'This workbook could not be read. Save the sheet as CSV and choose that file.', response.status)
  return answer
}
export const checkOrders = (text: string) => send<OrderCheck>('POST', '/workspace/orders/check', { text }, 15)
export const importOrders = (text: string, warned = false) => (warned ? send : sendCarefully)<ImportResult & {receipt: FileReceipt}>('POST', '/workspace/orders/import', { text }, 120)
export const recordAnswer = (id: number, attribute: string, value: string) => sendCarefully<{ value: string }>('POST', `/workspace/customers/${id}/answers`, { attribute, value })
export const checkFile = (kind: FileKind, text: string) => send<FileCheck>('POST', `/workspace/files/${kind}/check`, { text }, 15)
export const importFile = (kind: FileKind, text: string, warned = false) => (warned ? send : sendCarefully)<FileResult & {receipt: FileReceipt}>('POST', `/workspace/files/${kind}/import`, { text }, 120)
export const sampleFileUrl = (kind: FileKind) => `${API_BASE_URL}/workspace/files/${kind}/sample?simple=true`
export const restartPractice = () => send<{ restarted: boolean }>('POST', '/workspace/practice/restart')
export const addEnquiry = (value: Record<string, string | number | null>, warned = false) => (warned ? send : sendCarefully)<ImportResult>('POST', '/workspace/enquiries', value)
export const setSource = (id: number, status: string) => sendCarefully<{ source: string; status: string; companies_affected: number; before: { high_priority_leads: number }; after: { high_priority_leads: number } }>('PUT', `/workspace/sources/${id}`, { status })
export const findPerson = (query: string) => send<{ items: FoundPerson[] }>('POST', '/workspace/people/find', { query })
export const deletePerson = (query: string, whole_customer: boolean) => sendCarefully<{ deleted_contacts: number; cleaned_records: number; deleted_visits: number; closed_customers: number }>('POST', '/workspace/people/delete', { query, whole_customer })
export const clearExpired = () => sendCarefully<{ deleted_contacts: number; deleted_visits: number }>('POST', '/workspace/people/expired')
export interface Connection {
  name: string; created: string; last_seen: string | null; last_kind: 'orders' | 'visits' | 'records' | null; last_added: number | null; last_refused: number | null
  added: number; state: 'waiting' | 'working' | 'refused' | 'quiet'; silent_days: number | null
}
export const loadConnections = get<{ items: Connection[] }>('connections')
export const addConnection = (name: string) => send<{ name: string; key: string }>('POST', '/workspace/connections', { name })
export const removeConnection = (name: string) => send<{ removed: string }>('POST', '/workspace/connections/remove', { name })
export const signIn = (name: string, password: string) => send<SessionState>('POST', '/session', { name, password })
export const signOut = () => send<SessionState>('DELETE', '/session')
export const loadSession = (signal: AbortSignal) => apiRequest<SessionState>('/session', signal)
export const loadReview = get<Info & { confirmed:number; items: ReviewItem[]; kept_apart: ReviewItem[]; value_waiting_paise: string }>('review')
export const loadAccuracy = get<Accuracy>('accuracy')
export const loadProducts = get<{ items: { id: number; name: string; category: string }[] }>('products')
export const loadAnswer = (q: string) => get<Info & { title: string | null; ignored: string[]; corrected: { typed: string; used: string }[]; missing: string | null; order: string | null; items: Visits['items'] }>(`ask?q=${encodeURIComponent(q)}`)
export const validationSampleUrl = `${API_BASE_URL}/workspace/orders/sample`
export const sampleOrdersUrl = validationSampleUrl + '?simple=true'
export const loadInfo = get<Info & { supplier_id: string | null; practice: boolean }>('info')
