// SPDX-License-Identifier: Apache-2.0
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster, toast } from 'sonner'
import { Download, FileUp, HardDrive } from 'lucide-react'
import { Button, Input, NativeSelect, MutinyThemeProvider, useMutinyPortalContainer } from '@permitzip/bim-ui'
import { EditorHostProvider } from '@permitzip/bim-editor/host'
import { createLocalEditorHost } from '@permitzip/bim-editor/host/local'
import { PortalContainerProvider } from '@permitzip/bim-editor/ui/overlay-boundary'
import { TooltipProvider } from '@permitzip/bim-editor/ui/tooltip'
import { BuildingModelSurface } from '@permitzip/bim-editor/editor/BuildingModelSurface'
import { readLastOpenItem, writeLastOpenItem } from '../../src/editor/views-sheets/last-open-view'
import { CorridorShortcut } from './shortcut'
import { editorIfcExport } from '../browser-exports'
import { mutinyToShadcnVars } from '../theme'
import { authorityUrl, useHost } from './transport'
import { openLocal, importLocal } from './store'
import { staticLinks } from './static-links'

type Session = Awaited<ReturnType<typeof openLocal>>

function message(e: unknown) { return e instanceof Error ? e.message : 'The model could not be opened.' }
function Overlays({ children }: { children: ReactNode }) {
  const root = useMutinyPortalContainer()
  return <PortalContainerProvider container={root}>{children}</PortalContainerProvider>
}

function Editor({ session, linked }: { session: Session, linked: Awaited<ReturnType<typeof staticLinks>> }) {
  const { model, slot, host } = session
  const userId = 'local-' + slot
  const file = useRef<HTMLInputElement>(null)
  const [branch, setBranch] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const editor = useMemo(() => createLocalEditorHost({
    authorityUrl, linked, userId, displayName: 'You', ifcExport: editorIfcExport('Local user'),
  }), [userId, linked])
  async function switchStage(stage: string) {
    setBusy(true)
    try {
      await session.drain()
      const params = new URLSearchParams()
      if (stage !== 'proposed') params.set('stage', stage)
      const saved = readLastOpenItem({ projectId: model.modelId, modelId: model.modelId, userId })
      params.set('view', saved?.kind === 'model' ? saved.mode : initialMode)
      location.assign(params.size ? '/?' + params : '/')
    } catch (e) { toast.error(message(e)); setBusy(false) }
  }
  async function open(file: File) {
    setBusy(true)
    try {
      const id = await importLocal(file)
      await session.drain()
      location.assign('/?workspace=' + encodeURIComponent(id))
    } catch (e) { toast.error(message(e)); setBusy(false) }
  }
  async function download() {
    setBusy(true)
    try {
      await session.drain()
      const active = branch ? await host.open(model.modelId + '~' + branch) : host.main
      if (!active) throw new Error('Close this copy and select Main before downloading.')
      const head = await active.store.head()
      const href = URL.createObjectURL(new Blob([JSON.stringify({ ...head, modelId: model.modelId })], { type: 'application/json' }))
      const link = document.createElement('a')
      link.download = head.modelId.replace(/[^a-z0-9_-]/gi, '-') + '-r' + head.revision + '.json'
      link.href = href
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(href), 1500)
    } catch (e) { toast.error(message(e)) }
    finally { setBusy(false) }
  }
  const stage = /^mill-lane-(existing|proposed|studies)$/.exec(model.modelId)?.[1]
  const title = model.modelId.replace(/[-_]+/g, ' ')
  return <EditorHostProvider host={editor}>
    <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b border-(--mutiny-border) bg-(--mutiny-panel) px-3 py-1 text-xs text-(--mutiny-text)">
      <HardDrive size={15} />
      <strong className="max-w-52 truncate capitalize">{stage ? 'Mill Lane' : title}</strong>
      {stage && slot.startsWith('seed:') && <NativeSelect className="h-7 w-32 text-xs" aria-label="Model stage" value={stage}
        disabled={busy} onChange={e => void switchStage(e.target.value)}>
        <option value="existing">Existing</option>
        <option value="proposed">Proposed</option>
        <option value="studies">Studies</option>
      </NativeSelect>}
      <span className="text-(--mutiny-muted)">Edits saved in this browser</span>
      <div className="ml-auto"><CorridorShortcut /></div>
      {!slot.startsWith('seed:') && <Button size="sm" variant="ghost" asChild><a href="/">Site model</a></Button>}
      <Input hidden className="hidden" type="file" accept=".json,application/json" ref={file} aria-label="Local model JSON"
        onChange={e => {
          const picked = e.target.files?.[0]
          if (picked) void open(picked)
          e.target.value = ''
        }} />
      <Button size="sm" disabled={busy} variant="outline" onClick={() => file.current?.click()}><FileUp /> Open JSON</Button>
      <Button size="sm" disabled={busy} variant="outline" onClick={() => void download()}><Download /> Save JSON</Button>
    </div>
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <BuildingModelSurface projectId={model.modelId} projectName={title} userId={userId} userName="You"
        onBranchChange={value => setBranch(value?.branchId ?? null)}
        initialView={initialMode} />
    </div>
  </EditorHostProvider>
}

const initialMode = new URLSearchParams(location.search).get('view') === 'plan' ? 'plan' : '3d'
const element = document.getElementById('app')
if (!element) throw new Error('Missing editor mount.')
const root = createRoot(element)

openLocal(error => toast.error('Could not save locally. ' + message(error), { duration: Infinity })).then(async session => {
  const linked = await staticLinks(session.model.modelId)
  useHost(session.host)
  if (new URLSearchParams(location.search).has('view')) {
    const { modelId } = session.model
    writeLastOpenItem({ projectId: modelId, modelId, userId: 'local-' + session.slot }, { kind: 'model', mode: initialMode })
  }
  root.render(
    <MutinyThemeProvider presentation="standalone" initialStudioPreset="mutiny" hostVars={mutinyToShadcnVars} applyToDocument className="flex h-dvh min-h-0 w-full flex-col overflow-hidden bg-(--mutiny-surface)">
      <TooltipProvider><Overlays><Editor session={session} linked={linked} /></Overlays></TooltipProvider>
      <Toaster />
    </MutinyThemeProvider>,
  )
}).catch((error: unknown) => {
  root.render(<main className="p-8"><h1>Could not open the local model</h1><p role="alert">{message(error)}</p>
    <a className="underline" href="/">Open the site model</a></main>)
})
