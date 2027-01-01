# SPDX-License-Identifier: Apache-2.0
"""Fetch reproducible AWS Terrarium benchmark grids (no synthetic fallback)."""
import concurrent.futures, io, json, math, pathlib, subprocess, urllib.request
from PIL import Image
import numpy as np
root = pathlib.Path(__file__).resolve().parents[1]
out = root / "packages/bim-editor/demo/civil-static/geographic-data"
script = """
const E=require('./packages/bim-pack-civil/src/alignfinder-shared/engine.js');
const B=require('./packages/bim-pack-civil/src/alignfinder-shared/benchmarks.js');
console.log(JSON.stringify(B.studies.map(s=>{const ll=x=>x.split(',').map(Number),aLL=ll(s.start),bLL=ll(s.end),p=E.projection(aLL,bLL),a=p.xy(aLL),b=p.xy(bLL),via=s.via.map(ll).map(p.xy),strategic=s.preset==='hsr',g=E.gridFor(a,b,strategic?20000:2000,strategic?500:50,via);return {id:s.id,w:g.w,h:g.h,step:g.step,minX:g.minX,minY:g.minY,coords:Array.from({length:g.n},(_,i)=>p.ll(g.point(i)))};})));
"""
studies = json.loads(subprocess.check_output(["node", "-e", script], cwd=root))
for study in studies:
    zoom = 12 if study["id"] == "chesterfield-staveley" else 7
    n = 2**zoom * 256
    coords = np.asarray(study.pop("coords"))
    x = np.floor((coords[:,1]+180)/360*n).astype(int)
    y = np.floor((1-np.arcsinh(np.tan(np.radians(coords[:,0])))/math.pi)/2*n).astype(int)
    keys = sorted(set(zip(x//256,y//256)))
    def read(key):
        url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{key[0]}/{key[1]}.png"
        with urllib.request.urlopen(url,timeout=40) as r:
            img = np.asarray(Image.open(io.BytesIO(r.read())).convert("RGB"),dtype=np.float64)
        if img.shape != (256,256,3): raise ValueError("Invalid elevation tile")
        return key, img[:,:,0]*256+img[:,:,1]+img[:,:,2]/256-32768
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool: tiles=dict(pool.map(read,keys))
    z=np.array([tiles[(a//256,b//256)][b%256,a%256] for a,b in zip(x,y)])
    study.update(source="AWS Open Data elevation tiles (Terrarium; composite public elevation sources)",retrieved="2027-01-01",zoom=zoom,tiles=[f"{zoom}/{a}/{b}" for a,b in keys],elevations=np.round(z,2).tolist())
    (out/(study["id"]+".json")).write_text(json.dumps(study,separators=(",",":"))+"\n")
    print(study["id"],len(z),len(keys),float(z.min()),float(z.max()),flush=True)
