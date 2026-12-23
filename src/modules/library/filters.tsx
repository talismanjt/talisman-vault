import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { SearchField } from '@/components/shared/search-field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/choice'
import { NativeSelect } from '@/components/ui/native-select'
import { facets, sorts, sourceCollections, type Filters, type indexNotes } from './catalog'
import { humanScopes, queryLimit, scopes } from './preferences'

const labels = { folder: 'Folder', type: 'Type', topic: 'Topic', tag: 'Tag', status: 'Status' }
const allLabels = { folder: 'All folders', type: 'All types', topic: 'All topics', tag: 'All tags', status: 'All statuses' }

interface LibraryFiltersProps {
  human: boolean
  homeActions?: ReactNode
  showPaths: boolean
  onShowPaths: (value: boolean) => void
  filters: Filters
  index: ReturnType<typeof indexNotes>
  recentCount: number
  bookmarkCount: number
  search: RefObject<HTMLInputElement | null>
  onChange: (patch: Partial<Filters>) => void
  onResults: () => void
}

export function LibraryFilters({ human, homeActions, showPaths, onShowPaths, filters, index, recentCount,
  bookmarkCount, search, onChange, onResults }: LibraryFiltersProps) {
  const [expanded, setExpanded] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const { query, scope, sort } = filters
  const counts = [index.rows.length, recentCount, bookmarkCount, index.sourceCount, index.personalCount]
  const sources = scope === 'Source materials'
  const available = facets.filter(key => !sources || key !== 'type')
  const active = available.filter(key => filters[key])
  const recent = scope === 'Recents'
  const Chevron = expanded ? ChevronUp : ChevronDown
  const collection = sources && sourceCollections.find(([, type]) => type === filters.type)
  const placeholder = human ? `Search ${(collection ? collection[0] : scope).toLowerCase()}…` : 'Search notes and metadata…'
  const sortPicker = (
    <NativeSelect aria-label="Sort library" disabled={recent} value={recent ? 'Last opened first' : sort}
      onChange={event => onChange({ sort: event.target.value })}>
      {recent ? <option>Last opened first</option> : sorts.map(label => <option key={label}>{label}</option>)}
    </NativeSelect>
  )

  return (
    <div className="library-filters">
      <div className={homeActions ? 'library-home-tools' : `library-toolbar${sources ? ' library-sources' : ''}`}>
        <SearchField className="library-search" ref={search} aria-label="Search library" placeholder={placeholder}
          controlSize={homeActions ? 'lg' : 'default'}
          value={query} maxLength={queryLimit} onChange={event => onChange({ query: event.target.value })}
          onKeyDown={event => {
            if (!event.nativeEvent.isComposing && (event.key === 'ArrowDown' || event.key === 'Enter')) {
              event.preventDefault()
              onResults()
            }
          }} />
        {homeActions ?? <>
          <NativeSelect aria-label={sources ? 'Source collection' : 'Browse library'}
            value={sources ? filters.type : scope} onChange={event => {
              const value = event.target.value
              if (sources) onChange({ type: value })
              else onChange(value === 'Source materials' ? { scope: value, type: '' } : { scope: value })
            }}>
            {sources ? <>
              <option value="">All sources · {index.sourceCount}</option>
              {sourceCollections.map(([name, type]) =>
                <option key={type} value={type}>{name} · {index.counts.get(type) ?? 0}</option>)}
            </> : (human ? humanScopes : scopes).map((label, i) =>
              <option value={label} key={label}>{label} · {counts[i]}</option>)}
          </NativeSelect>
          {!sources && sortPicker}
          <Button ref={trigger} aria-label="Filters" aria-description={`${active.length} active`}
            aria-controls={panelId} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <span>Filters{active.length > 0 && ` (${active.length})`}</span>
            <Chevron aria-hidden="true" />
          </Button>
        </>}
      </div>
      {!homeActions && <div id={panelId} hidden={!expanded} role="group" aria-label="Library filters"
        onKeyDown={event => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
          setExpanded(false)
          trigger.current?.focus()
        }}>
        {expanded && <>
          <div className="library-facets">
            {available.map(key => (
              <NativeSelect key={key} aria-label={`Filter by ${key}`} value={filters[key]}
                onChange={event => onChange({ [key]: event.target.value })}>
                <option value="">{allLabels[key]}</option>
                {filters[key] && !index[key].includes(filters[key]) && <option value={filters[key]}>{filters[key]} (missing)</option>}
                {index[key].map(value => <option key={value}>{value}</option>)}
              </NativeSelect>
            ))}
            {sources && sortPicker}
          </div>
          {human && <label className="library-path-switch">
            <Checkbox checked={showPaths} onChange={event => onShowPaths(event.target.checked)} />Show paths
          </label>}
        </>}
      </div>}
      {active.length > 0 && <div className="library-active-filters" role="group" aria-label="Active filters">
        {active.map(key => {
          const label = `${labels[key]}: ${filters[key]}`
          return <Button key={key} aria-label={`Remove ${label}`} title={`Remove ${label}`} onClick={() => {
            onChange({ [key]: '' })
            trigger.current?.focus()
          }}>
            <span>{label}</span><X aria-hidden="true" />
          </Button>
        })}
      </div>}
    </div>
  )
}
