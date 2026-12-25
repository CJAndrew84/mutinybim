// SPDX-License-Identifier: Apache-2.0
import { createContext } from 'react'

export interface CivilLayer {
  readonly name: string
  readonly paths: readonly string[]
  readonly placement?: { readonly xMm: number, readonly yMm: number, readonly rotationDeg: number }
}

export interface CivilDock {
  readonly enabled: boolean
  readonly mount: HTMLElement | null
  readonly layers: readonly CivilLayer[]
  readonly setEnabled: (value: boolean) => void
  readonly setDirty: (value: boolean) => void
}

/** A dedicated civil host can dock the workspace beside its project controls. Other hosts open it full-screen. */
export const CivilDockContext = createContext<CivilDock | null>(null)
