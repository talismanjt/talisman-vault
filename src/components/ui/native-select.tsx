import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

interface NativeSelectProps extends ComponentProps<'select'> {
  readonly controlSize?: 'default' | 'lg'
}

// Keep the native element as the ref and form target, including for empty options.
export function NativeSelect({ className, controlSize = 'default', ...props }: NativeSelectProps) {
  return <select data-slot="native-select" data-size={controlSize}
    className={cn('control-field', className)} {...props} />
}
