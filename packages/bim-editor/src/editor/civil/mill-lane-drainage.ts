// SPDX-License-Identifier: Apache-2.0
import type { ExistingNetwork } from '@permitzip/bim-pack-civil/ui'

// Mill Lane R08 synthetic training data, metres on the Civil survey grid.
// XY and outside diameters come from the 3D reference meshes. IFC ML_Asset
// supplies cover/grate levels, nominal bores, connectivity and independent pipe
// inverts (plus 100 m map height). Gully inverts are outlets, above the sump.
// The two terminal manholes have no verified downstream asset or flow limit.
export const millLaneExistingSource =
  'Mill Lane R08 Existing · synthetic SW01 reference. Areas estimated by assigning each original road face to the nearest grate at its centroid. Terminal manholes are study boundaries. Onward capacity, condition and off-site flows are unknown.'
export const millLaneProposedSource =
  'Mill Lane R08 Proposed · synthetic SW01 reference. Excludes the AT branch at SW-S-MH05A, attenuation, flow control and assumed sewer tie. No storage or discharge credit.'
export const millLaneChangesSource =
  'R08 SW01 · 53 retained tags and 33 inferred A-suffix matches to new assets. Reference comparison only. No removal decisions or approvals inferred.'

export const millLaneDrainage: ExistingNetwork = {
  name: 'Mill Lane R08 · Existing SW01',
  source: millLaneExistingSource,
  crs: 'EPSG:27700',
  verticalDatum: 'Newlyn',
  nodes: [
    { id: 'SW-N-MH01', kind: 'Manhole', x: 424895, y: 370002.5, rim: 100.92, invert: 98.97, diameter: 1.05 },
    { id: 'SW-N-MH02', kind: 'Manhole', x: 424925, y: 370002.5, rim: 100.62, invert: 98.67, diameter: 1.05 },
    { id: 'SW-N-MH03', kind: 'Manhole', x: 424955, y: 370002.5, rim: 100.32, invert: 98.37, diameter: 1.05 },
    { id: 'SW-N-MH04', kind: 'Manhole', x: 424985, y: 370002.5, rim: 100.05, invert: 98.1, diameter: 1.05 },
    { id: 'SW-N-MH05', kind: 'Manhole', x: 425015, y: 370002.5, rim: 99.84, invert: 97.89, diameter: 1.05 },
    { id: 'SW-N-MH06', kind: 'Manhole', x: 425045, y: 370002.5, rim: 99.69, invert: 97.74, diameter: 1.05 },
    { id: 'SW-N-MH07', kind: 'Manhole', x: 425075, y: 370002.5, rim: 99.57, invert: 97.62, diameter: 1.05 },
    { id: 'SW-N-MH08', kind: 'Manhole', x: 425105, y: 370002.5, rim: 99.45, invert: 97.5, diameter: 1.05, boundary: true },
    { id: 'SW-S-MH01', kind: 'Manhole', x: 424895, y: 369997.5, rim: 100.92, invert: 98.97, diameter: 1.05 },
    { id: 'SW-S-MH02', kind: 'Manhole', x: 424925, y: 369997.5, rim: 100.62, invert: 98.67, diameter: 1.05 },
    { id: 'SW-S-MH03', kind: 'Manhole', x: 424955, y: 369997.5, rim: 100.32, invert: 98.37, diameter: 1.05 },
    { id: 'SW-S-MH04', kind: 'Manhole', x: 424985, y: 369997.5, rim: 100.05, invert: 98.1, diameter: 1.05 },
    { id: 'SW-S-MH05', kind: 'Manhole', x: 425015, y: 369997.5, rim: 99.84, invert: 97.89, diameter: 1.05 },
    { id: 'SW-S-MH06', kind: 'Manhole', x: 425045, y: 369997.5, rim: 99.69, invert: 97.74, diameter: 1.05 },
    { id: 'SW-S-MH07', kind: 'Manhole', x: 425075, y: 369997.5, rim: 99.57, invert: 97.62, diameter: 1.05 },
    { id: 'SW-S-MH08', kind: 'Manhole', x: 425105, y: 369997.5, rim: 99.45, invert: 97.5, diameter: 1.05, boundary: true },
    { id: 'SW-M-MH01', kind: 'Manhole', x: 425001.46, y: 370009, rim: 99.808181, invert: 98.277833, diameter: 1.05 },
    { id: 'SW-M-MH02', kind: 'Manhole', x: 425001.46, y: 370032, rim: 100.4115, invert: 98.8815, diameter: 1.05 },
    { id: 'SW-M-MH03', kind: 'Manhole', x: 425002.69801, y: 370054, rim: 101.006846, invert: 99.476846, diameter: 1.05 },
    { id: 'SW-M-MH04', kind: 'Manhole', x: 425006.08, y: 370073, rim: 101.528157, invert: 99.998157, diameter: 1.05 },
    { id: 'SW-N-GY01', kind: 'Gully', areaM2: 80.5, x: 424888, y: 370003.218, rim: 100.97205, invert: 100.06205 },
    { id: 'SW-N-GY02', kind: 'Gully', areaM2: 105, x: 424918, y: 370003.218, rim: 100.67205, invert: 99.76205 },
    { id: 'SW-N-GY03', kind: 'Gully', areaM2: 105, x: 424948, y: 370003.218, rim: 100.37205, invert: 99.46205 },
    { id: 'SW-N-GY04', kind: 'Gully', areaM2: 91, x: 424978, y: 370003.218, rim: 100.089683, invert: 99.179683 },
    { id: 'SW-N-GY05', kind: 'Gully', areaM2: 103.25, x: 425030, y: 370003.218, rim: 99.73955, invert: 98.82955 },
    { id: 'SW-N-GY06', kind: 'Gully', areaM2: 91, x: 425052, y: 370003.218, rim: 99.64405, invert: 98.73405 },
    { id: 'SW-N-GY07', kind: 'Gully', areaM2: 105, x: 425082, y: 370003.218, rim: 99.52405, invert: 98.61405 },
    { id: 'SW-N-GY08', kind: 'Gully', areaM2: 80.5, x: 425112, y: 370003.218, rim: 99.40405, invert: 98.49405 },
    { id: 'SW-S-GY01', kind: 'Gully', areaM2: 80.5, x: 424888, y: 369996.782, rim: 100.97205, invert: 100.06205 },
    { id: 'SW-S-GY02', kind: 'Gully', areaM2: 105, x: 424918, y: 369996.782, rim: 100.67205, invert: 99.76205 },
    { id: 'SW-S-GY03', kind: 'Gully', areaM2: 105, x: 424948, y: 369996.782, rim: 100.37205, invert: 99.46205 },
    { id: 'SW-S-GY04', kind: 'Gully', areaM2: 94.5, x: 424978, y: 369996.782, rim: 100.089683, invert: 99.179683 },
    { id: 'SW-S-GY05', kind: 'Gully', areaM2: 101.5, x: 425022, y: 369996.782, rim: 99.781683, invert: 98.871683 },
    { id: 'SW-S-GY06', kind: 'Gully', areaM2: 92.75, x: 425052, y: 369996.782, rim: 99.64405, invert: 98.73405 },
    { id: 'SW-S-GY07', kind: 'Gully', areaM2: 105, x: 425082, y: 369996.782, rim: 99.52405, invert: 98.61405 },
    { id: 'SW-S-GY08', kind: 'Gully', areaM2: 80.5, x: 425112, y: 369996.782, rim: 99.40405, invert: 98.49405 },
    { id: 'SW-M-GY01', kind: 'Gully', areaM2: 48, x: 424997.282, y: 370022, rim: 100.11005, invert: 99.20005 },
    { id: 'SW-M-GY02', kind: 'Gully', areaM2: 49.5, x: 425002.718, y: 370022, rim: 100.11005, invert: 99.20005 },
    { id: 'SW-M-GY03', kind: 'Gully', areaM2: 64.372212, x: 424997.4466, y: 370041, rim: 100.623115, invert: 99.713115 },
    { id: 'SW-M-GY04', kind: 'Gully', areaM2: 64.372212, x: 425002.8826, y: 370041, rim: 100.623115, invert: 99.713115 },
    { id: 'SW-M-GY05', kind: 'Gully', areaM2: 67.277204, x: 425000.22192, y: 370065, rim: 101.275984, invert: 100.365984 },
    { id: 'SW-M-GY06', kind: 'Gully', areaM2: 70.978372, x: 425005.65792, y: 370065, rim: 101.275984, invert: 100.365984 },
    { id: 'SW-R-GY01', kind: 'Gully', areaM2: 127.468655, x: 424996.25841, y: 370009.02772, rim: 99.768961, invert: 98.858961 },
    { id: 'SW-R-GY02', kind: 'Gully', areaM2: 139.968655, x: 425004.00127, y: 370008.52582, rim: 99.748398, invert: 98.838398 },
  ],
  pipes: [
    { id: 'SW-N-P01', from: 'SW-N-MH01', to: 'SW-N-MH02', diameter: 0.3, us: 98.97, ds: 98.67, outer: 0.372 },
    { id: 'SW-N-P02', from: 'SW-N-MH02', to: 'SW-N-MH03', diameter: 0.3, us: 98.67, ds: 98.37, outer: 0.372 },
    { id: 'SW-N-P03', from: 'SW-N-MH03', to: 'SW-N-MH04', diameter: 0.3, us: 98.37, ds: 98.1, outer: 0.372 },
    { id: 'SW-N-P04', from: 'SW-N-MH04', to: 'SW-N-MH05', diameter: 0.3, us: 98.1, ds: 97.89, outer: 0.372 },
    { id: 'SW-N-P05', from: 'SW-N-MH05', to: 'SW-N-MH06', diameter: 0.3, us: 97.89, ds: 97.74, outer: 0.372 },
    { id: 'SW-N-P06', from: 'SW-N-MH06', to: 'SW-N-MH07', diameter: 0.3, us: 97.74, ds: 97.62, outer: 0.372 },
    { id: 'SW-N-P07', from: 'SW-N-MH07', to: 'SW-N-MH08', diameter: 0.3, us: 97.62, ds: 97.5, outer: 0.372 },
    { id: 'SW-N-GL01', from: 'SW-N-GY01', to: 'SW-N-MH01', diameter: 0.15, us: 100.06205, ds: 99.78, outer: 0.178 },
    { id: 'SW-N-GL02', from: 'SW-N-GY02', to: 'SW-N-MH02', diameter: 0.15, us: 99.76205, ds: 99.48, outer: 0.178 },
    { id: 'SW-N-GL03', from: 'SW-N-GY03', to: 'SW-N-MH03', diameter: 0.15, us: 99.46205, ds: 99.18, outer: 0.178 },
    { id: 'SW-N-GL04', from: 'SW-N-GY04', to: 'SW-N-MH04', diameter: 0.15, us: 99.179683, ds: 98.91, outer: 0.178 },
    { id: 'SW-N-GL05', from: 'SW-N-GY05', to: 'SW-N-MH05', diameter: 0.15, us: 98.82955, ds: 98.454121, outer: 0.178 },
    { id: 'SW-N-GL06', from: 'SW-N-GY06', to: 'SW-N-MH06', diameter: 0.15, us: 98.73405, ds: 98.55, outer: 0.178 },
    { id: 'SW-N-GL07', from: 'SW-N-GY07', to: 'SW-N-MH07', diameter: 0.15, us: 98.61405, ds: 98.43, outer: 0.178 },
    { id: 'SW-N-GL08', from: 'SW-N-GY08', to: 'SW-N-MH08', diameter: 0.15, us: 98.49405, ds: 98.31, outer: 0.178 },
    { id: 'SW-S-P01', from: 'SW-S-MH01', to: 'SW-S-MH02', diameter: 0.3, us: 98.97, ds: 98.67, outer: 0.372 },
    { id: 'SW-S-P02', from: 'SW-S-MH02', to: 'SW-S-MH03', diameter: 0.3, us: 98.67, ds: 98.37, outer: 0.372 },
    { id: 'SW-S-P03', from: 'SW-S-MH03', to: 'SW-S-MH04', diameter: 0.3, us: 98.37, ds: 98.1, outer: 0.372 },
    { id: 'SW-S-P04', from: 'SW-S-MH04', to: 'SW-S-MH05', diameter: 0.3, us: 98.1, ds: 97.89, outer: 0.372 },
    { id: 'SW-S-P05', from: 'SW-S-MH05', to: 'SW-S-MH06', diameter: 0.3, us: 97.89, ds: 97.74, outer: 0.372 },
    { id: 'SW-S-P06', from: 'SW-S-MH06', to: 'SW-S-MH07', diameter: 0.3, us: 97.74, ds: 97.62, outer: 0.372 },
    { id: 'SW-S-P07', from: 'SW-S-MH07', to: 'SW-S-MH08', diameter: 0.3, us: 97.62, ds: 97.5, outer: 0.372 },
    { id: 'SW-S-GL01', from: 'SW-S-GY01', to: 'SW-S-MH01', diameter: 0.15, us: 100.06205, ds: 99.78, outer: 0.178 },
    { id: 'SW-S-GL02', from: 'SW-S-GY02', to: 'SW-S-MH02', diameter: 0.15, us: 99.76205, ds: 99.48, outer: 0.178 },
    { id: 'SW-S-GL03', from: 'SW-S-GY03', to: 'SW-S-MH03', diameter: 0.15, us: 99.46205, ds: 99.18, outer: 0.178 },
    { id: 'SW-S-GL04', from: 'SW-S-GY04', to: 'SW-S-MH04', diameter: 0.15, us: 99.179683, ds: 98.91, outer: 0.178 },
    { id: 'SW-S-GL05', from: 'SW-S-GY05', to: 'SW-S-MH05', diameter: 0.15, us: 98.871683, ds: 98.695765, outer: 0.178 },
    { id: 'SW-S-GL06', from: 'SW-S-GY06', to: 'SW-S-MH06', diameter: 0.15, us: 98.73405, ds: 98.55, outer: 0.178 },
    { id: 'SW-S-GL07', from: 'SW-S-GY07', to: 'SW-S-MH07', diameter: 0.15, us: 98.61405, ds: 98.43, outer: 0.178 },
    { id: 'SW-S-GL08', from: 'SW-S-GY08', to: 'SW-S-MH08', diameter: 0.15, us: 98.49405, ds: 98.31, outer: 0.178 },
    { id: 'SW-M-P01', from: 'SW-M-MH01', to: 'SW-N-MH05', diameter: 0.225, us: 98.277833, ds: 98.17, outer: 0.273 },
    { id: 'SW-M-P02', from: 'SW-M-MH02', to: 'SW-M-MH01', diameter: 0.225, us: 98.8815, ds: 98.277833, outer: 0.273 },
    { id: 'SW-M-P03', from: 'SW-M-MH03', to: 'SW-M-MH02', diameter: 0.225, us: 99.476846, ds: 98.8815, outer: 0.273 },
    { id: 'SW-M-P04', from: 'SW-M-MH04', to: 'SW-M-MH03', diameter: 0.225, us: 99.998157, ds: 99.476846, outer: 0.273 },
    { id: 'SW-M-GL01', from: 'SW-M-GY01', to: 'SW-M-MH01', diameter: 0.15, us: 99.20005, ds: 98.668181, outer: 0.178 },
    { id: 'SW-M-GL02', from: 'SW-M-GY02', to: 'SW-M-MH01', diameter: 0.15, us: 99.20005, ds: 98.668181, outer: 0.178 },
    { id: 'SW-M-GL03', from: 'SW-M-GY03', to: 'SW-M-MH02', diameter: 0.15, us: 99.713115, ds: 99.2715, outer: 0.178 },
    { id: 'SW-M-GL04', from: 'SW-M-GY04', to: 'SW-M-MH02', diameter: 0.15, us: 99.713115, ds: 99.2715, outer: 0.178 },
    { id: 'SW-M-GL05', from: 'SW-M-GY05', to: 'SW-M-MH03', diameter: 0.15, us: 100.365984, ds: 99.866846, outer: 0.178 },
    { id: 'SW-M-GL06', from: 'SW-M-GY06', to: 'SW-M-MH03', diameter: 0.15, us: 100.365984, ds: 99.866846, outer: 0.178 },
    { id: 'SW-R-GL01', from: 'SW-R-GY01', to: 'SW-M-MH01', diameter: 0.15, us: 98.858961, ds: 98.668181, outer: 0.178 },
    { id: 'SW-R-GL02', from: 'SW-R-GY02', to: 'SW-M-MH01', diameter: 0.15, us: 98.838398, ds: 98.668181, outer: 0.178 },
  ],
}

