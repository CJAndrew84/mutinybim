// SPDX-License-Identifier: Apache-2.0
export interface AlignFinderBenchmark {
  readonly id: "chesterfield-staveley" | "hs2-birmingham-leeds";
  readonly label: string; readonly description: string;
  readonly start: string; readonly end: string; readonly via: readonly string[];
  readonly tieIns: boolean; readonly preset: "local" | "hsr"; readonly scale: "auto";
  readonly accessPolicy: "auto"; readonly margin: string; readonly step: string;
  readonly finishVerticalMode: "auto"; readonly preferFinishDescent: boolean; readonly notice: string;
}
declare const api: { readonly studies: readonly AlignFinderBenchmark[]; get(id: string): AlignFinderBenchmark | undefined };
export default api;
