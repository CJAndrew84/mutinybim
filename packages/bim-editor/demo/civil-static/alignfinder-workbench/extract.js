/* Local or explicitly hosted regional extracts. Never calls an OSM query API. */
(function(root){'use strict';
const MAX_BYTES=80*1024*1024, ATTR='© OpenStreetMap contributors (ODbL)';
function validBox(b){return Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[0]>=-180&&b[2]<=180&&b[1]>=-90&&b[3]<=90&&b[0]<b[2]&&b[1]<b[3];}
function contains(a,b){return a[0]<=b[0]+1e-9&&a[1]<=b[1]+1e-9&&a[2]>=b[2]-1e-9&&a[3]>=b[3]-1e-9;}
function validate(d){if(!d||d.type!=='FeatureCollection'||d.alignment_extract_version!==1||!validBox(d.coverage_bbox)||!Array.isArray(d.features)||!d.source||typeof d.source.name!=='string'||d.source.license!=='ODbL-1.0')throw Error('Not an Alignment Finder OSM extract. Prepare a regional PBF with prepare_osm.py (see help).');if(d.features.length>350000)throw Error('Extract has too many features for browser analysis; prepare a smaller study extract.');return d;}
function readText(s){let d;try{d=JSON.parse(s);}catch{throw Error('Invalid JSON in prepared extract (check the file or hosted path).');}return validate(d);}
function geometry(c){if(!Array.isArray(c)||c.length<2||!c.slice(0,2).every(Number.isFinite)||Math.abs(c[0])>180||Math.abs(c[1])>90)throw Error('Invalid WGS84 coordinate in extract');return {lon:c[0],lat:c[1]};}
function path(c,ring=false){if(!Array.isArray(c)||c.length<(ring?4:2))throw Error('Incomplete extract geometry');let p=c.map(geometry);if(ring&&(p[0].lon!==p.at(-1).lon||p[0].lat!==p.at(-1).lat))throw Error('Unclosed polygon ring in extract');return p;}
function overlaps(a,b){return a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];}
function select(d,box,classification){validate(d);if(!validBox(box)||!contains(d.coverage_bbox,box))throw Error('Extract does not cover the entire padded study area. Prepare a larger extract.');let elements=[],id=0;
 for(const f of d.features){if(!f||f.type!=='Feature'||!f.geometry||!f.properties)throw Error('Invalid feature in extract');let t=f.properties;if(!classification(t))continue;if(f.bbox&&validBox(f.bbox)&&!overlaps(f.bbox,box))continue;let {type,coordinates:c}=f.geometry;
  function polygon(rings){if(!Array.isArray(rings)||!rings.length)throw Error('Empty polygon');elements.push({type:'relation',id:++id,tags:{...t,type:'multipolygon'},members:rings.map((r,i)=>({type:'way',role:i?'inner':'outer',geometry:path(r,true)}))});}
  function line(c){elements.push({type:'way',id:++id,tags:{...t,area:'no'},geometry:path(c)});}
  if(type==='Polygon')polygon(c);else if(type==='MultiPolygon')c.forEach(polygon);else if(type==='LineString')line(c);else if(type==='MultiLineString')c.forEach(line);else if(type!=='Point'&&type!=='MultiPoint')throw Error('Unsupported extract geometry '+type);
 }
 return {elements,source:d.source,coverage:d.coverage_bbox};
}
async function fromFile(file){if(!file||file.size>MAX_BYTES)throw Error('Choose a prepared extract no larger than 80 MB');return readText(await file.text());}
async function fromHosted(fetcher=globalThis.fetch){const r=await fetcher('./data/study.geojson',{cache:'no-cache'});if(!r.ok)throw Error('No hosted regional extract found (data/study.geojson). Import a prepared extract or deploy one with the app.');const len=Number(r.headers?.get('content-length'));if(len>MAX_BYTES)throw Error('Hosted extract exceeds 80 MB');const b=await r.blob();if(b.size>MAX_BYTES)throw Error('Hosted extract exceeds 80 MB');return readText(await b.text());}
const api={validBox,contains,validate,select,readText,fromFile,fromHosted,ATTR};if(typeof module!=='undefined')module.exports=api;else root.ExtractSource=api;
})(typeof self!=='undefined'?self:this);
