# SPDX-License-Identifier: Apache-2.0
"""Sample known ESA WorldCover v200 tile into benchmark grids. Run with GDAL Python."""
import json, math, pathlib, sys
import numpy as np
from osgeo import gdal
root = pathlib.Path(__file__).resolve().parents[1]
tile = gdal.Open(sys.argv[1])
if tile is None: raise ValueError("Missing official ESA WorldCover N51W003 GeoTIFF")
gt = tile.GetGeoTransform()
for file in (root/"packages/bim-editor/demo/civil-static/geographic-data").glob("*.json"):
    d = json.loads(file.read_text()); strategic = d["id"].startswith("hs2")
    lat0, lon0 = (53.1365,-1.719) if strategic else ((53.253361+53.271173)/2,(-1.416107-1.353641)/2)
    # Same equirectangular projection as shared engine; strategic endpoints midpoints.
    rad=math.pi/180; r=6371008.8; k=math.cos(lat0*rad)*r*rad
    step=d["step"]; w=d["w"]; h=d["h"]
    x0=d["minX"]-step/2; y0=d["minY"]-step/2
    west=lon0+x0/k; east=lon0+(x0+w*step)/k; south=lat0+y0/(r*rad); north=lat0+(y0+h*step)/(r*rad)
    px0=math.floor((west-gt[0])/gt[1]);px1=math.ceil((east-gt[0])/gt[1])
    py0=math.floor((north-gt[3])/gt[5]);py1=math.ceil((south-gt[3])/gt[5])
    # Local at native raster resolution; strategic sample at ~80–100 m spacing.
    scale=8 if strategic else 1
    width=math.ceil((px1-px0)/scale);height=math.ceil((py1-py0)/scale)
    a=tile.GetRasterBand(1).ReadAsArray(px0,py0,px1-px0,py1-py0,width,height)
    if a is None: raise ValueError("Raster coverage failed")
    dx=(px1-px0)/width*gt[1];dy=(py1-py0)/height*gt[5]
    ox=gt[0]+px0*gt[1];oy=gt[3]+py0*gt[5]
    lookup=np.zeros(256,dtype=np.uint8)
    for value,code in {10:2,20:1,30:1,40:1,50:3,80:4,90:4,95:4}.items(): lookup[value]=code
    masks=[];land=[];weights=[]
    factors=np.array([1.2,1,2.1,8,4,6,2.5])
    for row in range(h):
        bottom=lat0+(y0+row*step)/(r*rad);top=bottom+step/(r*rad)
        ya=max(0,math.floor((top-oy)/dy));yb=min(height,math.ceil((bottom-oy)/dy))
        for col in range(w):
            left=lon0+(x0+col*step)/k;right=left+step/k
            xa=max(0,math.floor((left-ox)/dx));xb=min(width,math.ceil((right-ox)/dx))
            pixels=a[ya:yb,xa:xb]
            if not pixels.size or not np.isin(pixels,[10,20,30,40,50,60,70,80,90,95,100]).all(): raise ValueError("Unclassified raster cell")
            counts=np.bincount(lookup[pixels].ravel(),minlength=7)
            frac=counts/pixels.size
            masks.append(sum(1<<i for i in range(1,7) if frac[i]>0 and (not strategic or frac[i]>=.25)))
            land.append(int(counts.argmax()));weights.append(round(float(frac@factors),2))
    d.update(landSource="ESA WorldCover 2021 v200, CC BY 4.0; N51W003",landSampling="nearest sampled overview ~80 m, 25% class threshold" if strategic else "native ~10 m pixels, any class present in grid cell",land=land,masks=masks,weights=weights)
    file.write_text(json.dumps(d,separators=(",",":"))+"\n")
    print(d["id"],"land cover",len(land),"development cells",sum(bool(m&8) for m in masks),flush=True)
