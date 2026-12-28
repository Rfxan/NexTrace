/** The service words its reasons with care. These say the same thing in everyday words. */
const many = (n: string, one: string, more = `${one}s`) => `${n} ${n === '1' ? one : more}`
const rules: [RegExp, (n: string) => string][] = [
  [/^(\d+) completed purchases in the selected attribution/, (n) => `Bought it ${many(n, 'time')} before.`],
  [/^(\d+) completed purchases from other known/, (n) => `Bought it ${many(n, 'time')} from another supplier.`],
  [/^(\d+) recorded product interactions/, (n) => `Looked at it ${many(n, 'time')} online. That is interest, not an order.`],
  [/^(\d+) applicable (?:selected-product )?requirement matches/, (n) => `${many(n, 'match', 'matches')} with their projects, judged by product type. Check that it suits them.`],
  [/^(\d+) observed interactions with selected/, (n) => `Looked at these products ${many(n, 'time')} online. That is interest, not an order.`],
  [/^(\d+) retained supplier-specific suggestions/, (n) => `${many(n, 'saved suggestion')} for these products.`],
  [/^(\d+) completed selected-supplier orders/, (n) => `${many(n, 'order')} with this supplier for these products.`],
  [/^(\d+) completed orders from other known/, (n) => `${many(n, 'order')} with other suppliers for these products.`],
  [/^(\d+) orders have an unknown seller/, (n) => `${many(n, 'order')} with no seller recorded, so we cannot say who sold ${n === '1' ? 'it' : 'them'}.`],
  [/^An applicable retained legacy evaluation/, () => 'An earlier saved suggestion included it. No supplier was recorded with it.'],
  [/^No completed purchase in the selected attribution/, () => 'Not bought yet, and other evidence suggests they may need it.'],
  [/^Completed records with unknown sellers/, () => 'Some orders have no seller recorded, so they may already buy it.'],
  [/^(?:Insufficient selected-product support|No selected-product engagement)/, () => 'Not enough evidence to suggest anything.'],
]
export function plainReason(text: string) {
  for (const [pattern, say] of rules) { const found = pattern.exec(text); if (found) return say(found[1]) }
  return text
}
