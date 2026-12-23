import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

const buttonVariants = cva('', {
  variants: {
    variant: {
      primary: 'button-primary',
      outline: 'button-outline',
      ghost: 'button-ghost',
      destructive: 'button-destructive',
      item: 'button-item',
      link: 'button-link',
    },
    size: {
      default: '',
      lg: 'button-lg',
      icon: 'button-icon',
    },
  },
  defaultVariants: { variant: 'outline', size: 'default' },
})

interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export function Button({ asChild, variant, size, className, type, ...props }: ButtonProps) {
  const Component = asChild ? Slot.Root : 'button'
  return (
    <Component
      data-slot="button"
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(variant !== 'item' && variant !== 'link' && 'button inline-flex items-center justify-center gap-2',
        buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}
