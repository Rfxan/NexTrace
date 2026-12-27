import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { loadAnswer } from '../api/workspace'
import { useApi } from '../hooks/useApi'
import { useWorkspace } from '../hooks/useWorkspace'
import { CompanyRows } from './CompanyRows'
import { saveList } from './files'
import { place, rupees, useTitle } from './format'
import { Empty, Heading, Loaded, Notice } from './parts'
import { SearchBox } from './SearchBox'

export default function AskPage() {
  const q = useSearchParams()[0].get('q') ?? ''
  useTitle(q || 'Search')
  const { refreshVersion, refresh } = useWorkspace()
  const load = useMemo(() => loadAnswer(q || ' '), [q])
  const state = useApi(`ask:${q}:${refreshVersion}`, load)
  return <>
    <SearchBox key={q} start={q || ' '} />
    <Loaded state={state} retry={refresh}>{({ title, ignored, corrected, missing, order, items }) => title ? <>
      <Heading title={title}>{items.length} {items.length === 1 ? 'company' : 'companies'}{items.length > 1 && `, ${order}`}.
        {corrected.map(({ typed, used }) => ` Read “${typed}” as “${used}”.`)}
        {missing && items.length > 0 && ` Nobody on record in ${missing}.`}</Heading>
      {ignored.length > 0 && <Notice tone="warn">Not understood, so this list ignores it: <b>{ignored.join(', ')}</b></Notice>}
      {items.length > 0 && <p className="ws-save"><button className="ws-plain" onClick={() => saveList(items, title.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}>Download list</button></p>}
      {items.length ? <CompanyRows key={q} rows={items.map((row) => ({ ...row, line: `${place(row)} · ${row.context}`, amount: rupees(row.value_paise) }))} />
        : missing ? <Empty title={`No companies on record in ${missing}`}>Your data has nobody there yet. Try a nearby city or state.</Empty>
          : <Empty title="No companies match">Everything in the question was understood, but no company fits all of it. Try leaving one part out.</Empty>}
    </> : <Empty title="That question was not understood">Ask about a company, place, product or status, such as “who should I call today” or “customers in Pune with no order in 90 days”.</Empty>}</Loaded>
  </>
}
