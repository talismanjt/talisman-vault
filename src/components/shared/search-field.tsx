import { Search } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type SearchFieldProps = Omit<ComponentProps<typeof Input>, 'type'>

export function SearchField({ className, controlSize = 'default', ...props }: SearchFieldProps) {
  return (
    <span className={cn('search-control', className)}>
      <Search size={16} aria-hidden="true" />
      <Input type="search" controlSize={controlSize} {...props} />
    </span>
  )
}
