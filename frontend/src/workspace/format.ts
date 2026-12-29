import { useEffect } from 'react'

/** Paise to a short Indian-format amount, e.g. ₹19.7 L or ₹1.3 Cr. */
export function rupees(paise: string | number): string {
  const value = Number(paise) / 100
  const short = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 1 })
  if (value >= 1e7) return `₹${short(value / 1e7)} Cr`
  if (value >= 1e5) return `₹${short(value / 1e5)} L`
  return `₹${Math.round(value).toLocaleString('en-IN')}`
}
/** The date in India. An order dated 1 December is stored as 30 November 18:30 UTC, so the UTC date would be a day early. */
export const day = (value: string | null) =>
  value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : 'Not known'
/** The same date for a spreadsheet, such as 2026-12-01. */
export const isoDay = (value: string | null) => value ? new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : ''
export const ago = (days: number) => days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
/** A moment in Indian time, such as 27 Dec, 14:30. */
export const moment = (value: string) =>
  new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
export const place = (c: { city: string | null; state: string | null }) =>
  [c.city, c.state].filter(Boolean).join(', ') || 'Location unknown'
/** The industry, saying so when it is only a guess from the company's name. */
export const industryOf = (c: { industry: string | null; industry_guessed?: boolean }) => c.industry && c.industry_guessed ? `Probably ${c.industry.toLowerCase()}` : c.industry
/** Industry and place, leaving out what is not known. */
export const about = (c: { industry: string | null; industry_guessed?: boolean; city: string | null; state: string | null }) =>
  [industryOf(c), place(c)].filter(Boolean).join(' · ')
export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} · NexTrace` }, [title])
}

export function exact(value: string) {
  const paise = BigInt(value)
  return '₹' + (paise / 100n).toLocaleString('en-IN') + '.' + String(paise % 100n).padStart(2, '0')
}

export function compact(value: string) {
  const paise = BigInt(value)
  const lakh = 10_000_000n, crore = 100n * lakh
  if (paise < lakh) return exact(value)
  const unit = paise >= crore ? crore : lakh
  const hundredths = (100n * paise + unit / 2n) / unit
  return exact(String(hundredths)) + (unit === crore ? ' Cr' : ' L')
}
/** When a record happened. Order files give a day without a time, stored as midnight in India, so no time is shown for those. */
export const happenedAt = (value: string) => new Date(value).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' }) === '00:00:00' ? day(value) : moment(value)
