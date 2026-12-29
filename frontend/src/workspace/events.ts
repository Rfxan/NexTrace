import { addEnquiry, checkFile, checkOrders, importFile, importOrders, type Brief, type ProductStanding, type SavedEffect } from '../api/workspace'
import { known } from './contact'

export const events = [
  { id: 'quote', name: 'Quote request', help: 'They asked for a price.' },
  { id: 'enquiry', name: 'Enquiry', help: 'They asked about it on your website.' },
  { id: 'view', name: 'Product view', help: 'They opened its page on your website.' },
  { id: 'order', name: 'Purchase', help: 'A completed invoice from you.' },
  { id: 'record', name: 'Public record', help: 'A tender, project or news item about them.' },
  { id: 'price', name: 'Price change', help: 'A new price in your product list.' },
] as const
export type EventId = (typeof events)[number]['id']
export interface Details { number: string; quantity: string; title: string; type: string; source: string; price: string }
/** `note` says why the record did not count, in the words of the checks that turned it down. */
export interface Saved { effect: SavedEffect | null; undo: boolean; note: string; when: string }

const line = (...cells: (string | number)[]) => cells.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(',')
const file = (heads: string[], ...cells: (string | number)[]) => `${heads.join(',')}\n${line(...cells)}\n`
const nothing: SavedEffect = { items: [], compared: 0, not_compared: 0 }

/** Saves one record the way a person would: the enquiry form, or a one-line file that is checked and then imported. */
export async function saveEvent(kind: EventId, brief: Pick<Brief, 'company' | 'records'>, product: ProductStanding, d: Details): Promise<Saved> {
  const who = known(brief), at = product.input_cutoff
  const [y, m, dd] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(at)).split('-'), today = `${dd}-${m}-${y}`
  if (kind === 'quote') return { effect: (await addEnquiry({ ...who, product_id: product.product_id }, true)).recommendations ?? null, undo: false, note: '', when: at }
  if (kind === 'order') {
    const text = file(['Order No', 'Date', 'Customer', 'GSTIN', 'Mobile', 'Email', 'PIN', 'Item', 'Qty'], d.number, today, who.customer_name, who.gstin, who.phone, who.email, who.pin_code, product.product, d.quantity)
    const check = await checkOrders(text)
    if (!check.orders) return { effect: nothing, undo: false, note: check.already_imported ? `Invoice ${d.number} is already saved, so it counts once.` : check.problems[0]?.message ?? 'This invoice could not be read.', when: at }
    return { effect: (await importOrders(text, true)).recommendations ?? null, undo: true, note: '', when: at }
  }
  const visit = kind === 'view' || kind === 'enquiry', sort = visit ? 'visits' : kind === 'record' ? 'records' : 'products'
  const text = visit ? file(['Visit ID', 'Time', 'Action', 'Email', 'Product'], `live-${at}-${product.product_id}-${kind}`, at, kind, who.email, product.product)
    : kind === 'record' ? file(['Company', 'Type', 'Title', 'Date', 'Source', 'Product type', 'GSTIN', 'Email', 'Phone', 'PIN code'], who.customer_name, d.type, d.title, today, d.source, product.category, who.gstin, who.email, who.phone, who.pin_code)
      : file(['Name', 'SKU', 'Price'], product.product, product.sku, d.price)
  const check = await checkFile(sort, text)
  if (!check.rows) return { effect: nothing, undo: false, note: check.already_imported ? 'This record is already saved, so it counts once.' : check.problems[0]?.message ?? 'Nothing in this record is new.', when: at }
  const result = await importFile(sort, text, true)
  const note = kind === 'price' ? 'Saved. Price is never part of the score.' : result.company_ids.includes(brief.company.id) ? ''
    : 'Saved, but it could not be tied to this customer with enough certainty, so it does not count for them.'
  return { effect: result.recommendations ?? null, undo: true, note, when: at }
}