const changedNodes: Record<string, ExistingNetwork['nodes'][number]> = {
  'SW-S-MH04': { id: 'SW-S-MH04A', kind: 'Manhole', x: 424985, y: 369996.1, rim: 100.015, invert: 98.1, diameter: 1.05 },
  'SW-S-MH05': { id: 'SW-S-MH05A', kind: 'Manhole', x: 425015, y: 369996.1, rim: 99.805, invert: 97.89, diameter: 1.05 },
  'SW-N-GY03': { id: 'SW-N-GY03A', kind: 'Gully', x: 424948, y: 370003.53379, rim: 100.364155, invert: 99.454155 },
  'SW-N-GY04': { id: 'SW-N-GY04A', kind: 'Gully', x: 424978, y: 370004.718, rim: 100.052183, invert: 99.142183 },
  'SW-N-GY05': { id: 'SW-N-GY05A', kind: 'Gully', x: 425019.5, y: 370004.718, rim: 99.758225, invert: 98.848225 },
  'SW-N-GY06': { id: 'SW-N-GY06A', kind: 'Gully', x: 425052, y: 370004.39191, rim: 99.614702, invert: 98.704702 },
  'SW-S-GY03': { id: 'SW-S-GY03A', kind: 'Gully', x: 424948, y: 369996.46621, rim: 100.364155, invert: 99.454155 },
  'SW-S-GY04': { id: 'SW-S-GY04A', kind: 'Gully', x: 424978, y: 369995.282, rim: 100.052183, invert: 99.142183 },
  'SW-S-GY05': { id: 'SW-S-GY05A', kind: 'Gully', x: 425022, y: 369995.282, rim: 99.744183, invert: 98.834183 },
  'SW-S-GY06': { id: 'SW-S-GY06A', kind: 'Gully', x: 425052, y: 369995.60809, rim: 99.614702, invert: 98.704702 },
  'SW-M-GY01': { id: 'SW-M-GY01A', kind: 'Gully', x: 424996.882, y: 370022, rim: 100.10005, invert: 99.19005 },
  'SW-M-GY02': { id: 'SW-M-GY02A', kind: 'Gully', x: 425003.118, y: 370022, rim: 100.10005, invert: 99.19005 },
  'SW-M-GY03': { id: 'SW-M-GY03A', kind: 'Gully', x: 424997.3666, y: 370041, rim: 100.621115, invert: 99.711115 },
  'SW-M-GY04': { id: 'SW-M-GY04A', kind: 'Gully', x: 425002.9626, y: 370041, rim: 100.621115, invert: 99.711115 },
  'SW-R-GY01': { id: 'SW-R-GY01A', kind: 'Gully', x: 424996.53825, y: 370009.11716, rim: 99.77392, invert: 98.86392 },
  'SW-R-GY02': { id: 'SW-R-GY02A', kind: 'Gully', x: 425003.74518, y: 370008.41838, rim: 99.755355, invert: 98.845355 },
}

