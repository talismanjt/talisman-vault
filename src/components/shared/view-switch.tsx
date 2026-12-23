import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

interface ViewSwitchProps<T extends string> {
  readonly label: string
  readonly options: readonly T[]
  readonly value: T
  readonly onChange: (value: T) => void
}

export function ViewSwitch<T extends string>({ label, options, value, onChange }: ViewSwitchProps<T>) {
  const picker = useRef<HTMLSelectElement>(null)
  const selected = useRef<HTMLButtonElement>(null)
  function select(next: string) {
    const match = options.find(option => option === next)
    if (match !== undefined && match !== value) onChange(match)
  }
  return (
    <>
      <ToggleGroup className="view-switch" type="single" aria-label={label} value={value} onValueChange={select}
        onBlur={event => {
          if (!event.relatedTarget && !event.currentTarget.checkVisibility()) picker.current?.focus()
        }}>
        {options.map(option => (
          <ToggleGroupItem key={option} value={option} asChild>
            <Button ref={option === value ? selected : undefined} variant="ghost">{option}</Button>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <NativeSelect ref={picker} className="view-picker" controlSize="lg" aria-label={label} value={value}
        onBlur={event => {
          if (!event.relatedTarget && !event.currentTarget.checkVisibility()) selected.current?.focus()
        }}
        onChange={event => select(event.currentTarget.value)}>
        {options.map(option => <option key={option}>{option}</option>)}
      </NativeSelect>
    </>
  )
}
