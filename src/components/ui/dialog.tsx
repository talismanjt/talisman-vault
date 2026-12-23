import { AlertDialog as Alert, Dialog as Modal } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

function Overlay({ className, ...props }: ComponentProps<typeof Modal.Overlay>) {
  return <Modal.Overlay data-slot="dialog-overlay" className={cn('dialog-overlay', className)} {...props} />
}

function Content({ className, ...props }: ComponentProps<typeof Modal.Content>) {
  return <Modal.Content data-slot="dialog-content" className={cn('dialog-content', className)} {...props} />
}

function AlertOverlay({ className, ...props }: ComponentProps<typeof Alert.Overlay>) {
  return <Alert.Overlay data-slot="alert-dialog-overlay" className={cn('dialog-overlay', className)} {...props} />
}

function AlertContent({ className, ...props }: ComponentProps<typeof Alert.Content>) {
  return <Alert.Content data-slot="alert-dialog-content" className={cn('dialog-content', className)} {...props} />
}

// Keep the portal explicit: the reader and Planner mount nested confirmations.
export const Dialog = {
  Root: Modal.Root, Trigger: Modal.Trigger, Portal: Modal.Portal, Overlay, Content,
  Title: Modal.Title, Description: Modal.Description, Close: Modal.Close,
}
export const AlertDialog = {
  Root: Alert.Root, Portal: Alert.Portal, Overlay: AlertOverlay, Content: AlertContent,
  Title: Alert.Title, Description: Alert.Description, Action: Alert.Action, Cancel: Alert.Cancel,
}