const changedPipes: Record<string, ExistingNetwork['pipes'][number]> = {
  'SW-N-GL03': { id: 'SW-N-GL03A', from: 'SW-N-GY03A', to: 'SW-N-MH03', diameter: 0.15, us: 99.454155, ds: 99.18, outer: 0.178 },
  'SW-N-GL04': { id: 'SW-N-GL04A', from: 'SW-N-GY04A', to: 'SW-N-MH04', diameter: 0.15, us: 99.142183, ds: 98.91, outer: 0.178 },
  'SW-N-GL05': { id: 'SW-N-GL05A', from: 'SW-N-GY05A', to: 'SW-N-MH05', diameter: 0.15, us: 98.848225, ds: 98.7, outer: 0.178 },
  'SW-N-GL06': { id: 'SW-N-GL06A', from: 'SW-N-GY06A', to: 'SW-N-MH06', diameter: 0.15, us: 98.704702, ds: 98.523423, outer: 0.178 },
  'SW-S-P03': { id: 'SW-S-P03A', from: 'SW-S-MH03', to: 'SW-S-MH04A', diameter: 0.3, us: 98.37, ds: 98.1, outer: 0.372 },
  'SW-S-P04': { id: 'SW-S-P04A', from: 'SW-S-MH04A', to: 'SW-S-MH05A', diameter: 0.3, us: 98.1, ds: 97.89, outer: 0.372 },
  'SW-S-P05': { id: 'SW-S-P05A', from: 'SW-S-MH05A', to: 'SW-S-MH06', diameter: 0.3, us: 97.89, ds: 97.74, outer: 0.372 },
  'SW-S-GL03': { id: 'SW-S-GL03A', from: 'SW-S-GY03A', to: 'SW-S-MH03', diameter: 0.15, us: 99.454155, ds: 99.18, outer: 0.178 },
  'SW-S-GL04': { id: 'SW-S-GL04A', from: 'SW-S-GY04A', to: 'SW-S-MH04A', diameter: 0.15, us: 99.142183, ds: 98.875, outer: 0.178 },
  'SW-S-GL05': { id: 'SW-S-GL05A', from: 'SW-S-GY05A', to: 'SW-S-MH05A', diameter: 0.15, us: 98.834183, ds: 98.657993, outer: 0.178 },
  'SW-S-GL06': { id: 'SW-S-GL06A', from: 'SW-S-GY06A', to: 'SW-S-MH06', diameter: 0.15, us: 98.704702, ds: 98.523423, outer: 0.178 },
  'SW-M-GL01': { id: 'SW-M-GL01A', from: 'SW-M-GY01A', to: 'SW-M-MH01', diameter: 0.15, us: 99.19005, ds: 98.668181, outer: 0.178 },
  'SW-M-GL02': { id: 'SW-M-GL02A', from: 'SW-M-GY02A', to: 'SW-M-MH01', diameter: 0.15, us: 99.19005, ds: 98.668181, outer: 0.178 },
  'SW-M-GL03': { id: 'SW-M-GL03A', from: 'SW-M-GY03A', to: 'SW-M-MH02', diameter: 0.15, us: 99.711115, ds: 99.2715, outer: 0.178 },
  'SW-M-GL04': { id: 'SW-M-GL04A', from: 'SW-M-GY04A', to: 'SW-M-MH02', diameter: 0.15, us: 99.711115, ds: 99.2715, outer: 0.178 },
  'SW-R-GL01': { id: 'SW-R-GL01A', from: 'SW-R-GY01A', to: 'SW-M-MH01', diameter: 0.15, us: 98.86392, ds: 98.668181, outer: 0.178 },
  'SW-R-GL02': { id: 'SW-R-GL02A', from: 'SW-R-GY02A', to: 'SW-M-MH01', diameter: 0.15, us: 98.845355, ds: 98.668181, outer: 0.178 },
}

// Retained SW assets have identical geometry and connectivity in both models.
// Copy each record so edits to one scenario cannot mutate the other.
export const millLaneProposed: ExistingNetwork = {
  ...millLaneDrainage,
  name: 'Mill Lane R08 · Proposed SW01',
  source: millLaneProposedSource,
  nodes: millLaneDrainage.nodes.map(n => ({ ...(changedNodes[n.id] ?? n) })),
  pipes: millLaneDrainage.pipes.map(p => ({ ...(changedPipes[p.id] ?? p) })),
}

export const millLaneChanges: Readonly<Record<string, string>> = Object.fromEntries([
  ...millLaneDrainage.nodes.map(n => [n.id, changedNodes[n.id]?.id ?? n.id]),
  ...millLaneDrainage.pipes.map(p => [p.id, changedPipes[p.id]?.id ?? p.id]),
])
