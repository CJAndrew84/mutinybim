# SPDX-License-Identifier: Apache-2.0
"""Create optional plan references from local-axis, triangulated IFC links.

Requires IfcOpenShell, NumPy and Shapely 2. Use the same links, minus the
editable model geometry, as in the 3D view. Projects may adjust the drawing
filter here. This is a visual projection, never a source of levels or volumes.
"""
import argparse
import json
from collections import defaultdict
from pathlib import Path

import ifcopenshell
from ifcopenshell.util.placement import get_local_placement
from ifcopenshell.util.unit import calculate_unit_scale
import numpy as np
import shapely as shp


def layer(product):
    kind = product.is_a()
    name = (product.Name or '').lower()
    if kind == 'IfcGeographicElement':
        return 'Contours' if 'groundsurface' in name else 'Landscape'
    if kind in ('IfcBuilding', 'IfcWall', 'IfcRailing', 'IfcEarthworksFill'):
        return 'Buildings & boundaries'
    if kind in ('IfcSlab', 'IfcRail', 'IfcTrackElement'):
        return 'Bridge & rail'
    if kind in ('IfcPipeSegment', 'IfcDistributionChamberElement', 'IfcWasteTerminal', 'IfcTank'):
        return 'Drainage' if 'drain' in name or 'manhole' in name or 'gully' in name or kind=='IfcTank' else 'Utilities'
    if kind in ('IfcCableSegment', 'IfcCableCarrierSegment', 'IfcValve'):
        return 'Utilities'
    if kind in ('IfcSignal', 'IfcLightFixture', 'IfcSign', 'IfcController'):
        return 'Street furniture'
    if kind == 'IfcSurfaceFeature':
        return 'Markings'
    if kind == 'IfcKerb':
        return 'Kerbs'
    if kind == 'IfcCourse' and ('binder' in name or 'base' in name):
        return None
    if kind in ('IfcCourse', 'IfcPavement'):
        return 'Paving'
    return None


def commands(coords, close):
    return 'M'+' '.join(f'{round(x)},{round(y)}' for x, y in coords)+('Z' if close else '')


def outline(triangles):
    xy = triangles[:, :, :2]
    projected = shp.polygons(xy)
    regions = shp.union_all(projected[shp.area(projected) > .01])
    paths = []
    for part in shp.get_parts(shp.simplify(regions, 12)):
        if part.geom_type != 'Polygon' or part.area < 1000:
            continue
        paths.append(commands(part.exterior.coords, True))
        paths.extend(commands(h.coords, True) for h in part.interiors if h.length > 400)
    return ''.join(paths)


def contours(triangles):
    u, v = (triangles[:, i] - triangles[:, 0] for i in (1, 2))
    faces = triangles[np.cross(u, v)[:, 2] > 0]
    if not len(faces):
        return ''
    paths = []
    for level in range(int(faces[:,:,2].min()//250)*250, int(faces[:,:,2].max())+1, 250):
        segments = []
        for triangle in faces[(faces[:,:,2].min(axis=1) <= level) & (faces[:,:,2].max(axis=1) > level)]:
            points = []
            for index, b in enumerate(triangle):
                a = triangle[index-1]
                if (a[2] <= level) != (b[2] <= level):
                    points.append(np.round((a + (b-a)*(level-a[2])/(b[2]-a[2]))[:2]))
            if len(points) == 2 and np.linalg.norm(points[0]-points[1]) > 0:
                segments.append(shp.LineString(points))
        if segments:
            lines = shp.line_merge(shp.MultiLineString(segments))
            paths.extend(commands(g.coords, False) for g in shp.get_parts(shp.simplify(lines, 30)) if g.length > 1000)
    return ''.join(paths)


def project(file, override):
    model = ifcopenshell.open(str(file))
    scale = 1000 * calculate_unit_scale(model)
    for product in model.by_type('IfcProduct'):
        if not product.Representation:
            continue
        key = override or layer(product)
        if not key:
            continue
        matrix = get_local_placement(product.ObjectPlacement)
        meshes = []
        for rep in product.Representation.Representations:
            for item in rep.Items:
                if not item.is_a('IfcTriangulatedFaceSet') or item.PnIndex:
                    continue
                points = np.array(item.Coordinates.CoordList)
                points = scale*(points @ matrix[:3,:3].T + matrix[:3,3])
                meshes.append(points[np.array(item.CoordIndex)-1])
        if meshes:
            triangles = np.concatenate(meshes)
            path = contours(triangles) if key == 'Contours' else outline(triangles)
            if path:
                yield key, path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('links', type=Path, nargs='+')
    parser.add_argument('--study', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    layers = defaultdict(list)
    for file in args.links:
        for name, path in project(file, None):
            layers[name].append(path)
    if args.study:
        for name, path in project(args.study, 'Studies'):
            layers[name].append(path)
    result = [dict(name=k, paths=v) for k, v in layers.items()]
    with args.output.open('x') as stream:
        json.dump(result, stream, separators=(',', ':'))
    print(args.output, {k:len(v) for k,v in layers.items()})


if __name__ == '__main__':
    main()
