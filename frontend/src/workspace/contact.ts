import type { Brief } from '../api/workspace'

export const blank = { customer_name: '', phone: '', email: '', gstin: '', address: '', pin_code: '', product_id: '' }
/** One of the customer's own records, so a new record is matched the usual way and not forced onto them. */
export function known({ company: c, records }: Pick<Brief, 'company' | 'records'>): typeof blank {
  const r = records.find((x) => x.email && x.phone) ?? records.find((x) => x.email || x.phone || x.gstin)
  return { ...blank, customer_name: r?.name ?? c.name, phone: r?.phone ?? '', email: r?.email ?? '', gstin: r?.gstin ?? '', pin_code: r?.pin_code ?? c.pin_code ?? '' }
}
