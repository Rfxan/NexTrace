import { readExcel, type Visits } from '../api/workspace'
import { isoDay } from './format'

/** The list as a spreadsheet for calling or marketing. Company details only, no personal data. */
export function saveList(items: Visits['items'], name = 'nextrace-list') {
  const cell = (value: string | number | null) => { const text = String(value ?? ''); return `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"` }
  const rows = [['Company', 'City', 'State', 'PIN code', 'Industry', 'Status', 'Buying stage', 'Orders', 'Value (Rs)', 'Last order', 'Why now'],
    ...items.map((r) => [r.name, r.city, r.state, r.pin_code, r.industry, r.status, r.stage ?? 'Unknown', r.order_count, Number(r.value_paise) / 100, isoDay(r.last_order), r.context])]
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((row) => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }))
  link.download = `${name}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export const FILE_TYPES = '.csv,.xlsx,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export interface Chosen { name: string; text: string; note?: string }

/** A chosen CSV or Excel file as text. */
export async function readChosen(file: File): Promise<Chosen> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const { text, sheet, other_sheets: others } = await readExcel(file)
    return { name: file.name, text, note: others.length ? `Only the first sheet, “${sheet}”, was read. Not read: ${others.join(', ')}.` : undefined }
  }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is an older Excel file (.xls), or one with a password. In Excel, choose Save As, then .xlsx or CSV, and use that file.')
  return { name: file.name, text: decode(bytes) }
}

/** Text however Excel saved it: UTF-8, UTF-16 or the older Windows encoding. */
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
}
