// SPDX-License-Identifier: Apache-2.0
import { autoRibbonTab as currentTab } from '../../src/editor/ribbon/use-ribbon-tab-memory'
export { useRibbonTabMemory, ribbonContextKey } from '../../src/editor/ribbon/use-ribbon-tab-memory'

/** Open this host on Civil. Specific selection, drawing and tool contexts keep their native tabs. */
export function autoRibbonTab(parts: Parameters<typeof currentTab>[0]): string {
  const tab = currentTab(parts)
  return tab === 'model' ? 'civil' : tab
}
