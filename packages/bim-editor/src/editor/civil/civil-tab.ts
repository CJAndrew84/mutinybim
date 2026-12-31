// SPDX-License-Identifier: Apache-2.0
import {
  Accessibility,
  Box,
  Check,
  CircleDot,
  Construction,
  Droplets,
  FilePlus2,
  Flame,
  Gauge,
  Grid2x2,
  HardHat,
  Landmark,
  MapPin,
  MousePointer2,
  PanelsTopLeft,
  RotateCcw,
  Route,
  ShieldAlert,
  Shrub,
  Table2,
  TableProperties,
  Trees,
} from 'lucide-react'
import type { ComponentType } from 'react'
import type { RibbonCommand, RibbonGroup, RibbonTab } from '../ribbon/types'
import { tradeTab } from '../ribbon/trade-tab'
import { civilModes } from './civil-modes'
import type { Mode } from './civil-session'

export interface CivilAction {
  readonly run: () => void
  readonly blocked: string | null
}

/** Actions refer to the active draft, so a model edit still goes through the workflow host. */
export interface CivilDesignTools {
  readonly mode: Mode | null
  readonly show: (mode: Mode) => void
  readonly open: boolean
  readonly active: boolean
  readonly dirty: boolean
  readonly selection?: string
  readonly tableOpen?: boolean
  readonly apply: CivilAction
  readonly discard: CivilAction
  readonly table: CivilAction
  readonly model: CivilAction
  readonly select: CivilAction
  readonly newRoad: CivilAction
}

/** What the Civil ribbon tab reads from its workflow host. */
export interface CivilRibbon {
  readonly design?: CivilDesignTools
  readonly workspace: CivilAction
  readonly corridor: CivilAction
  readonly routePipe: CivilAction
  readonly placePart: (typeId: string, label: string) => CivilAction
  readonly browseCatalog: CivilAction
  readonly openSchedule: (pick: string) => CivilAction
}

function cmd(
  id: string,
  label: string,
  icon: ComponentType,
  description: string,
  action: CivilAction,
  keywords: readonly string[] = [],
): RibbonCommand {
  return {
    id: `civil.${id}`,
    label,
    icon,
    description,
    keywords,
    disabledReason: action.blocked,
    run: action.run,
    testId: `ribbon-civil-${id}`,
  }
}

/** On a civil document, Select returns control to the plan. The native box tools
 * operate on runs and parts in a model view, so leave them with that view. */
function civilSelect(group: RibbonGroup, tools?: CivilDesignTools): RibbonGroup {
  if (!tools?.active) return group
  const native = group.commands.find(c => c.id === 'select')
  return {
    id: group.id, label: group.label, shared: group.shared,
    commands: [{
      ...native, id: 'select', label: 'Select', icon: MousePointer2,
      description: 'Return to selecting points, alignments and components in the plan',
      disabledReason: tools.select.blocked, run: tools.select.run, handsOffKeyboard: true,
    }],
  }
}

