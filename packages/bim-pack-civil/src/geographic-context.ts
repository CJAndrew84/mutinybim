// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { GeographicStudy } from "./geographic-optioneering";

export const contextCategories=["Open / unclassified","Agriculture / grass","Woodland","Built-up (undifferentiated)","Water / wetland","Protected / environmental","Transport (undifferentiated)","Residential","Industrial","Commercial","Roads","Railways","Utilities"] as const;
export type ContextCategory=typeof contextCategories[number];
const tags=z.record(z.string(),z.unknown());
const point=z.tuple([z.number().min(-180).max(180),z.number().min(-90).max(90)]).rest(z.number());
const line=z.array(point).min(2).max(200000);
const ring=line.min(4);
const poly=z.array(ring).min(1);
const geometry=z.discriminatedUnion("type",[
  z.object({type:z.literal("Point"),coordinates:point}),
  z.object({type:z.literal("MultiPoint"),coordinates:z.array(point)}),
  z.object({type:z.literal("LineString"),coordinates:line}),
  z.object({type:z.literal("MultiLineString"),coordinates:z.array(line)}),
  z.object({type:z.literal("Polygon"),coordinates:poly}),
  z.object({type:z.literal("MultiPolygon"),coordinates:z.array(poly)})
]);
const collection=z.object({type:z.literal("FeatureCollection"),features:z.array(z.object({type:z.literal("Feature"),properties:tags,geometry})).max(150000),source:z.object({name:z.string(),snapshot:z.string().optional(),license:z.string().optional()}).optional()});

export function geographicContextCategory(t:Record<string,unknown>):number|null{
  const explicit=contextCategories.indexOf(t.category as ContextCategory);
  if(explicit>=0)return explicit;
  const land=String(t.landuse??""),building=String(t.building??t["building:part"]??""),natural=String(t.natural??"");
  if(t.telecom||t.cable||t.power||t.man_made==="pipeline"||t.utility||t.pipeline||t.waterway==="pipeline")return 12;
  if(t.railway&&t.railway!=="no")return 11;
  if(t.highway&&t.highway!=="no")return 10;
  if(["industrial","warehouse","manufacture"].includes(land)||["industrial","warehouse","factory"].includes(building))return 8;
  if(["commercial","retail","office"].includes(land)||["commercial","retail","office","supermarket"].includes(building))return 9;
  if(land==="residential"||["house","apartments","residential","terrace","detached","semidetached_house","bungalow","dormitory","flats","cabin"].includes(building))return 7;
  if(t.boundary==="protected_area"||t.boundary==="national_park"||t.leisure==="nature_reserve"||t.leisure==="park"||t.protection_title)return 5;
  if(t.water||t.waterway||["water","wetland"].includes(natural))return 4;
  if(natural==="wood"||land==="forest")return 2;
  if(["farmland","grass","meadow","orchard","farmyard"].includes(land)||["grassland","scrub","heath"].includes(natural))return 1;
  if(building&&building!=="no"||["developed","construction","brownfield","institutional","education","medical","military","religious","entertainment","pedestrian"].includes(land))return 3;
  return null;
}
type XY=readonly [number,number];
export type GeographicCrossingFeature={kind:"road"|"rail"|"water";cls:string;name:string;id:number;lines?:XY[][];rings?:XY[][]};
/** Rasterize actual WGS84 mapped features, preserving overlapping category bits.
 * Missing mapping is not clearance. Point and line footprint is a grid-cell
 * screening proxy, not land take or a utility easement. */
