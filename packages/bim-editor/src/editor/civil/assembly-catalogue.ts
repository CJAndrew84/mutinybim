// SPDX-License-Identifier: Apache-2.0
import { civilAssemblies, type AssemblyDefinition, type CorridorDesign } from '@permitzip/bim-pack-civil/ui'

/** Built-in identifiers are reserved. Keep the active draft authoritative on
 * its own corridor, even if a copied corridor still has an older revision. */
export function availableAssemblies(design: CorridorDesign | undefined, others: readonly CorridorDesign[]): readonly AssemblyDefinition[] {
  const shared = new Map<string, AssemblyDefinition>()
  for (const d of others) for (const a of d.assemblyLibrary ?? []) {
    if ((shared.get(a.id)?.revision ?? -1) < a.revision) shared.set(a.id, a)
  }
  for (const a of design?.assemblyLibrary ?? []) shared.set(a.id, a)
  for (const a of civilAssemblies) shared.set(a.id, a)
  return [...shared.values()]
}
