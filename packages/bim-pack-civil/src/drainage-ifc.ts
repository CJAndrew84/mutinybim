// SPDX-License-Identifier: Apache-2.0
import type { DrainageJob } from './drainage-planner';
import type { ImportedDrainageJob } from './drainage-exchange';

type Job = (DrainageJob & {Imported?: false}) | ImportedDrainageJob;
type Pipe = Job['Pipes'][number];
type Node = Job['Nodes'][number];
type Vec = [number, number, number];
type Product = {key: string; ref: string; placement: string; position: Vec; ports: string[]};
type Chamber = Product & {n: Node; trim: (x: number, y: number) => number};
type Asset = {
  key: string; id: string; name: string; kind: string; entity: string; type: string;
  position: Vec; items: string[]; values: Record<string, unknown>; utility?: boolean;
};

// Browser/Node IFC 4.3 (ADD2) writer. Grid and local coordinates in metres.
// Illustrative models only. Connections indicate logical flow between ports.
// A nominal chamber face does not imply a formed opening, joint or fitting.
const disclaimer = "PRELIMINARY. Verify survey, levels, hydraulics, sizes, clearances and construction details.";
function requireThat(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function positive(x: number, name: string) {
  requireThat(Number.isFinite(x) && x > 0, "Check " + name);
  return x;
}
function real(x: number) {
  requireThat(Number.isFinite(x) && Math.abs(x) < 1e21, "Invalid IFC number.");
  return x.toFixed(10).replace(/0+$/, "");
}
function quote(value: unknown) {
  if (value == null) return "$";
  // Encode non-basic characters as UTF-16 code units, including surrogate pairs.
  return "'" + String(value).replaceAll("'", "''").replace(/[^ -~]|\\/g,
    c => "\\X2\\" + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0") + "\\X0\\") + "'";
}
function globalId(key: string) {
  // Deterministic FNV-1a 128-bit identifier, with the 22-character IFC encoding.
  let h = 0x6c62272e07bb014262b821756295c58dn;
  for (const b of new TextEncoder().encode(key)) {
    h = BigInt.asUintN(128, (h ^ BigInt(b)) * 0x1000000000000000000013bn);
  }
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
  let id = "";
  for (let i = 0; i < 22; i++, h >>= 6n) id = alphabet[Number(h & 63n)] + id;
  return id;
}
const list = (entries: string[]) => "(" + entries.join(",") + ")";
const minus = (a: Vec, b: Vec): Vec => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const plus = (a: Vec, b: Vec): Vec => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const scaled = (a: Vec, k: number): Vec => [a[0]*k, a[1]*k, a[2]*k];
const unit = (a: Vec) => scaled(a,1/positive(Math.hypot(...a),"axis length"));

export function writeIfc(job: Job): string {
  const {Nodes:nodes, Pipes:pipes, Utilities:utilities=[], ProjectId:projectId, Revision:revision, Origin:o} = job;
  requireThat(projectId && o && [o.x,o.y,o.z].every(Number.isFinite), "Provide a project ID and survey origin.");
  requireThat(job.CRS === "EPSG:27700" && (job.Units ?? "m") === "m", "Expected an EPSG:27700 grid in metres.");
  requireThat(Array.isArray(nodes) && Array.isArray(pipes) && Array.isArray(utilities) &&
    (nodes.length || utilities.length), "No drainage or utility records.");
  const ids = new Set<string>();
  for (const a of [...nodes,...pipes,...utilities]) {
    requireThat(typeof a.Id === "string" && a.Id.trim() && !ids.has(a.Id), "Missing or duplicate asset ID " + a.Id);
    ids.add(a.Id);
  }
  const local = (x: number, y: number, z: number): Vec => {
    requireThat([x,y,z].every(Number.isFinite), "Invalid grid coordinates.");
    return [x-o.x,y-o.y,z-o.z];
  };
  const lines: string[] = [], globalIds = new Set<string>();
  function add(text: string) {
    const ref = "#" + (lines.length+1);
    lines.push(ref + "=" + text + ";");
    return ref;
  }
  function root(key: string, name?: string, description?: string) {
    const id = globalId(JSON.stringify([projectId,key]));
    requireThat(!globalIds.has(id), "Duplicate IFC object identity " + key);
    globalIds.add(id);
    return [quote(id),"$",quote(name),quote(description)].join(",");
  }
  const point = (a: number[]) => add("IFCCARTESIANPOINT("+list(a.map(real))+")");
  const dir = (a: Vec) => add("IFCDIRECTION("+list(unit(a).map(real))+")");
  function axis(p: Vec,z?: Vec) {
    if (!z) return add("IFCAXIS2PLACEMENT3D("+point(p)+",$,$)");
    const x: Vec = Math.hypot(z[0],z[1]) > 1e-9 ? [-z[1],z[0],0] : [1,0,0];
    return add("IFCAXIS2PLACEMENT3D("+point(p)+","+dir(z)+","+dir(x)+")");
  }
  const zero = axis([0,0,0]), up = dir([0,0,1]);
  const plane = add("IFCAXIS2PLACEMENT2D("+point([0,0])+",$)");
  const ctx = add("IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-7,"+zero+",$)");
  const metre = add("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)");
  const area = add("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)");
  const volume = add("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)");
  const units = add("IFCUNITASSIGNMENT("+list([metre,area,volume])+")");
  const crs = add("IFCPROJECTEDCRS('EPSG:27700','British National Grid','OSGB36',"+quote(job.VerticalDatum)+",$,$,"+metre+")");
  add("IFCMAPCONVERSION("+[ctx,crs,real(o.x),real(o.y),real(o.z),"1.","0.","1."].join(",")+")");
  const project = add("IFCPROJECT("+root("project",projectId,disclaimer)+",$,$,'PRELIMINARY',("+ctx+"),"+units+")");
  const sitePlace = add("IFCLOCALPLACEMENT($,"+zero+")");
  const site = add("IFCSITE("+root("site","Highway",disclaimer)+",$,"+sitePlace+",$,$,.ELEMENT.,$,$,$,$,$)");
  add("IFCRELAGGREGATES("+root("site-membership")+","+project+",("+site+"))");
  const place = (p: Vec,parent=sitePlace,z?: Vec) => add("IFCLOCALPLACEMENT("+parent+","+axis(p,z)+")");
  const profiles = new Map<string, string>(), styles = new Map<string, string>();
  function profile(width: number,wall=0,height=0) {
    positive(width-2*wall,"section width");
    if (height) positive(height-2*wall,"section height");
    const key = [width,wall,height].join("/");
    if (!profiles.has(key)) {
      const type = (height ? "RECTANGLE" : "CIRCLE") + (wall ? "HOLLOW" : "");
      const size = height ? real(width)+","+real(height) : real(width/2);
      const detail = wall ? ","+real(wall)+(height ? ",$,$" : "") : "";
      profiles.set(key,add("IFC"+type+"PROFILEDEF(.AREA.,$,"+plane+","+size+detail+")"));
    }
    const ref = profiles.get(key);
    requireThat(ref, "Missing cross-section profile");
    return ref;
  }
  const colours = {pipe:[.08,.57,.78],chamber:[.66,.72,.77],iron:[.17,.22,.25],
    edge:[.95,.58,.15],utility:[.93,.34,.16],water:[.21,.44,.83],gas:[.89,.74,.16],power:[.83,.17,.14]};
  function solid(section: string,position: string,depth: number,colour: keyof typeof colours) {
    const item = add("IFCEXTRUDEDAREASOLID("+section+","+position+","+up+","+real(positive(depth,"extrusion depth"))+")");
    if (!styles.has(colour)) {
      const rgb = add("IFCCOLOURRGB($,"+colours[colour].map(real).join(",")+")");
      const shade = add("IFCSURFACESTYLESHADING("+rgb+",0.)");
      styles.set(colour,add("IFCSURFACESTYLE("+quote(colour)+",.BOTH.,("+shade+"))"));
    }
    add("IFCSTYLEDITEM("+item+",("+styles.get(colour)+"),$)");
    return item;
  }
  function sweep(a: Vec,b: Vec,bore: number,wall: number,colour: keyof typeof colours) {
    const delta = minus(b,a);
    return solid(profile(bore+2*wall,wall),axis(a,delta),Math.hypot(...delta),colour);
  }
  function properties(key: string,ref: string,values: Record<string,unknown>) {
    const fields = [];
    for (const [name,value] of Object.entries(values)) {
      if (value == null) continue;
      const measure = name.endsWith("M3") ? "IFCVOLUMEMEASURE" : name.endsWith("M2") ? "IFCAREAMEASURE" :
        name.endsWith("M") ? "IFCLENGTHMEASURE" : "IFCREAL";
      const typed = typeof value === "number" ? measure+"("+real(value)+")" :
        typeof value === "boolean" ? (value ? "IFCBOOLEAN(.T.)" : "IFCBOOLEAN(.F.)") : "IFCTEXT("+quote(value)+")";
      fields.push(add("IFCPROPERTYSINGLEVALUE("+quote(name)+",$,"+typed+",$)"));
    }
    const set = add("IFCPROPERTYSET("+root("set:"+key,"Drainage concept")+","+list(fields)+")");
    add("IFCRELDEFINESBYPROPERTIES("+root("set-membership:"+key)+",("+ref+"),"+set+")");
  }
  function pipeQuantities(product: Product,p: Pipe,plan: number,trimmed: number) {
    const fields = [];
    const quantities: [string,string,number | undefined][] = [
      ["LENGTH","PlanLength",plan],["LENGTH","TrimmedLength",trimmed],
      ["VOLUME","GrossTrenchVolume",p.GrossTrenchM3],["VOLUME","BeddingVolume",p.BeddingM3]
    ];
    for (const [kind,name,value] of quantities) {
      if (value == null) continue;
      fields.push(add("IFCQUANTITY"+kind+"("+quote(name)+",$,$,"+real(value)+",$)"));
    }
    const basis = "Plan between nodes. Barrel between nominal faces. Gross trench includes bedding. No chamber deductions.";
    const set = add("IFCELEMENTQUANTITY("+root("quantity:"+product.key,"Preliminary pipe quantities")+
      ","+quote(basis)+","+list(fields)+")");
    add("IFCRELDEFINESBYPROPERTIES("+root("quantity-membership:"+product.key)+",("+product.ref+"),"+set+")");
  }
  properties("project",project,{
    Status:"PRELIMINARY",ProjectId:projectId,Revision:String(revision ?? "unspecified"),HostGeometryKey:job.SourceFingerprint,
    Source:job.Imported ? "Imported gravity network" : "Proposed network",Units:"m",CRS:job.CRS,VerticalDatum:job.VerticalDatum,
    Constraints:job.Constraints?.join(" | "),ChecksRequired:job.ReviewRequired?.join(" | "),
    Limitations:"Nominal walls, rings, frames, grates and outlet markers. No openings, joints, bedding or hydraulic approval.",
    SelectedSeparationM:job.Settings?.clearance,UnresolvedConflicts:job.Imported ? undefined : job.Conflicts?.length,
    UnsampledTerrainPoints:job.Summary?.missing,ContributingAreaM2:job.Summary?.area,OutletFlowLps:job.Summary?.flow,
    RainfallMmPerHour:job.Settings?.rain,RunoffCoefficient:job.Settings?.runoff,StormDurationMinutes:job.Settings?.duration,
    DischargeLimitLps:job.Settings?.discharge,BlockStormExcessM3:job.Summary?.blockStormExcessM3
  });
  const assets: Product[] = [], drainage: string[] = [], chambers = new Map<string, Chamber>();
  function asset({key,id,name,kind,entity,type,position,items,values,utility=false}: Asset): Product {
    const placement = place(position);
    const shape = add("IFCSHAPEREPRESENTATION("+ctx+",'Body','SweptSolid',"+list(items)+")");
    const product = add("IFCPRODUCTDEFINITIONSHAPE($,$,("+shape+"))");
    const ref = add(entity+"("+root(key,name || id,disclaimer)+",$,"+placement+","+product+","+quote(id)+",."+type+".)");
    const issues = job.Imported ? undefined : job.Conflicts?.filter(c => c.Asset === id || c.Other === id);
    const related = issues?.map(c => c.Asset === id ? c.Other : c.Asset);
    properties(key,ref,{AssetId:id,Kind:kind,Revision:String(revision ?? "unspecified"),Status:"PRELIMINARY",
      UnresolvedConflicts:issues?.length,CheckAgainst:related?.length ? related.join(", ") : undefined,...values});
    const record = {key,ref,placement,position,ports:[]};
    assets.push(record);
    if (!utility) drainage.push(ref);
    return record;
  }
  const incoming = new Map<string,Pipe[]>(), nodeMap = new Map<string,Node>(nodes.map(n => [n.Id,n]));
  for (const p of pipes) {
    const a=nodeMap.get(p.USNode), b=nodeMap.get(p.DSNode);
    requireThat(a && b && a !== b && a.Type !== "Outfall","Check pipe endpoints on " + p.Id);
    requireThat(Number.isFinite(p.USInvert) && Number.isFinite(p.DSInvert) && p.USInvert > p.DSInvert,
      "Expected a falling gravity pipe " + p.Id);
    positive(p.Diameter,"pipe bore " + p.Id);
    positive(p.WallM,"pipe wall " + p.Id);
    const arrivals = incoming.get(p.DSNode) ?? [];
    arrivals.push(p);
    incoming.set(p.DSNode,arrivals);
  }
  for (const n of nodes) {
    const gully = n.Type === "Gully", outlet = n.Type === "Outfall";
    requireThat(gully || outlet || n.Type === "Manhole","Unsupported node type " + n.Type);
    const square = n.Width > 0, size = outlet ? 0 : positive(square ? n.Width : n.Diameter,"internal size " + n.Id);
    const wall = gully ? .075 : .15, sump = n.SumpDepth ?? 0;
    requireThat(Number.isFinite(sump) && sump >= 0,"Invalid sump depth " + n.Id);
    const depth = positive(n.CoverLevel-n.InvertLevel+sump,"node depth " + n.Id);
    const floor = n.InvertLevel-sump, width = size+2*wall;
    const position = local(n.Easting,n.Northing,floor), items = [];
    const vertical = (z: number,h: number,outer: number,thickness: number,colour: keyof typeof colours,rect=square) =>
      solid(profile(outer,thickness,rect ? outer : 0),axis([0,0,z]),h,colour);
    if (outlet) {
      // Short sleeve follows each pipe beyond the endpoint. No assumed receiving water level.
      const arrivals = incoming.get(n.Id);
      requireThat(arrivals?.length,"Outfall needs an incoming pipe " + n.Id);
      for (const p of arrivals) {
        const a = nodeMap.get(p.USNode);
        requireThat(a, "Missing upstream node " + p.USNode);
        const v = unit([n.Easting-a.Easting,n.Northing-a.Northing,p.DSInvert-p.USInvert]);
        const start: Vec = [0,0,p.DSInvert-floor+p.Diameter/2];
        items.push(sweep(start,plus(start,scaled(v,.3)),p.Diameter,.075,"edge"));
      }
    } else {
      const frameH = Math.min(.09,depth*.15), frameW = Math.min(.06,size*.12);
      items.push(vertical(-wall,wall,width,0,"chamber"));
      const count = Math.ceil((depth-frameH)/.9);
      requireThat(count > 0 && count <= 1000,"Check node depth " + n.Id);
      const ring = (depth-frameH)/count;
      for (let i=0;i<count;i++) items.push(vertical(i*ring,ring,width,wall,"chamber"));
      items.push(vertical(depth-frameH,frameH,width,wall+frameW,"iron"));
      const free = size-2*frameW, h = frameH*.65;
      if (gully) {
        const bars = 7, spacing = free/bars;
        for (let i=0;i<bars;i++) {
          const y = spacing*(i+.5)-free/2, w = spacing*.48;
          const l = square ? free : 2*Math.sqrt((free/2)**2-(Math.abs(y)+w/2)**2);
          items.push(solid(profile(l,0,w),axis([0,y,depth-h]),h,"iron"));
        }
      } else items.push(vertical(depth-h,h,free,0,"iron"));
    }
    const product = asset({key:"node:"+n.Id,id:n.Id,name:n.Name,kind:n.Type,position,items,
      entity:gully ? "IFCWASTETERMINAL" : outlet ? "IFCPIPEFITTING" : "IFCDISTRIBUTIONCHAMBERELEMENT",
      type:gully ? "GULLYSUMP" : outlet ? "EXIT" : "MANHOLE",
      values:{EastingM:n.Easting,NorthingM:n.Northing,CoverLevelM:n.CoverLevel,InvertLevelM:n.InvertLevel,
        HostCorridor:n.HostId,ChainageM:n.ChainageM,Side:n.Side,SitingReason:n.Reason,ChannelLevelM:n.ChannelLevelM,
        ContributingAreaM2:n.AreaM2,FlowLps:n.FlowLps,InvertDepthM:n.CoverLevel-n.InvertLevel,SumpDepthM:sump,InvertLocked:n.Locked,
        InternalSizeM:outlet ? undefined : size,WallM:outlet ? undefined : wall,
        Form:outlet ? "Outlet marker" : square ? "Square" : "Circular"}});
    chambers.set(n.Id,{...product,n,trim:(dx,dy) => outlet ? 0 : width/2/(square ? Math.max(Math.abs(dx),Math.abs(dy)) : 1)});
  }
  const systemType = job.Imported ? "DRAINAGE" : "STORMWATER";
  function connect(key: string,from: Product,to: Product,p: Vec,direction: Vec) {
    function port(owner: Product,flow: string,vec: Vec) {
      const placement = place(minus(p,owner.position),owner.placement,vec);
      const ref = add("IFCDISTRIBUTIONPORT("+root("port:"+key+":"+flow,key)+",$,"+placement+",$,."+flow+".,.PIPE.,."+systemType+".)");
      owner.ports.push(ref);
      return ref;
    }
    const source = port(from,"SOURCE",direction), sink = port(to,"SINK",scaled(direction,-1));
    add("IFCRELCONNECTSPORTS("+root("join:"+key)+","+source+","+sink+",$)");
  }
  for (const p of pipes) {
    const a = chambers.get(p.USNode), b = chambers.get(p.DSNode);
    requireThat(a && b, "Missing chambers for " + p.Id);
    const dx = b.n.Easting-a.n.Easting, dy = b.n.Northing-a.n.Northing;
    const run = positive(Math.hypot(dx,dy),"plan length " + p.Id);
    const ux = dx/run, uy = dy/run;
    const from = a.trim(ux,uy), to = run-b.trim(ux,uy);
    positive(to-from,"clear length after chamber trims " + p.Id);
    const bore = p.Diameter, wall = p.WallM, gradient = (p.USInvert-p.DSInvert)/run;
    const position = local(a.n.Easting,a.n.Northing,p.USInvert+bore/2);
    const direction: Vec = [ux,uy,-gradient], start = scaled(direction,from), end = scaled(direction,to);
    const product = asset({key:"pipe:"+p.Id,id:p.Id,name:p.Name,kind:job.Imported ? "Gravity pipe" : "Storm pipe",
      entity:"IFCPIPESEGMENT",type:"RIGIDSEGMENT",position,items:[sweep(start,end,bore,wall,"pipe")],
      values:{USNode:p.USNode,DSNode:p.DSNode,USInvertM:p.USInvert,DSInvertM:p.DSInvert,BoreM:bore,WallM:wall,Material:p.Material,
        GradientFallPerRun:gradient,FlowLps:p.FlowLps,CapacityLps:p.CapacityLps,PlanLengthM:run,
        OutsideDiameterM:bore+2*wall,NominalWall:p.NominalWall,MissingCoverSamples:p.MissingCoverSamples,
        TrimmedLengthM:Math.hypot(...minus(end,start)),MinCoverM:p.MinCoverM,GrossTrenchM3:p.GrossTrenchM3,BeddingM3:p.BeddingM3,
        IndicativeTrenchWidthM:p.IllustrativeTrenchWidthM,BeddingDepthM:p.BeddingDepthM,StockLengthM:p.StockLengthM,
        StockCountUpperEstimate:p.StockCountUpperEstimate}});
    pipeQuantities(product,p,run,Math.hypot(...minus(end,start)));
    connect(p.Id+":US",a,product,plus(position,start),direction);
    connect(p.Id+":DS",product,b,plus(position,end),direction);
  }
  for (const u of utilities) {
    requireThat(u.Points?.length >= 2 && u.Kind,"Missing utility route " + u.Id);
    const points = u.Points.map(p => local(p.x,p.y,p.z));
    const position = points[0];
    requireThat(position, "Missing utility start");
    const path = points.map(pt => minus(pt,position));
    const kind = String(u.Kind).toLowerCase();
    const colour = kind === "water" || kind === "gas" || kind === "power" ? kind : "utility";
    const items = path.slice(1).map((p,i) => {
      const prior = path[i];
      requireThat(prior, "Missing utility point");
      return sweep(prior,p,positive(u.Diameter,"utility diameter " + u.Id),0,colour);
    });
    // A utility route is an external envelope. Its material and construction are unknown.
    asset({key:"utility:"+u.Id,id:u.Id,name:u.Kind+" "+u.Id,kind:u.Kind,
      entity:"IFCBUILDINGELEMENTPROXY",type:"NOTDEFINED",position,items,utility:true,
      values:{EnvelopeDiameterM:u.Diameter,Source:u.Source,Representation:"Reference envelope only. Verify location and depth."}});
  }
  for (const a of assets) {
    if (a.ports.length) add("IFCRELNESTS("+root("ports:"+a.key)+","+a.ref+","+list(a.ports)+")");
  }
  if (drainage.length) {
    const system = add("IFCDISTRIBUTIONSYSTEM("+root("system","Gravity drainage") + ",$,$,."+systemType+".)");
    add("IFCRELASSIGNSTOGROUP("+root("system-membership")+","+list(drainage)+",$,"+system+")");
  }
  add("IFCRELCONTAINEDINSPATIALSTRUCTURE("+root("assets")+","+list(assets.map(a => a.ref))+","+site+")");
  const timestamp = new Date().toISOString().slice(0,19);
  return ["ISO-10303-21;","HEADER;","FILE_DESCRIPTION(('Preliminary drainage and utility review'),'2;1');",
    "FILE_NAME('review.ifc',"+quote(timestamp)+",('Concept'),('Concept'),'Highway study','Highway study','');",
    "FILE_SCHEMA(('IFC4X3_ADD2'));","ENDSEC;","DATA;",...lines,"ENDSEC;","END-ISO-10303-21;",""].join("\n");
}
