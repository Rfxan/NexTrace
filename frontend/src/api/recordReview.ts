import { apiRequest } from './client'
import { send, sendCarefully, type SavedEffect, type LeadEffect } from './workspace'

export type Key = 'name'|'gstin'|'phone'|'email'|'domain'|'address'|'pin'
export type Example = Record<Key,string>
export type Row = Record<Key|'city'|'industry',string|null> & {
  id:number; source:string; company_id:number|null; company:string|null
  explanation:string|null; method:string|null; confidence_status:string|null
}
export type Action = 'join'|'move'|'split'|'separate'
export interface Evidence {
  score:number
  status:'accepted'|'rejected'|'needs_review'
  reasons:{components:Record<string,number>; gstin_conflict:boolean; rule:string; name_match:string; gstin_match:string; common_name:boolean; apart:boolean}
  normalized:Record<string,string|null>[]
  trace:{base:number; multiplier:number; floor:boolean; limit:number; conflict_cap:number|null}
}
type Summary = {orders:number; records:number; paise:string}
export interface Comparison extends Evidence {
  records:[Row,Row]; actions:Action[]; block:string|null; paired:string|null
  subject:Summary; peer_sales:Summary; target:Summary; combined:Summary; retained:Row[]
  same:boolean; moving:boolean; token:string; incoming:number[]
}
export interface DecisionResult {
  recommendations: SavedEffect|null; leads: LeadEffect
  record_id:number; peer:number; action:Action; affected_ids:number[]
  company_id:number|null; company:string|null
  companies:{before:{orders:number;value_paise:string}|null; id:number; name:string; orders:number; value_paise:string}[]
}
export type JoinedCountFilter = 'all'|'2'|'3plus'|'review'
export interface JoinedGroup {
  company_id:number; company:string; city:string|null; industry:string|null
  record_count:number; source_count:number; sources:string[]
  needs_review:boolean; verification_status:string; records:Row[]
}
export interface JoinedGroupsPage {
  items:JoinedGroup[]; more:boolean; total:number
  counts:{all:number; two:number; three_plus:number; review:number}
}
export interface HistoryEvent {
  at:string; action:string; manual:boolean; records:Row[]; reason:string|null
  rule:string|null; result:number|null; reviewer?:string|null; original:number
}
export interface HistoryPage {
  items:HistoryEvent[]; more:boolean; total:number; counts:Record<string,number>
}
type Page<T>={items:T[];more:boolean}
export const compare = (a:number,b:number,signal:AbortSignal) =>
  apiRequest<Comparison>(`/workspace/identity/compare?left=${a}&right=${b}`,signal)
export const lookup = (q:string,joined:boolean,offset:number) =>
  send<Page<Row>>('POST','/workspace/identity/search',{q,joined,offset})
export const joinedGroups = (q:string,count_filter:JoinedCountFilter,offset:number) =>
  send<JoinedGroupsPage>('POST','/workspace/identity/joined-groups',{q,count_filter,offset})
export const historyPage = (
  offset:number, action:string, signal:AbortSignal,
  opts?:{q?:string; origin?:'manual'|'automatic'|''; date_from?:string; date_to?:string}
) => {
  const p = new URLSearchParams({offset:String(offset)})
  if (action) p.set('action', action)
  if (opts?.q?.trim()) p.set('q', opts.q.trim())
  if (opts?.origin) p.set('origin', opts.origin)
  if (opts?.date_from) p.set('date_from', opts.date_from)
  if (opts?.date_to) p.set('date_to', opts.date_to)
  return apiRequest<HistoryPage>('/workspace/identity/history?' + p.toString(), signal)
}
export const simulate = (examples:Example[]) => send<Evidence>('POST','/workspace/identity/try',examples)
export const saveDecision = (view:Comparison,action:Action,reason:string) =>
  sendCarefully<DecisionResult>('POST','/workspace/review/'+view.records[0].id,{
    action,reason,peer:view.records[1].id,company_id:view.records[1].company_id,token:view.token,
  })

export const fields = {name:'Company name', gstin:'GSTIN', phone:'Phone', email:'Email', domain:'Domain', address:'Address', pin:'PIN code'} as const
