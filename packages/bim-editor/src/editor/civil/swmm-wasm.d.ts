// SPDX-License-Identifier: Apache-2.0
declare module '@fileops/swmm-wasm-web' {
  export default function createModule(options: {
    print: (s: string) => void, printErr: (s: string) => void
  }): Promise<{
    FS: {
      writeFile: (name: string, contents: string) => void
      readFile: (name: string) => Uint8Array
    }
    ccall: (func: string, type: string, args: string[], values: string[]) => number
    _malloc: (size: number) => number
    _free: (p: number) => void
    _swmm_start: (save: number) => number
    _swmm_step: (p: number) => number
    _swmm_end: () => number
    _swmm_report: () => number
    _swmm_close: () => number
    HEAPF64: Float64Array
  }>
}
