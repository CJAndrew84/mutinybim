// SPDX-License-Identifier: Apache-2.0
import type { ExistingNetwork } from "./existing-types";

/** Existing grid metres. Superseded links are absent from the connected network. */
export interface DiversionPlan {
  network: ExistingNetwork;
  /** All replacement and reconnection link IDs in network, including regraded incident pipes. */
  pipes: string[];
  /** Moved and newly introduced structures only. Use endpoints of pipes to obtain interface structures. */
  nodes: string[];
  /** One row per source asset marked Divert plus any consequential tie-ins. */
  rows: {
    id: string; kind: "Gully" | "Manhole" | "Pipe" | "Outfall"; reason: string;
    required: boolean; replacements: string[]; length: number; shift: number;
    flowLps?: number; capacityLps?: number; minGap?: number; minCover?: number; issues: string[];
  }[];
  warnings: string[];
  blocked: string[];
}
