/* Read native WorldCover pixels in bounded windows; never use map tiles for analysis. */
(function(root){'use strict';
const ATTR='ESA WorldCover 2021 v200 (CC BY 4.0)',MAX_PIXELS=12000000;
function tileName(x,y){return (y<0?'S':'N')+String(Math.abs(y)).padStart(2,'0')+(x<0?'W':'E')+String(Math.abs(x)).padStart(3,'0');}
function tiles(b){let a=[];for(let y=Math.floor(b[1]/3)*3;y<b[3];y+=3)for(let x=Math.floor(b[0]/3)*3;x<b[2];x+=3)a.push({x,y,name:tileName(x,y)});return a;}
function code(v){return ({10:2,20:1,30:1,40:1,50:3,80:4,90:4,95:4})[v]||0;}
function pixelWindow(b,bb,w,h){let dx=(bb[2]-bb[0])/w,dy=(bb[3]-bb[1])/h;return [Math.max(0,Math.min(w,Math.floor((b[0]-bb[0])/dx))),Math.max(0,Math.min(h,Math.floor((bb[3]-b[3])/dy))),Math.max(0,Math.min(w,Math.ceil((b[2]-bb[0])/dx))),Math.max(0,Math.min(h,Math.ceil((bb[3]-b[1])/dy)))];}
function gridBox(g,p,i,extra=0){let [x,y]=g.point(i),r=g.step/2+extra,a=p.ll([x-r,y-r]),b=p.ll([x+r,y+r]);return [a[1],a[0],b[1],b[0]];}
function rasterize(g,p,cfg,rasters){let masks=new Uint8Array(g.n),known=new Uint8Array(g.n),built=0,unknown=0,extra=cfg.clearance+cfg.width/2;
 for(const r of rasters){const {bb,w,h,window,data}=r,ww=window[2]-window[0],hh=window[3]-window[1],stride=ww+1,prefix=new Uint32Array(stride*(hh+1));
  // Summed-area table: buffered built-up lookup is constant time even for large clearance.
  for(let y=0;y<hh;y++){let count=0;for(let x=0;x<ww;x++){count+=data[y*ww+x]===50?1:0;prefix[(y+1)*stride+x+1]=prefix[y*stride+x+1]+count;}}
  for(let i=0;i<g.n;i++){const normal=pixelWindow(gridBox(g,p,i),bb,w,h),buffer=pixelWindow(gridBox(g,p,i,extra),bb,w,h);
   let x0=Math.max(window[0],buffer[0])-window[0],y0=Math.max(window[1],buffer[1])-window[1],x1=Math.min(window[2],buffer[2])-window[0],y1=Math.min(window[3],buffer[3])-window[1];if(x1>x0&&y1>y0&&prefix[y1*stride+x1]-prefix[y0*stride+x1]-prefix[y1*stride+x0]+prefix[y0*stride+x0]>0)masks[i]|=8;
   for(let y=Math.max(window[1],normal[1]);y<Math.min(window[3],normal[3]);y++)for(let x=Math.max(window[0],normal[0]);x<Math.min(window[2],normal[2]);x++){let v=data[(y-window[1])*ww+x-window[0]],c=code(v);if([10,20,30,40,50,60,70,80,90,95,100].includes(v))known[i]=1;if(c)masks[i]|=1<<c;}
  }
 }
 for(let i=0;i<g.n;i++){if(masks[i]&8)built++;if(!known[i])unknown++;}return {masks,built,unknown};}
// GeoTIFF 2.1.3 supports a custom HTTP client. Keep full-file downloads disabled,
// explicitly inspect HTTP status/range, and preserve errors that its block cache can hide.
const MAX_RASTER_TRANSFER=64*1048576,MAX_RANGE=4*1048576;
function describe(e){let msg=e?.message||String(e);if(e?.errors?.length)msg+=' ['+Array.from(e.errors,x=>describe(x)).join('; ')+']';return msg;}
function urlFor(t){return `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_${t.name}_Map.tif`;}
function proxyURL(t){return '/data-proxy/worldcover/ESA_WorldCover_10m_2021_v200_'+t.name+'_Map.tif';}
function rangeClient(url,progress=()=>{},budget={used:0},fetcher=fetch,alternate=null){let lastError='',queue=Promise.resolve(),active=url;
 function retryable(e){return e instanceof TypeError || /(?:Failed to fetch|NetworkError|network request|timeout|aborted|unexposed Content-Range|HTTP 5\d\d)/i.test(describe(e));}
 async function readRange(target,start,end,signal){const size=end-start+1;
  if(budget.used+size>MAX_RASTER_TRANSFER)throw Error('WorldCover 64 MiB transfer limit exceeded; reduce extent');budget.used+=size;
  let timeout=AbortSignal.timeout(30000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
  const r=await fetcher(target,{headers:{Range:`bytes=${start}-${end}`},signal:combined});
  if(r.status!==206){await r.body?.cancel();throw Error('HTTP '+r.status+'; expected partial content (206)');}
  let cr=r.headers.get('content-range'),m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(cr||'');if(!m||Number(m[1])!==start||Number(m[2])!==Math.min(end,Number(m[3])-1)||Number(m[2])<start){await r.body?.cancel();throw Error('Invalid or unexposed Content-Range header: '+(cr||'missing')+' (possible CORS header configuration)');}
  let expected=Number(m[2])-start+1;let reader=r.body?.getReader();if(!reader)throw Error('Streaming response unavailable');let data=new Uint8Array(expected),pos=0;try{while(true){let {done,value}=await reader.read();if(done)break;if(pos+value.byteLength>expected)throw Error('Oversized range response');data.set(value,pos);pos+=value.byteLength;}if(pos!==expected)throw Error('Truncated range response');}catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
  return {ok:true,status:206,getHeader:n=>r.headers.get(n),getData:async()=>data.buffer};
 }
 async function request({headers,signal}={}){let match=/^bytes=(\d+)-(\d+)$/.exec(new Headers(headers).get('range')||'');if(!match)throw Error('Expected a single HTTP byte range');let start=Number(match[1]),end=Number(match[2]),size=end-start+1;if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||size<1||size>MAX_RANGE)throw Error('WorldCover range exceeds safety limit');
  // Serialize actual transfers to bound in-flight memory on mobile; allow the decoder to cache blocks.
  let work=queue.then(async()=>{if(signal?.aborted)throw Error('WorldCover request cancelled');let initial=active;
   try{return await readRange(initial,start,end,signal);}catch(e){let first=describe(e);if(initial===url&&alternate&&!signal?.aborted&&retryable(e)){
      progress('WorldCover direct range unavailable ('+first+'); testing same-origin Netlify access…');
      try{let r=await readRange(alternate,start,end,signal);active=alternate;progress('WorldCover same-origin range verified; using Netlify for this tile.');return r;}catch(other){lastError=`${url} · bytes ${start}-${end}: ${first} | ${alternate}: ${describe(other)}`;progress(lastError);throw Error(lastError);}
    }lastError=`${initial} · bytes ${start}-${end}: ${first}`;progress(lastError);throw Error(lastError);}
  });queue=work.catch(()=>{});return work;
 }return {url,request,lastError:()=>lastError,activeURL:()=>active};}
let cached=null;
async function load(g,p,cfg,progress=()=>{},deps={}){
 let b0=gridBox(g,p,0,cfg.clearance+cfg.width/2),b1=gridBox(g,p,g.n-1,cfg.clearance+cfg.width/2),b=[b0[0],b0[1],b1[2],b1[3]],local=Array.from(deps.files||[]),key='worldcover:'+JSON.stringify([b,g.step,g.w,g.h,cfg.clearance,cfg.width]);
 // Do not reuse an automatic raster mask for a user-selected file (or vice versa).
 let hit=!local.length&&(cached?.key===key?cached.value:await root.CloudSource?.cache('get',key));if(hit){progress('WorldCover · cached raster constraint masks');return hit;}
 const list=tiles(b);if(list.length>8)throw Error('WorldCover study spans too many tiles; reduce study extent');
 if((b[2]-b[0])*(b[3]-b[1])*12000**2>MAX_PIXELS)throw Error('WorldCover native-pixel limit exceeded; reduce extent or explicitly disable WorldCover');
 let lib=deps.lib||await root.SpatialRuntime.geotiff(progress),rasters=[],total=0,budget={used:0},routes=new Set();
 for(const t of list){const url=urlFor(t),name=url.split('/').pop();let f=local.find(f=>f.name===name),client=null,stage='opening file';try{
  if(local.length&&!f)throw Error('Missing required local tile '+name+'; download '+url);
  progress('WorldCover 2021 · '+t.name+' · '+(f?'local file':'official cloud file')+' · opening…');
  let tif;if(f){if(typeof lib.fromBlob!=='function')throw Error('Decoder lacks local file support');tif=await lib.fromBlob(f);}else{if(typeof lib.fromCustomClient!=='function')throw Error('Decoder lacks custom range client support');client=rangeClient(url,progress,budget,deps.fetcher||fetch, deps.proxy===false?null:(deps.proxy||((typeof location!=='undefined'&&/^https?:$/.test(location.protocol))?proxyURL(t):null)));tif=await lib.fromCustomClient(client,{allowFullFile:false,maxRanges:0,blockSize:65536,cacheSize:64});}
  stage='reading raster metadata';let image=await tif.getImage(),bb=image.getBoundingBox(),w=image.getWidth(),h=image.getHeight();
  if(!Array.isArray(bb)||bb.some((x,i)=>Math.abs(x-[t.x,t.y,t.x+3,t.y+3][i])>0.001)||w!==36000||h!==36000)throw Error('Expected native 36000 × 36000 WorldCover tile with the requested 3-degree extent');
  let window=pixelWindow(b,bb,w,h),n=(window[2]-window[0])*(window[3]-window[1]);if(!n)continue;total+=n;if(total>MAX_PIXELS)throw Error('WorldCover pixel limit exceeded');stage='reading native pixel window';progress('WorldCover '+t.name+' · '+n.toLocaleString()+' native pixels');let data=await image.readRasters({window,samples:[0],interleave:true});if(data.length!==n)throw Error('Incomplete WorldCover raster window');rasters.push({bb,w,h,window,data});routes.add(f?'local file':client.activeURL()===url?'direct AWS':'same-origin Netlify');
 }catch(e){throw Error('WorldCover '+t.name+' · '+stage+' · '+describe(e)+(client?.lastError()?' · last HTTP error: '+client.lastError():'')+' · source: '+url);}}
 if(!rasters.length)throw Error('No WorldCover windows returned');const value=rasterize(g,p,cfg,rasters);if(value.unknown===g.n)throw Error('WorldCover returned no valid classifications');value.input=local.length?'user-selected WorldCover GeoTIFF':'official cloud WorldCover GeoTIFF ('+[...routes].join(', ')+')';if(!local.length){cached={key,value};await root.CloudSource?.cache('put',key,value);}return value;}
function apply(g,cfg,masks){let priority=[0,1,3,6,4,7,2];for(let i=0;i<g.n;i++)for(let k=1;k<=6;k++)if(masks[i]&(1<<k)){g.mask[i]|=1<<k;if(cfg.exclude[k])g.blocked[i]=1;if(priority[k]>=priority[g.land[i]])g.land[i]=k;}}
function clear(){cached=null;}
const api={tileName,tiles,code,pixelWindow,rasterize,load,apply,clear,rangeClient,urlFor,proxyURL,describe,ATTR};if(typeof module!=='undefined')module.exports=api;else root.WorldCover=api;
})(typeof self!=='undefined'?self:globalThis);
