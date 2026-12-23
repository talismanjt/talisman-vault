import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

interface FilterGroupProps<T extends string> {
  label: string
  options: readonly T[]
  value: T
  onChange: (option: T) => void
  format?: (option: T) => string
}

// Preserve pressed buttons, a keyboard focus stop and one required selection.
export function FilterGroup<T extends string>({ label, options, value, onChange, format }: FilterGroupProps<T>) {
  return (
    <ToggleGroup type="multiple" value={[value]} aria-label={label}>
      {options.map(option => (
        <ToggleGroupItem key={option} value={option} asChild>
          <Button variant="ghost" onClick={() => onChange(option)}>{format ? format(option) : option}</Button>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
