// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { FolderPlus } from 'lucide-react'
import { Button, Dialog, DialogContent, DialogTitle, DialogDescription, Input, Label } from '@permitzip/bim-ui'
import { DEFAULT_SETTINGS, asRevision, executeCommand, type ModelState } from '@permitzip/bim-kernel'

export function NewProject({ disabled, open }: { disabled: boolean, open: (file: File) => void }) {
  const [shown, show] = useState(false)
  const [name, rename] = useState('')
  const [error, fail] = useState('')
  function create() {
    const id = name.trim().replace(/[^a-zA-Z0-9_-]+/g, '-')
    if (!id || !/[a-zA-Z0-9]/.test(id)) return fail('Include a letter or digit in the project name.')
    const empty: ModelState = {
      modelId: id + '-' + crypto.randomUUID().slice(0, 8), revision: asRevision(0), elements: {},
      connections: [], settings: { ...DEFAULT_SETTINGS, unitSystem: 'metric' },
    }
    const result = executeCommand(empty, { type: 'create_level', levelId: 'site-level', name: 'Site', elevationMm: 0 })
    if (!result.ok) return fail(result.error.message)
    show(false)
    open(new File([JSON.stringify(result.model)], id + '.json'))
  }
  return <>
    <Button size="sm" variant="ghost" disabled={disabled} title="New project" aria-label="New project" onClick={() => show(true)}>
      <FolderPlus /><span className="hidden xl:inline">New project</span>
    </Button>
    <Dialog open={shown} onOpenChange={show}>
      <DialogContent>
        <DialogTitle>New civil project</DialogTitle>
        <DialogDescription>Start in metres on a local grid. Bookmark the new workspace to reopen it in this browser, or save a JSON copy.</DialogDescription>
        <Label>Project name
          <Input className="mt-2" value={name} maxLength={70} onChange={e => rename(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') create() }} />
        </Label>
        {error && <p role="alert">{error}</p>}
        <Button onClick={create}>Create project</Button>
      </DialogContent>
    </Dialog>
  </>
}
