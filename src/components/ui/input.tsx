import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

// shadcn/ui Input, adapted to the workspace's control and focus tokens.
export function Input({ className, type, ...props }: ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-10 w-full min-w-0 rounded-md border border-[var(--border-control)] bg-[var(--inset)] px-3 py-1 text-base text-foreground selection:bg-primary selection:text-primary-foreground placeholder:text-[var(--muted)] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        className,
      )}
      {...props}
    />
  )
}