/** The same trade-tab registration feeds Studio, the full ribbon and Find a tool. */
export function civilTab(c: CivilRibbon, select: RibbonGroup): RibbonTab {
  const d = c.design
  const waiting = { run: NOTHING, blocked: c.workspace.blocked ?? 'Civil design tools are unavailable.' }
  const ready = (action?: CivilAction) => c.workspace.blocked ? waiting : action ?? waiting
  const mode = (name: Mode): RibbonCommand => {
    const tool = civilModes[name]
    const action = ready(d && { run: () => d.show(name), blocked: null })
    return {
      ...cmd(tool.id, tool.label, tool.icon, tool.description, action, tool.keywords),
      pressed: !!d?.active && d.mode === name,
    }
  }
  const target = d?.selection || 'the active alignment'
  const apply: RibbonCommand = {
    ...cmd('apply', 'Apply', Check, 'Apply the current draft to ' + target, ready(d?.apply), ['apply civil design', 'save alignment']),
    ...(d?.active ? { shortcut: 'Ctrl+S' } : {}),
  }
  const workspace: RibbonCommand = {
    ...cmd('workspace', 'Civil workspace', PanelsTopLeft,
      d?.open ? 'Return to ' + target + ' in the Civil workspace' : 'Open a Civil document with linked plan, profile and section views',
      c.workspace, ['highway', 'civil infrastructure', 'design road']),
    split: true,
    children: [
      cmd('new-road', 'New alignment', FilePlus2, 'Start a new road alignment in the Civil workspace', ready(d?.newRoad), ['create road']),
      cmd('corridor', 'Corridor', Construction, 'Open the compact corridor dialog to inspect a road, its sections and cut and fill', c.corridor, ['compact corridor', 'quick corridor', 'LandXML']),
      cmd('model', 'View in 3D', Box, 'Inspect the applied road geometry in the live 3D model', ready(d?.model), ['BIM model', '3D road']),
      ...(!d?.active ? [apply] : []),
      cmd('discard', 'Discard civil edits', RotateCcw, d?.dirty ? 'Discard unapplied changes to ' + target : 'Reload the saved alignment', ready(d?.discard), ['revert alignment', 'discard draft']),
    ],
  }
  const infrastructure: RibbonGroup = {
    id: 'civil.infrastructure',
    label: 'Infrastructure',
    commands: [workspace, mode('Horizontal'), mode('Vertical'), mode('Corridor'), mode('Library')],
  }
  const connect: RibbonGroup = {
    id: 'civil.connections', label: 'Connections',
    commands: [mode('Junction'), mode('Kerb'), mode('Offsets'), mode('Targets'), mode('Networks')],
  }
  const analyze: RibbonGroup = {
    id: 'civil.analysis', label: 'Analysis',
    commands: [mode('Checks'), mode('Tracking'), mode('Quantities')],
  }
  const design: RibbonGroup = {
    id: 'civil.design', label: 'Design',
    commands: [
      { ...cmd('table', 'Alignment geometry table', TableProperties,
        'Toggle the ' + (d?.mode === 'Vertical' ? 'vertical' : 'horizontal') + ' geometry table for ' + target,
        ready(d?.table), ['alignment table', 'PI table', 'PVI table']), pressed: !!d?.active && !!d.tableOpen },
      mode('Terrain'), mode('Assets'), mode('Site'),
    ],
  }
  const drawings: RibbonGroup = {
    id: 'civil.drawings', label: 'Roads',
    commands: [mode('Sections'), mode('Exchange')],
  }
  const utilities: RibbonGroup = {
    id: 'civil.utilities',
    label: 'Storm & Utilities',
    commands: [
      cmd('route-utility', 'Utility pipe', Route, 'Route storm drainage (RCP), potable water (DI), fire main (NFPA 24), or gravity sanitary sewer (PVC SDR-35)', c.routePipe, ['storm', 'water', 'fire main', 'sanitary', 'sewer', 'pipe', 'utility']),
      cmd('storm-inlet', 'Storm inlet', Grid2x2, 'Place a storm drain inlet structure on the site', c.placePart('civil-inlet-grate', 'storm inlet'), ['curb inlet', 'catch basin', 'storm']),
      cmd('storm-manhole', 'Storm manhole', CircleDot, 'Place a 48" precast storm drainage manhole', c.placePart('civil-manhole-48', 'storm manhole'), ['smh', 'manhole', 'storm']),
      cmd('fire-hydrant', 'Fire hydrant', Flame, 'Place a municipal fire hydrant on the fire protection loop', c.placePart('civil-fire-hydrant', 'fire hydrant'), ['hydrant', 'fire', 'nfpa 24']),
      cmd('water-meter-vault', 'Water meter vault', Gauge, 'Place a site water meter vault / 5 ft building point of connection', c.placePart('civil-water-meter-vault', 'water meter vault'), ['wmv', 'meter', 'water', 'poc']),
      cmd('sanitary-manhole', 'Sanitary MH', Droplets, 'Place a 48" precast sanitary sewer manhole', c.placePart('civil-sanitary-manhole', 'sanitary manhole'), ['san mh', 'sanitary', 'sewer']),
    ],
  }

  const siteLayout: RibbonGroup = {
    id: 'civil.site',
    label: 'Site & E&SC',
    commands: [
      cmd('ada-curb-ramp', 'ADA curb ramp', Accessibility, 'Place an ADA curb ramp with detectable warning domes', c.placePart('civil-ada-curb-ramp', 'ADA curb ramp'), ['curb ramp', 'ada', 'sidewalk']),
      cmd('bollard', 'Bollard', MapPin, 'Place a steel safety bollard', c.placePart('civil-site-bollard', 'safety bollard'), ['bollard', 'guard', 'site']),
      cmd('const-entrance', 'Const. entrance', HardHat, 'Place a Phase 1 stabilized construction entrance (CE) E&SC BMP', c.placePart('civil-esc-ce', 'stabilized construction entrance'), ['esc', 'ce', 'construction entrance', 'erosion']),
      cmd('inlet-protection', 'Inlet protection', ShieldAlert, 'Place a silt-sack storm inlet protection BMP (IP)', c.placePart('civil-esc-ip', 'inlet protection'), ['esc', 'ip', 'silt sack', 'erosion']),
      cmd('shade-tree', 'Shade tree', Trees, 'Place a deciduous shade tree (2.5" cal.) for parking/buffer landscaping', c.placePart('civil-tree-deciduous', 'shade tree'), ['tree', 'landscape', 'canopy']),
      cmd('shrub', 'Shrub', Shrub, 'Place a foundation or island shrub (#3 container)', c.placePart('civil-shrub-mass', 'shrub'), ['shrub', 'plant', 'landscape']),
      cmd('civil-catalog', 'All site parts', Landmark, 'Open the full part catalog to place any civil structure, E&SC BMP, or planting', c.browseCatalog, ['catalog', 'civil parts', 'site']),
    ],
  }

  const deliverables: RibbonGroup = {
    id: 'civil.deliverables',
    label: 'Compliance',
    commands: [
      cmd('sched-site-stats', 'Site & zoning', Table2, 'Create a live Site Statistics & Zoning Compliance table (FAR, impervious %, open space, parking, ADA, ITE trips)', c.openSchedule('form:civil_site_statistics'), ['zoning', 'site stats', 'far', 'parking', 'open space']),
      cmd('sched-esc', 'E&SC takeoff', Table2, 'Create a live Phased E&SC Quantity Takeoff table (LOD, silt fence, CE, inlet protection, seeding)', c.openSchedule('form:civil_esc_takeoff'), ['esc', 'takeoff', 'quantities', 'erosion']),
      cmd('sched-landscape', 'Landscape check', Table2, 'Create a live Landscape & Buffer Compliance Summary table (interior %, buffer trees, plant counts)', c.openSchedule('form:civil_landscape_compliance'), ['landscape', 'trees', 'buffer', 'compliance']),
    ],
  }

  return tradeTab({
    id: 'civil',
    label: 'Civil',
    select: civilSelect(select, d),
    create: [
      ...(d?.active ? [{ id: 'civil.draft', label: 'Draft', commands: [apply] }] : []),
      infrastructure, utilities, siteLayout,
    ],
    connect, analyze, design,
    documents: [drawings, deliverables],
  })
}

const NOTHING = (): void => undefined

/** The Civil tab while its workflow loads: every command explains why it is waiting. */
export function waitingRibbon(reason: string): CivilRibbon {
  const off: CivilAction = { run: NOTHING, blocked: reason }
  return {
    workspace: off,
    corridor: off,
    routePipe: off,
    placePart: () => off,
    browseCatalog: off,
    openSchedule: () => off,
  }
}

/** This add-on's tabs by the ids in its `ADDON_UI` (`tabsFrom`). */
export const TABS = { civil: civilTab }
