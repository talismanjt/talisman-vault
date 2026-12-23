import { Tabs as Primitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { Button } from './button'

function List({ className, ...props }: ComponentProps<typeof Primitive.List>) {
  return <Primitive.List data-slot="tabs-list" className={cn('tabs-list', className)} {...props} />
}

function Trigger({ children, ...props }: ComponentProps<typeof Primitive.Trigger>) {
  return (
    <Primitive.Trigger {...props} asChild>
      <Button variant="ghost" data-slot="tabs-trigger">{children}</Button>
    </Primitive.Trigger>
  )
}

export const Tabs = { Root: Primitive.Root, List, Trigger, Content: Primitive.Content }
