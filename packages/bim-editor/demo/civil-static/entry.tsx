// SPDX-License-Identifier: Apache-2.0
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster, toast } from 'sonner'
import { Download, FileUp, FolderOpen } from 'lucide-react'
import { Button, Input, NativeSelect, MutinyThemeProvider, useMutinyPortalContainer } from '@permitzip/bim-ui'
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
import { DesignOptions } from './DesignOptions'
import { GeographicWorkspaceContext } from './GeographicWorkspaceContext'
import { Popover, PopoverTrigger, PopoverContent } from '../../src/ui/popover'
import { editorIfcExport } from '../browser-exports'
import { mutinyToShadcnVars } from '../theme'
import { appliedIfc, type AppliedIfcState } from './applied-ifc'
import { authorityUrl, useHost } from './transport'
import { openLocal, importLocal } from './store'
import { staticLinks } from './static-links'
import { localSaveInfo } from '../../src/editor/connection-status/ConnectionStatusChip'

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
  const [enabled, setEnabled] = useState(initialMode === 'plan')
  const [dirty, setDirty] = useState(false)
  const status = useSyncExternalStore(session.subscribeSave, session.saveStatus)
  const failed = status === 'failed'
  const localSave = dirty && !failed && status !== 'saving' ? 'draft' : status
  const locked = busy || dirty || failed || status === 'saving'
  useEffect(() => {
    if (!dirty && !failed && status !== 'saving') return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, failed, status])
  const dock = useMemo(() => ({ enabled, setEnabled, layers, setDirty,
    ...(model.modelId === 'mill-lane-assemblies' ? { initialAssemblyId: 'bus-stop', initialPlacementId: 'stop-1' } : {}) }), [enabled, layers, model.modelId])
  const ifcExport = useMemo(() => editorIfcExport('Local user'), [])
  const [ifcState, setIfcState] = useState<AppliedIfcState>()
  const applied = useMemo(() => appliedIfc(ifcExport, model.modelId, setIfcState), [ifcExport, model.modelId])
  const selected = useMemo(() => {
    const active = () => branch ? host.open(model.modelId + '~' + branch) : Promise.resolve(host.main)
    async function saved() {
      await session.drain()
      if(branch && (await host.registry.list(model.modelId)).some(b=>b.branchId===branch && b.name==="All alternatives · concept comparison"))throw new Error("Select an individual option branch before exporting IFC.")
      const line = await active()
      if (!line) throw new Error('Close this copy and select Main before downloading.')
      const head = await line.store.head()
      if (line.sequencer.durableRevision(head.revision) < head.revision) throw new Error('Wait for saving to finish, then export again.')
      return head
    }
    return { active, saved }
  }, [branch, host, model.modelId, session])
  const selection = useRef<typeof selected | null>(null)
  useLayoutEffect(() => {
    let off: (() => void) | undefined
    selection.current = selected
    let closed = false
    void selected.active().then(line => {
      if (closed || !line) return
      // Wait for a persisted edit on this copy. Drafts, refusals and
      // coordination bookkeeping must never queue a file.
      off = line.sequencer.onDurable((_, commits) => {
        if (!commits.length) return
        void selected.saved().then(head => {
          if (!closed) void applied.refresh(head)
        }, () => { /* The local save indicator reports persistence failures. */ })
      })
    }).catch(e => { if (!closed) toast.error(message(e)) })
    return () => {
      closed = true
      off?.()
      selection.current = null
      applied.clear()
      setIfcState(undefined)
    }
  }, [selected, applied])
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
      await session.drain()
      const id = await importLocal(file)
      location.assign('/?workspace=' + encodeURIComponent(id))
    } catch (e) { toast.error(message(e)); setBusy(false) }
  }
  async function download(ifc = false) {
    setBusy(true)
    try {
      if (ifc) {
        const head = await selected.saved()
        if (selection.current !== selected) throw new Error('The open copy changed. Export again.')
        const file = await applied.download(head)
        if (await selected.saved() !== head || selection.current !== selected) throw new Error('The saved model changed. Export IFC again.')
        const save = document.createElement('a')
        save.href = file.url
        save.download = file.name
        save.click()
        if (file.notes) toast.warning('Review export notes in BIM model → Sheets → Issue → Export IFC.')
        else toast.success('IFC 4.3 · Exported revision ' + head.revision + ' without linked references.')
        return
      }
      await session.drainForBackup()
      if(branch && (await host.registry.list(model.modelId)).some(b=>b.branchId===branch && b.name==="All alternatives · concept comparison"))throw new Error("Select an individual option branch to save its editable model.")
      const active = await selected.active()
      if (!active) throw new Error('Close this copy and select Main before downloading.')
      const head = await active.store.head()
      const { civilProjectJson } = await import('@permitzip/bim-pack-civil/ui')
      const href = URL.createObjectURL(new Blob([civilProjectJson({ ...head, modelId: model.modelId })], { type: 'application/json' }))
      const link = document.createElement('a')
      const recovery = session.saveStatus() === 'failed'
      link.download = head.modelId.replace(/[^a-z0-9_-]/gi, '-') + '-r' + head.revision + (recovery ? '-recovery.json' : '.json')
      if (recovery) toast.warning('Recovery JSON contains the applied model only. Check the file before closing this tab.')
      link.href = href
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(href), 1500)
    } catch (e) { toast.error(message(e)) }
    finally { setBusy(false) }
  }
  const stage = /^mill-lane-(existing|proposed|studies|coordination|assemblies|native)$/.exec(model.modelId)?.[1]
  const title = model.modelId.replace(/[-_]+/g, ' ')
  const ifcDetail = !ifcState ? 'Export the applied model without linked references' :
    ifcState.state === 'failed' ? 'IFC update failed. Select IFC 4.3 to retry.' :
    ifcState.state === 'updating' ? 'Updating IFC for revision ' + ifcState.revision :
      'Download IFC revision ' + ifcState.revision + ' without linked references'
  const projectActions = <>
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" aria-label="Project files" title="Project files, examples and references">
          <FolderOpen /><span className="hidden xl:inline">Files</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-64 flex-col gap-2 p-3 text-xs [&_button]:w-full [&_button]:justify-start">
        <strong className="truncate capitalize">{stage === 'native' ? 'Mill Lane · Native roads' : stage ? 'Mill Lane' : title}</strong>
        <span className="text-(--mutiny-muted)">{localSaveInfo[localSave].detail}</span>
        {stage && slot.startsWith('seed:') && <span className="font-medium">Synthetic example · Not for construction</span>}
      {stage && slot.startsWith('seed:') && <NativeSelect className="h-7 w-full shrink-0 text-xs" aria-label="Model stage" value={stage}
        disabled={locked} onChange={e => void switchStage(e.target.value)}>
        <option value="existing">Existing</option>
        <option value="proposed">Proposed</option>
        {document.querySelector('meta[name="civil-native-stage"]') && <option value="native">Native roads · practice</option>}
        <option value="studies">Studies</option>
        <option value="coordination">Coordination study</option>
        <option value="assemblies">Assembly study</option>
      </NativeSelect>}
        <div className="border-t border-(--mutiny-border)" />
        {!slot.startsWith('seed:') && <Button size="sm" variant="ghost" disabled={locked} onClick={() => void switchStage('proposed')}>Site model</Button>}
        {linked && <ReferencePosition linked={linked} />}
        <NewProject disabled={locked} open={file => void open(file)} />
        <Input hidden className="hidden" type="file" accept=".json,application/json" ref={file} aria-label="Local model JSON"
          onChange={e => {
            const picked = e.target.files?.[0]
            if (picked) void open(picked)
            e.target.value = ''
          }} />
        <Button size="sm" disabled={locked} variant="ghost" aria-label="Open JSON" title="Open JSON" onClick={() => file.current?.click()}>
          <FileUp /><span className="inline">Open JSON</span>
        </Button>
      </PopoverContent>
    </Popover>
    <Button size="icon-sm" disabled={busy || (!failed && dirty)} variant="ghost"
      aria-label={failed ? 'Download recovery JSON' : 'Save JSON'}
      title={failed ? 'Download recovery JSON · applied model only' : 'Save editable project JSON'} onClick={() => void download()}>
      <Download />{failed && <span className="sr-only">Download recovery JSON</span>}
    </Button>
    <Button size="sm" variant="outline" disabled={locked} aria-label="Export IFC 4.3"
      title={ifcDetail} data-ifc-state={ifcState?.state} onClick={() => void download(true)}>
      IFC 4.3{ifcState && <span aria-live="polite">
        <span className="sr-only">{ifcDetail}</span>
        <span aria-hidden="true">{ifcState.state === 'failed' ? 'Retry' : ifcState.state === 'updating' ? '…' : 'r' + ifcState.revision}</span>
      </span>}
    </Button>
  </>
  return <EditorHostProvider host={editor}>
    <CivilDockContext.Provider value={dock}>
      <BuildingModelSurface projectId={model.modelId} projectName={title} userId={userId} userName="You"
        subscribeReferenceChanges={linked?.subscribe} workspaceActions={projectActions} workspacePrimaryAction={<DesignOptions session={session} branchId={branch} userId={userId} locked={locked} ifcExport={ifcExport} />} localSave={localSave}
        onBranchChange={value => setBranch(value?.branchId ?? null)}
        initialView={initialMode} />
    </CivilDockContext.Provider>
  </EditorHostProvider>
}

