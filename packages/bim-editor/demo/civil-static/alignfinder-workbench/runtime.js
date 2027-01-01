/* Runtime selection: prefer build-time vendored assets, then independent package CDNs.
 * Only library downloads use fallback, never a blocked geographical service. */
(function(root){'use strict';
const VERSION='2.0.1-r.1',OLD='1.30.0';
const jsd=v=>`https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@${v}/dist/`;
const unpkg=v=>`https://unpkg.com/@duckdb/duckdb-wasm@${v}/dist/`;
const base=dist=>({base:{mainModule:dist+'duckdb-base.wasm',mainWorker:dist+'duckdb-browser-base.worker.js'}});
const old=dist=>({mvp:{mainModule:dist+'duckdb-mvp.wasm',mainWorker:dist+'duckdb-browser-mvp.worker.js'},eh:{mainModule:dist+'duckdb-eh.wasm',mainWorker:dist+'duckdb-browser-eh.worker.js'}});
function candidates(origin){let dir=new URL('vendor/',origin).href;return [
 {label:'Netlify-hosted DuckDB',url:dir+'duckdb.mjs',bundles:base(dir),local:true},
 {label:'Pinned DuckDB (esm.sh / unpkg)',url:`https://esm.sh/@duckdb/duckdb-wasm@${VERSION}?bundle`,bundles:base(unpkg(VERSION))},
 {label:'Pinned DuckDB (jsDelivr)',url:`https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@${VERSION}/+esm`,bundles:base(jsd(VERSION))},
 {label:'Official DuckDB CDN example',url:'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm/+esm'},
 {label:'Compatibility DuckDB 1.30.0 (esm.sh / unpkg)',url:`https://esm.sh/@duckdb/duckdb-wasm@${OLD}?bundle`,bundles:old(unpkg(OLD))}
 ];}
function timed(p,ms,label){let t;return Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error(label+' timed out')),ms)})]).finally(()=>clearTimeout(t));}
async function localAvailable(url){try{let r=await fetch(url,{method:'HEAD',cache:'no-store',signal:AbortSignal.timeout(5000)});return r.ok&&/javascript|ecmascript/.test(r.headers.get('content-type')||'');}catch{return false;}}
// https://github.com/duckdb/duckdb-wasm/issues/2199 — initialise native CRS registry before spatial.
async function initialiseSpatial(conn,progress=()=>{}){
 let nativeCRS=true;
 try{await timed(conn.query('SELECT count(*) AS crs_count FROM duckdb_coordinate_systems()'),15000,'CRS registry warm-up');}
 catch(e){if(!/duckdb_coordinate_systems/i.test(e.message)||!/does not exist|not found|no function matches/i.test(e.message))throw Error('CRS registry warm-up: '+e.message);nativeCRS=false;}
 progress(nativeCRS?'CRS registry initialised before spatial extension (GeoParquet compatibility).':'Legacy runtime: native CRS registry unavailable.');
 await timed(conn.query('INSTALL spatial;'),60000,'spatial install');
 await timed(conn.query('LOAD spatial;'),30000,'spatial load');
 // Read GeoParquet geometry as WKB and construct the unparameterised GEOMETRY explicitly.
 // Overture publishes longitude/latitude coordinates in WGS84 (CRS84); no reprojection is performed.
 await timed(conn.query('SET enable_geoparquet_conversion = false;'),10000,'GeoParquet WKB configuration');
 await timed(conn.query("SELECT ST_AsGeoJSON(ST_GeomFromWKB(ST_AsWKB(ST_Point(0,0)))) AS geom"),10000,'WKB geometry smoke test');
 await timed(conn.query(`SELECT ST_AsGeoJSON(ST_GeomFromGeoJSON('{"type":"Point","coordinates":[0,0]}')) AS geom`),10000,'GeoJSON geometry smoke test');
 if(nativeCRS){await timed(conn.query("SELECT ST_AsText('POINT(0 0)'::GEOMETRY::GEOMETRY('OGC:CRS84')) AS geom"),10000,'CRS84 smoke test');}
 return nativeCRS;
}
async function start(candidate,progress){let worker,db,blob,stage='module import';try{
 const duckdb=await timed(import(candidate.url),25000,stage);if(typeof duckdb.AsyncDuckDB!=='function')throw Error('Module does not export AsyncDuckDB');
 stage='bundle selection';const bundle=await duckdb.selectBundle(candidate.bundles||duckdb.getJsDelivrBundles());if(!bundle.mainWorker||!bundle.mainModule)throw Error('No compatible single-threaded worker');
 stage='worker / WASM startup';progress(candidate.label+' · loading worker and WASM…');let url=bundle.mainWorker;if(!candidate.local){blob=URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(url)});`],{type:'text/javascript'}));url=blob;}
 worker=new Worker(url);db=new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(),worker);
 let onerror;const workerError=new Promise((_,reject)=>{onerror=e=>reject(Error(e.message||'Worker script failed to load'));worker.addEventListener('error',onerror,{once:true});});
 try{await timed(Promise.race([db.instantiate(bundle.mainModule,bundle.pthreadWorker),workerError]),90000,stage);}finally{worker.removeEventListener('error',onerror);}
 stage='database open';await timed(db.open({path:':memory:',filesystem:{allowFullHTTPReads:false,reliableHeadRequests:false}}),15000,stage);let conn=await timed(db.connect(),15000,'database connection');
 stage='SQL smoke test';let result=await timed(conn.query('SELECT 42 AS ok'),10000,stage);if(Number(result.toArray()[0]?.ok)!==42)throw Error('Unexpected SQL result');
 stage='CRS / spatial initialisation';progress(candidate.label+' · SQL ready; initialising CRS before spatial…');const nativeCRS=await initialiseSpatial(conn,progress);
 stage='memory configuration';await timed(conn.query("SET memory_limit='384MB'; SET threads=1;"),10000,stage);
 progress(candidate.label+' · SQL, WKB and spatial tests passed');return {db,conn,runtime:candidate.label,nativeCRS};
 }catch(e){if(worker)worker.terminate();throw Error(stage+': '+e.message);}finally{if(blob)URL.revokeObjectURL(blob);}}
async function connect(progress=()=>{},deps={}){let list=deps.candidates||candidates(root.location.href),run=deps.start||start,exists=deps.localAvailable||localAvailable,errors=[];for(const candidate of list){if(candidate.local&&!(await exists(candidate.url))){progress('Local runtime not installed (manual deployment); using package CDN.');continue;}progress('Initialising '+candidate.label+'…');try{return await run(candidate,progress);}catch(e){let msg=candidate.label+' — '+e.message;errors.push(msg);progress(msg);}}throw Error('DuckDB runtime unavailable. '+errors.join(' | ')+' . Use a Netlify build with bundled assets or regional data import.');}
async function geotiff(progress=()=>{}){let local=new URL('vendor/geotiff.mjs',root.location.href).href,urls=[];if(await localAvailable(local))urls.push(local);urls.push('https://esm.sh/geotiff@2.1.3?bundle','https://cdn.jsdelivr.net/npm/geotiff@2.1.3/+esm');let errors=[];for(const url of urls){try{let m=await timed(import(url),25000,'GeoTIFF import');if(typeof m.fromCustomClient!=='function'||typeof m.fromBlob!=='function')throw Error('Missing GeoTIFF custom client / local file exports');return m;}catch(e){errors.push(url+': '+e.message);progress(errors.at(-1));}}throw Error('WorldCover decoder unavailable. '+errors.join(' | '));}
const api={connect,geotiff,candidates,timed,initialiseSpatial};if(typeof module!=='undefined')module.exports=api;else root.SpatialRuntime=api;
})(typeof self!=='undefined'?self:globalThis);
