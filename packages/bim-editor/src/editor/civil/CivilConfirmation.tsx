// SPDX-License-Identifier: Apache-2.0
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../../ui/alert-dialog'

/** Mount only while a decision is pending. Native Cancel, Escape and focus return
 * work the same way as in the editor's linked models and sheet tools. */
export function CivilConfirmation({ title, description, confirmLabel, onConfirm, onCancel, disabled, destructive }: {
  title: string
  description: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  disabled?: boolean
  destructive?: boolean
}) {
  return <AlertDialog open onOpenChange={open => { if (!open) onCancel() }}>
    <AlertDialogContent className="max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]" onKeyDown={event => event.stopPropagation()}>
      <AlertDialogHeader>
        <AlertDialogTitle className="break-words">{title}</AlertDialogTitle>
        <AlertDialogDescription className="break-words">{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction disabled={disabled} variant={destructive ? 'destructive' : 'default'} onClick={event => {
          event.preventDefault()
          onConfirm()
        }}>{confirmLabel}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}