const initialMode = new URLSearchParams(location.search).get('view') === '3d' ? '3d' : 'plan'
const element = document.getElementById('app')
if (!element) throw new Error('Missing editor mount.')
const root = createRoot(element)

openLocal(error => toast.error('Could not save locally. Download a recovery JSON before reopening. ' + message(error), { duration: Infinity })).then(async session => {
  const linked = await staticLinks(session.model.modelId, session.slot)
  const layers = linked ? await planLinks(session.model.modelId).catch((e: unknown) => { toast.error(message(e)); return [] }) : []
  useHost(session.host)
  const { modelId } = session.model
  writeLastOpenItem({ projectId: modelId, modelId, userId: 'local-' + session.slot }, { kind: 'model', mode: initialMode })
  root.render(
    <MutinyThemeProvider presentation="standalone" initialStudioPreset="mutiny" hostVars={mutinyToShadcnVars} applyToDocument className="flex h-dvh min-h-0 w-full flex-col overflow-hidden bg-(--mutiny-surface)">
      <TooltipProvider><Overlays><GeographicWorkspaceContext session={session}><Editor session={session} linked={linked} layers={layers} /></GeographicWorkspaceContext></Overlays></TooltipProvider>
      <Toaster />
    </MutinyThemeProvider>,
  )
}).catch((error: unknown) => {
  root.render(<main className="p-8"><h1>Could not open the local model</h1><p role="alert">{message(error)}</p>
    <a className="underline" href="/">Open the site model</a></main>)
})
