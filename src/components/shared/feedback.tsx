import { CircleAlert } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function EmptyState({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('empty-copy', className)} {...props} />
}

export function ErrorMessage({ children, className, ...props }: ComponentProps<'p'>) {
  return (
    <p className={cn('error-message', className)} role="alert" {...props}>
      <CircleAlert aria-hidden="true" size={16} />
      <span>{children}</span>
    </p>
  )
}
