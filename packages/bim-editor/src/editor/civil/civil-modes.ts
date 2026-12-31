// SPDX-License-Identifier: Apache-2.0
import {
  ArrowRightLeft, Cable, Calculator, ChartSpline, Crosshair, Construction, GitMerge, HardHat, LibraryBig, ListChecks,
  Mountain, Radius, ScanLine, Spline, TrafficCone, Truck, Waypoints,
} from 'lucide-react'
import type { Mode } from './civil-session'
import type { RibbonCommand } from '../ribbon/types'

type CivilMode = Pick<RibbonCommand, 'id' | 'label' | 'icon' | 'description'> & { readonly keywords: readonly string[] }

/** The tool tray, Find a tool and the active Properties section describe the same mode. */
export const civilModes = {
  Horizontal: {
    id: 'horizontal', label: 'Horizontal alignment', icon: Spline,
    description: 'Edit alignment points, tangents, curves and transitions in plan',
    keywords: ['horizontal', 'alignment designer', 'centreline', 'centerline', 'PI', 'clothoid', 'spiral', 'radius'],
  },
  Vertical: {
    id: 'vertical', label: 'Vertical alignment', icon: ChartSpline,
    description: 'Edit the longitudinal profile, gradients and vertical curves',
    keywords: ['vertical', 'profile', 'long section', 'PVI', 'crest', 'sag', 'grade', 'K value'],
  },
  Corridor: {
    id: 'template', label: 'Corridor template', icon: Construction,
    description: 'Set pavement construction, widths, crossfalls and kerbs for the alignment',
    keywords: ['template', 'road section', 'banking', 'superelevation', 'crossfall', 'width', 'pavement', 'kerb'],
  },
  Library: {
    id: 'library', label: 'Civil assemblies', icon: LibraryBig,
    description: 'Create, edit and place components or assemblies at a chainage on either side of the road',
    keywords: ['civil component library', 'assembly', 'bus stop', 'dropped kerb', 'drop kerb', 'crossing', 'vehicular access', 'driveway'],
  },
  Junction: {
    id: 'junction', label: 'Road junction', icon: GitMerge,
    description: 'Connect a side road to the main alignment and adjust kerb return radii',
    keywords: ['junction', 'intersection', 'mainline', 'tie-in'],
  },
  Kerb: {
    id: 'kerb', label: 'Kerb Return Alignment Designer', icon: Radius,
    description: 'Pick two road edges and design linked kerb returns in plan and profile',
    keywords: ['kerb return', 'curb return', 'corner', 'fillet', 'compound radius', 'kerb alignment'],
  },
  Targets: {
    id: 'targets', label: 'Template targets', icon: Crosshair,
    description: 'Set independent horizontal offsets and vertical levels for a template point',
    keywords: ['target', 'template point', 'vertex', 'profile', 'crown', 'offset', 'level'],
  },
  Offsets: {
    id: 'offsets', label: 'Offset alignments', icon: Waypoints,
    description: 'Set offset controls, tapers and widening by chainage',
    keywords: ['offsets', 'taper', 'offset alignment', 'road edge', 'widening'],
  },
  Networks: {
    id: 'networks', label: 'Drainage & utilities', icon: Cable,
    description: 'Design a drainage or utility network and check crossings and pipe clearances',
    keywords: ['networks', 'drainage', 'utility network', 'pipe', 'manhole', 'duct', 'cover', 'invert', 'clash'],
  },
  Checks: {
    id: 'checks', label: 'Design checks', icon: ListChecks,
    description: 'Set project criteria and review alignment, crossfall and junction findings',
    keywords: ['checks', 'criteria', 'design limits', 'grade', 'runoff', 'radius'],
  },
  Tracking: {
    id: 'tracking', label: 'Vehicle tracking', icon: Truck,
    description: 'Inspect the swept path of a vehicle along the alignment and through a junction',
    keywords: ['tracking', 'swept path', 'turning', 'body envelope', 'steering', 'vehicle conflicts'],
  },
  Quantities: {
    id: 'quantities', label: 'Quantities', icon: Calculator,
    description: 'Measure pavement, kerbs, earthworks and assembly components on the active road',
    keywords: ['takeoff', 'cut and fill', 'volumes', 'assembly quantities CSV', 'materials'],
  },
  Terrain: {
    id: 'terrain', label: 'Terrain & earthworks', icon: Mountain,
    description: 'Choose the ground surface and review the earthworks along the alignment',
    keywords: ['terrain', 'ground', 'surface', 'TIN', 'grading', 'cut', 'fill'],
  },
  Assets: {
    id: 'assets', label: 'Road assets & signals', icon: TrafficCone,
    description: 'Place and edit lighting, traffic signals, signs, barriers and road markings',
    keywords: ['assets', 'street lighting', 'traffic signals', 'road markings', 'traffic signs', 'barrier', 'signal phases'],
  },
  Site: {
    id: 'site', label: 'Site & utilities', icon: HardHat,
    description: 'Access site parts, pipe routing and compliance schedules in the model',
    keywords: ['site', 'site tools', 'site layout', 'landscape', 'site schedules'],
  },
  Sections: {
    id: 'sections', label: 'Cross sections', icon: ScanLine,
    description: 'Inspect formation, offsets and component levels at a chainage',
    keywords: ['sections', 'cross section', 'sample lines', 'station', 'chainage'],
  },
  Exchange: {
    id: 'exchange', label: 'Civil data exchange', icon: ArrowRightLeft,
    description: 'Import alignment records and export the civil exchange package',
    keywords: ['exchange', 'JSON', 'alignment import', 'LandXML', 'survey', 'DXF', 'Civil 3D', 'OpenRoads Designer', 'C3D', 'ORD'],
  },
} satisfies Record<Mode, CivilMode>