export function rasterizeGeographicContext(study:GeographicStudy,raw:unknown,sourceName:string){
  const file=collection.parse(raw),g=study.g,mask=new Uint16Array(g.n),crossings:GeographicCrossingFeature[]=[];
  const xy=([lon,lat]:z.infer<typeof point>):XY=>study.p.xy([lat,lon]);
  const paint=(a:XY,b:XY,fn:(i:number,p:XY)=>void,pad=0)=>{
    const x0=Math.max(0,Math.ceil((Math.min(a[0],b[0])-pad-g.minX)/g.step)),x1=Math.min(g.w-1,Math.floor((Math.max(a[0],b[0])+pad-g.minX)/g.step));
    const y0=Math.max(0,Math.ceil((Math.min(a[1],b[1])-pad-g.minY)/g.step)),y1=Math.min(g.h-1,Math.floor((Math.max(a[1],b[1])+pad-g.minY)/g.step));
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)fn(y*g.w+x,[g.minX+x*g.step,g.minY+y*g.step]);
  };
  const radius=g.step/Math.SQRT2;
  const inside=(p:XY,r:readonly XY[])=>{
    let hit=false,b=r.at(-1);
    for(const a of r){
      if(!b)return false;
      if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;
      b=a;
    }
    return hit;
  };
  for(const f of file.features){
    const code=geographicContextCategory(f.properties);if(code===null)continue;
    const mark=(i:number)=>{mask[i]=(mask[i]??0)|(1<<code);};
    const segment=(a:XY,b:XY)=>paint(a,b,(i,p)=>{const dx=b[0]-a[0],dy=b[1]-a[1],d=dx*dx+dy*dy,t=d?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/d)):0;if(Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy)<=radius)mark(i);},radius);
    const trace=(r:readonly XY[])=>{
      let previous:XY|undefined;
      for(const current of r){
        if(previous)segment(previous,current);
        previous=current;
      }
    };
    const polygon=(r:z.infer<typeof ring>)=>{const outline=r.map(xy);trace(outline);return outline;};
    const area=(p:z.infer<typeof poly>)=>{
      const [outer,...holes]=p.map(polygon);
      if(!outer)return;
      let xmin=Infinity,ymin=Infinity,xmax=-Infinity,ymax=-Infinity;
      for(const v of outer){xmin=Math.min(xmin,v[0]);xmax=Math.max(xmax,v[0]);ymin=Math.min(ymin,v[1]);ymax=Math.max(ymax,v[1]);}
      paint([xmin,ymin],[xmax,ymax],(i,v)=>{if(inside(v,outer)&&!holes.some(r=>inside(v,r)))mark(i);});
    };
    const geom=f.geometry;
    if(!study.strategic&&[4,10,11].includes(code)){
      const t=f.properties,kind=code===4?"water":code===10?"road":"rail",cls=String(code===4?t.waterway??t.water??"unclassified water":code===10?t.highway??"unclassified":t.railway??"rail").replace(/_link$/,""),base={kind,cls,name:String(t.name??""),id:crossings.length+1} as const;
      if(geom.type==="LineString")crossings.push({...base,lines:[geom.coordinates.map(xy)]});
      if(geom.type==="MultiLineString")crossings.push({...base,lines:geom.coordinates.map(r=>r.map(xy))});
      if(kind==="water"&&geom.type==="Polygon")crossings.push({...base,rings:geom.coordinates.map(r=>r.map(xy))});
      if(kind==="water"&&geom.type==="MultiPolygon")for(const p of geom.coordinates)crossings.push({...base,id:crossings.length+1,rings:p.map(r=>r.map(xy))});
    }
    switch(geom.type){
      case "Point":{const p=xy(geom.coordinates);segment(p,p);break;}
      case "MultiPoint":for(const c of geom.coordinates){const p=xy(c);segment(p,p);}break;
      case "LineString":trace(geom.coordinates.map(xy));break;
      case "MultiLineString":for(const l of geom.coordinates)trace(l.map(xy));break;
      case "Polygon":area(geom.coordinates);break;
      case "MultiPolygon":for(const p of geom.coordinates)area(p);break;
    }
  }
  return {mask:Array.from(mask),crossings,source:[file.source?.name??sourceName,file.source?.snapshot,file.source?.license].filter(Boolean).join(" · ")};
}
