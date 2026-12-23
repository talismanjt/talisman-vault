import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

// shadcn/ui Input, adapted to the workspace's control and focus tokens.
interface InputProps extends ComponentProps<'input'> {
  readonly controlSize?: 'default' | 'lg'
}

export function Input({ className, type, controlSize = 'lg', ...props }: InputProps) {
  return (
    <input
      type={type}
      data-slot="input"
      data-size={controlSize}
      className={cn(
        'control-field w-full selection:bg-primary selection:text-primary-foreground placeholder:text-[var(--muted)]',
        className,
      )}
      {...props}
    />
  )
}
