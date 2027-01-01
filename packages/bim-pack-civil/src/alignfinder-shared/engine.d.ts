// SPDX-License-Identifier: Apache-2.0
/** Typed boundary to the shared original AlignFinder concept engine. Coordinates in metres. */
export type Point = [number,number];
export interface Grid {
  w:number;h:number;n:number;step:number;minX:number;minY:number;
  z:Float32Array;land:Uint8Array;mask:Uint8Array;blocked:Uint8Array;screenFactors?:Float32Array;
  point(i:number):Point;index(p:Point):number;
  strategic?:boolean;tieTerrain?:boolean;crossingFeatures?:import("../geographic-context").GeographicCrossingFeature[];
  edgeSafe?:(a:Point,b:Point)=>boolean;visitLimit?:number;
}
export interface Variant {name:string;land:number;terrain:number;turn:number;div:number}
export interface SearchConfig {radius:number;grade:number;factors:number[];via?:Point[];width?:number;base?:number;earthRate?:number;preset?:string;terminalTieIns?:boolean;finishVerticalMode?:string;preferFinishDescent?:boolean;engineering?:Record<string,number|boolean>;performance?:Record<string,number>;crossings?:{mode:string;optimize:boolean;weight:number}}
export interface SearchResult {points:Point[];ids:number[];score:number}
export interface ConceptRoute extends SearchResult {name:string;length:number;stations:{p:Point;s:number;z:number;design:number}[];feasible:boolean;unfitted:number;issues:unknown[]}
interface Engine {
  projection(a:Point,b:Point):{xy(ll:Point):Point;ll(xy:Point):Point};
  gridFor(a:Point,b:Point,margin:number,step:number,via?:Point[]):Grid;
  search(g:Grid,a:Point,b:Point,cfg:SearchConfig,v:Variant,prior:Float32Array):SearchResult|null;
  solve(g:Grid,a:Point,b:Point,cfg:SearchConfig):ConceptRoute[];
  variants:Variant[];
}
declare const engine:Engine;
export default engine;
