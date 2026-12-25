// SPDX-License-Identifier: Apache-2.0
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { z } from 'zod'
import { createRoot } from 'react-dom/client'
import { Toaster, toast } from 'sonner'
import { Download, FileUp, PanelsTopLeft } from 'lucide-react'
import { Button, Input, NativeSelect, MutinyIcon, ThemeToggle, MutinyThemeProvider, useMutinyPortalContainer } from '@permitzip/bim-ui'
import { EditorHostProvider } from '@permitzip/bim-editor/host'
import { createLocalEditorHost } from '@permitzip/bim-editor/host/local'
import { PortalContainerProvider } from '@permitzip/bim-editor/ui/overlay-boundary'
import { TooltipProvider } from '@permitzip/bim-editor/ui/tooltip'
import { BuildingModelSurface } from '@permitzip/bim-editor/editor/BuildingModelSurface'
import { readLastOpenItem, writeLastOpenItem } from '../../src/editor/views-sheets/last-open-view'
import { CivilDockContext, type CivilLayer } from '../../src/editor/civil/civil-dock'
import { planLinks, usePlacedLayers } from './plan-links'
import { ReferencePosition } from './ReferencePosition'
import { NewProject } from './NewProject'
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

function Editor({ session, linked, layers: baseLayers }: { session: Session, layers: readonly CivilLayer[], linked: Awaited<ReturnType<typeof staticLinks>> }) {
  const { model, slot, host } = session
  const layers = usePlacedLayers(linked, baseLayers)
  const userId = 'local-' + slot
  const file = useRef<HTMLInputElement>(null)
  const [branch, setBranch] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [enabled, setEnabled] = useState(() => new URLSearchParams(location.search).get('view') !== '3d')
  const [dirty, setDirty] = useState(false)
  const [mount, setMount] = useState<HTMLDivElement | null>(null)
  const dock = useMemo(() => ({ enabled, setEnabled, mount, layers, setDirty,
    ...(model.modelId === 'mill-lane-assemblies' ? { initialAssemblyId: 'bus-stop', initialPlacementId: 'stop-1' } : {}) }), [enabled, mount, layers, model.modelId])
  const ifcExport = useMemo(() => editorIfcExport('Local user'), [])
  const editor = useMemo(() => createLocalEditorHost({
    authorityUrl, linked, userId, displayName: 'You', ifcExport,
  }), [userId, linked, ifcExport])
  async function switchStage(stage: string) {
    setBusy(true)
    try {
      await session.drain()
      const params = new URLSearchParams()
      if (stage !== 'proposed') params.set('stage', stage)
      const saved = readLastOpenItem({ projectId: model.modelId, modelId: model.modelId, userId })
      if (!enabled) params.set('view', saved?.kind === 'model' ? saved.mode : initialMode)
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
  async function download(ifc = false) {
    setBusy(true)
    try {
      await session.drain()
      const active = branch ? await host.open(model.modelId + '~' + branch) : host.main
      if (!active) throw new Error('Close this copy and select Main before downloading.')
      const head = await active.store.head()
      if (ifc) {
        if (!ifcExport.startFromModel) throw new Error('The IFC writer is unavailable.')
        const projectId = model.modelId, modelId = head.modelId
        const result = await ifcExport.startFromModel({ projectId, modelId, model: head, project: { name: title } })
        const job = z.object({
          file: z.object({ artifactId: z.string(), name: z.string() }).nullish(),
          error: z.string().nullish(), warnings: z.number().optional(),
          review: z.object({ skipped: z.array(z.unknown()).optional() }).nullish(),
        }).parse(await result.json())
        if (!job.file) throw new Error(job.error ?? 'No file was written.')
        const output = await ifcExport.download({ projectId, modelId, artifactId: job.file.artifactId })
        const file = z.object({ url: z.string().startsWith('blob:') }).parse(await output.json())
        const save = document.createElement('a')
        save.href = file.url
        save.download = job.file.name
        save.click()
        if (job.warnings || job.review?.skipped?.length) toast.warning('Review export notes in BIM model → Sheets → Issue → Export IFC.')
        else toast.success('IFC 4.3 · Applied model exported without linked references.')
        return
      }
      const { civilProjectJson } = await import('@permitzip/bim-pack-civil/ui')
      const href = URL.createObjectURL(new Blob([civilProjectJson({ ...head, modelId: model.modelId })], { type: 'application/json' }))
      const link = document.createElement('a')
      link.download = head.modelId.replace(/[^a-z0-9_-]/gi, '-') + '-r' + head.revision + '.json'
      link.href = href
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(href), 1500)
    } catch (e) { toast.error(message(e)) }
    finally { setBusy(false) }
  }
  const stage = /^mill-lane-(existing|proposed|studies|coordination|assemblies)$/.exec(model.modelId)?.[1]
  const title = model.modelId.replace(/[-_]+/g, ' ')
  return <EditorHostProvider host={editor}>
    <header className="flex h-12 shrink-0 items-center gap-1 overflow-x-auto border-b border-(--mutiny-border) bg-(--mutiny-panel) px-2 text-xs text-(--mutiny-text) sm:gap-2 sm:px-3">
      <div className="flex shrink-0 items-center gap-2 pr-1">
        <MutinyIcon className="size-6" />
        <strong className="hidden text-sm tracking-tight sm:inline">MutinyBIM</strong>
        <span className="hidden border-l border-(--mutiny-border) pl-3 font-medium text-(--mutiny-muted) lg:inline">Civil Infrastructure</span>
      </div>
      <strong className="max-w-48 shrink-0 truncate border-l border-(--mutiny-border) pl-3 capitalize">{stage === 'coordination' || stage === 'assemblies' ? 'Mill Lane · Example' : stage ? 'Mill Lane' : title}</strong>
      {stage && slot.startsWith('seed:') && <NativeSelect className="h-7 w-48 shrink-0 text-xs" aria-label="Model stage" value={stage}
        disabled={busy || dirty} onChange={e => void switchStage(e.target.value)}>
        <option value="existing">Existing</option>
        <option value="proposed">Proposed</option>
        <option value="studies">Studies</option>
        <option value="coordination">Coordination study</option>
        <option value="assemblies">Assembly study</option>
      </NativeSelect>}
      <span className="ml-auto hidden shrink-0 pr-2 text-(--mutiny-muted) 2xl:block">{dirty ? 'Apply edits before saving' : 'Browser storage'}</span>
      <div className="ml-auto flex shrink-0 items-center gap-1 2xl:ml-0">
        {!enabled && <><Button size="sm" onClick={() => setEnabled(true)}><PanelsTopLeft /> Civil workspace</Button><CorridorShortcut /></>}
        {!slot.startsWith('seed:') && <Button size="sm" variant="ghost" asChild><a href="/">Site model</a></Button>}
        {linked && <ReferencePosition linked={linked} />}
        <NewProject disabled={busy || dirty} open={file => void open(file)} />
        <Input hidden className="hidden" type="file" accept=".json,application/json" ref={file} aria-label="Local model JSON"
          onChange={e => {
            const picked = e.target.files?.[0]
            if (picked) void open(picked)
            e.target.value = ''
          }} />
        <Button size="sm" disabled={busy || dirty} variant="ghost" aria-label="Open JSON" title="Open JSON" onClick={() => file.current?.click()}>
          <FileUp /><span className="hidden md:inline">Open JSON</span>
        </Button>
        <Button size="sm" disabled={busy || dirty} variant="outline" aria-label="Save JSON" title="Save editable project and shared civil data" onClick={() => void download()}>
          <Download /><span className="hidden md:inline">Save JSON</span>
        </Button>
        {enabled && <Button size="sm" disabled={busy || dirty} aria-label="Export IFC 4.3"
          title="Export the applied model without linked references" onClick={() => void download(true)}>
          <Download /> IFC 4.3
        </Button>}
      </div>
      <ThemeToggle className="hidden lg:inline-flex" />
    </header>
    <CivilDockContext.Provider value={dock}>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div className={enabled ? 'invisible absolute inset-0 flex flex-col' : 'absolute inset-0 flex flex-col'} inert={enabled} aria-hidden={enabled}>
          <BuildingModelSurface projectId={model.modelId} projectName={title} userId={userId} userName="You"
            subscribeReferenceChanges={linked?.subscribe}
            onBranchChange={value => setBranch(value?.branchId ?? null)}
            initialView={enabled ? 'plan' : initialMode} />
        </div>
        <div ref={setMount} hidden={!enabled} className="absolute inset-0 z-40 bg-(--mutiny-panel) has-[[data-testid=civil-workspace]]:[&>div:first-child]:hidden">
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <strong>Opening civil workspace…</strong>
            <Button variant="outline" onClick={() => setEnabled(false)}>Open BIM editor</Button>
          </div>
        </div>
      </div>
    </CivilDockContext.Provider>
  </EditorHostProvider>
}

const initialMode = new URLSearchParams(location.search).get('view') === 'plan' ? 'plan' : '3d'
const element = document.getElementById('app')
if (!element) throw new Error('Missing editor mount.')
const root = createRoot(element)

openLocal(error => toast.error('Could not save locally. ' + message(error), { duration: Infinity })).then(async session => {
  const linked = await staticLinks(session.model.modelId, session.slot)
  const layers = linked ? await planLinks(session.model.modelId).catch((e: unknown) => { toast.error(message(e)); return [] }) : []
  useHost(session.host)
  const { modelId } = session.model
  const mode = new URLSearchParams(location.search).get('view') === '3d' ? '3d' : 'plan'
  writeLastOpenItem({ projectId: modelId, modelId, userId: 'local-' + session.slot }, { kind: 'model', mode })
  root.render(
    <MutinyThemeProvider presentation="standalone" initialStudioPreset="mutiny" hostVars={mutinyToShadcnVars} applyToDocument className="flex h-dvh min-h-0 w-full flex-col overflow-hidden bg-(--mutiny-surface)">
      <TooltipProvider><Overlays><Editor session={session} linked={linked} layers={layers} /></Overlays></TooltipProvider>
      <Toaster />
    </MutinyThemeProvider>,
  )
}).catch((error: unknown) => {
  root.render(<main className="p-8"><h1>Could not open the local model</h1><p role="alert">{message(error)}</p>
    <a className="underline" href="/">Open the site model</a></main>)
})
