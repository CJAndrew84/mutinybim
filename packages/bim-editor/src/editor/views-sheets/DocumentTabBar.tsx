'use client'

import { TooltipHint } from '../../ui/tooltip'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { Button, ScrollStrip, cn } from '@permitzip/bim-ui'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../../ui/dropdown-menu'
import Box from 'lucide-react/icons/box'
import Check from 'lucide-react/icons/check'
import ChevronDown from 'lucide-react/icons/chevron-down'
import FileText from 'lucide-react/icons/file-text'
import LayoutDashboard from 'lucide-react/icons/layout-dashboard'
import PanelsTopLeft from 'lucide-react/icons/panels-top-left'
import Scan from 'lucide-react/icons/scan'
import DraftingCompass from 'lucide-react/icons/drafting-compass'
import X from 'lucide-react/icons/x'
import { pdfDrop } from './pdf-tabs'
import { openItemKey, type DocumentTabText } from './document-tabs'
import type { OpenItem } from './types'
import type { WorkflowDocument } from '../contributions/types'

export interface DocumentTab extends DocumentTabText {
  readonly item: OpenItem
}

/** Add-on documents live in the workflow, outside the model's persisted view list. */
type WorkflowDocumentTab = Pick<WorkflowDocument, 'id' | 'title' | 'active' | 'dirty' | 'activate' | 'close'>

interface VisibleTab extends DocumentTabText {
  readonly key: string
  readonly icon: typeof Box
  readonly sheet?: boolean
  readonly dirty?: boolean
  readonly activate: () => void
  readonly close?: () => void
}

function tabIcon(item: OpenItem) {
  return item.kind === 'hub' ? LayoutDashboard : item.kind === 'pdf' || item.kind === 'sheet' ? FileText : item.kind === 'view' ? PanelsTopLeft : item.mode === '3d' ? Box : Scan
}

/**
 * The open sheets and views, in the order they were opened, on the band above
 * the drawing. Click one to show it. The last one stays.
 */
export function DocumentTabBar({
  tabs,
  active,
  onActivate,
  onDropFile,
  onClose,
  workflow,
}: {
  readonly workflow?: WorkflowDocumentTab | null
  readonly tabs: readonly DocumentTab[]
  readonly active: OpenItem
  readonly onDropFile?: (item: OpenItem) => void
  readonly onActivate: (item: OpenItem) => void
  readonly onClose: (item: OpenItem) => void
}) {
  // Keep the model's last view available as a return target, even while the
  // workflow is frontmost. The strip and compact menu share this same list.
  const shown: VisibleTab[] = tabs.map(({ item, ...labels }) => ({
    ...labels, key: openItemKey(item), icon: tabIcon(item), sheet: item.kind === 'sheet',
    activate: () => onActivate(item),
    ...(tabs.length > 1 ? { close: () => onClose(item) } : {}),
  }))
  if (workflow) shown.push({
    ...workflow, key: 'workflow:' + workflow.id, label: workflow.title, kindLabel: 'Design', icon: DraftingCompass,
  })
  const activeKey = workflow?.active ? 'workflow:' + workflow.id : openItemKey(active)
  const current = shown.find(tab => tab.key === activeKey)
  const activeRef = useRef<HTMLDivElement | null>(null)
  const activeButton = useRef<HTMLButtonElement | null>(null)
  const restoreFocus = useRef(false)
  // A keyboard close removes the focused button, even for a background document.
  // Wait for the parent to choose the remaining document before restoring focus.
  useLayoutEffect(() => {
    if (!restoreFocus.current) return
    restoreFocus.current = false
    activeButton.current?.focus()
  }, [shown.length])
  useEffect(() => {
    const node = activeRef.current
    if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeKey])

  return (
    <>
      <ScrollStrip {...pdfDrop(onDropFile ?? onActivate)} className="max-sm:hidden" label="open documents" role="group" aria-label="Open sheets and views" data-testid="document-tabs" rowClassName="gap-1 px-1.5">
        {shown.map((tab) => {
          const { key, icon: Icon, close } = tab
          const on = key === activeKey
          return (
            <div
              key={key}
              ref={on ? activeRef : undefined}
              className={cn('flex h-9 max-w-52 shrink-0 items-center rounded-(--mutiny-radius) px-1', on && 'max-w-80 bg-(--mutiny-subtle)')}
              data-testid={`document-tab-${key}`}
              data-active={on ? 'true' : 'false'}
            >
              <TooltipHint text={tab.title}>
                <Button
                  type="button"
                  ref={on ? activeButton : undefined}
                  data-sheet-link={tab.sheet ? '' : undefined}
                  aria-current={on ? 'page' : undefined}
                  variant="ghost"
                  size="sm"
                  className={cn('h-7 min-w-0 flex-1 justify-start gap-2 px-2 text-xs', on ? 'font-semibold hover:bg-transparent' : 'text-muted-foreground')}
                  onClick={() => tab.activate()}
                >
                  <Icon aria-hidden className={cn("size-3.5", on && "text-(--mutiny-accent)")} />
                  <span className="sr-only">{tab.kindLabel}</span>
                  <span className={tab.sheet ? 'shrink-0' : 'truncate'}>{tab.label}</span>
                  {tab.dirty && <span className="size-1.5 shrink-0 rounded-full bg-(--mutiny-warning)"><span className="sr-only">Unapplied changes</span></span>}
                  {on && tab.sheet && <span aria-hidden className="hidden truncate text-[11px] font-normal text-muted-foreground lg:block">{tab.title.slice(tab.label.length).trim()}</span>}
                </Button>
              </TooltipHint>
              {close ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="mr-0.5 size-6 shrink-0"
                  aria-label={`Close ${tab.title}`}
                  onClick={(event) => {
                    restoreFocus.current = event.detail === 0
                    close()
                  }}
                >
                  <X />
                </Button>
              ) : null}
            </div>
          )
        })}
      </ScrollStrip>
      {current && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className={cn("mr-1 h-7 gap-1 px-2 text-xs tabular-nums max-sm:mx-1 max-sm:h-9 max-sm:min-w-0 max-sm:flex-1 max-sm:bg-(--mutiny-subtle)", shown.length < 2 && "sm:hidden")} aria-label={`Switch document: ${current.label}, ${shown.length} open`} title="Switch document">
              <span className="truncate sm:hidden">{current.label}</span>
              <span className="max-sm:hidden">{shown.length}</span>
              <ChevronDown className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-[65vh] w-[min(24rem,90vw)]">
            <DropdownMenuLabel>Open documents</DropdownMenuLabel>
            {shown.map(tab => (
              <DropdownMenuItem key={tab.key} onSelect={() => tab.activate()} className="gap-2 py-2 text-xs">
                <span className="w-12 shrink-0 text-muted-foreground">{tab.kindLabel}</span>
                <span className="min-w-0 flex-1 break-words">{tab.title}</span>
                {tab.dirty && <span className="text-xs text-(--mutiny-muted)">Unapplied</span>}
                {tab.key === activeKey && <Check aria-label="Current" />}
              </DropdownMenuItem>
            ))}
            {current.close && (
              <DropdownMenuItem className="border-t text-xs sm:hidden" onSelect={() => current.close?.()}>
                <X />Close {current.label}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  )
}
