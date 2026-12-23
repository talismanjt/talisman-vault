import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

type ChoiceProps = Omit<ComponentProps<'input'>, 'type'>

// Native form controls preserve checked state, label activation and radio arrow keys.
export function Checkbox({ className, ...props }: ChoiceProps) {
  return <input data-slot="checkbox" type="checkbox" className={cn('choice', className)} {...props} />
}

export function Radio({ className, ...props }: ChoiceProps) {
  return <input data-slot="radio" type="radio" className={cn('choice', className)} {...props} />
}
