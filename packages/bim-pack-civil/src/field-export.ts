// SPDX-License-Identifier: Apache-2.0
import type { CivilExchange } from "./civil-exchange";

type Point = { x: number; y: number; z: number };
export function quote(cell: string | number | undefined) {
  if (typeof cell === "number") return String(cell);
  const s = cell ?? "";
  return '"' + (/^\s*[=+@-]/u.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"';
}
export function civilFieldCsv(view: CivilExchange) {
  const lines = ["Type,ParentID,FeatureID,Label,Station_m,Offset_m,Easting_m,Northing_m,Level_m,Bulge"];
  const put = (type: string, id: string, feature: string, label: string, p: Point, station?: number, offset?: number, bulge?: number) =>
    lines.push([type, id, feature, label, station, offset, p.x, p.y, p.z, bulge].map(quote).join(","));
  for (const r of view.corridors) {
    const start = r.alignment.Entities[0]?.StartPoint, profile = r.alignment.Profiles[0]?.Entities[0]?.StartPoint;
    if (start && profile && (r.alignment.SampleLines[0]?.Station ?? -Infinity) > r.alignment.StartStation + 1e-6)
      put("centre", r.id, r.alignment.Id, r.name, { x: start.X, y: start.Y, z: profile.Y }, r.alignment.StartStation, 0);
    for (const x of r.alignment.SampleLines) {
      const p = x.CenterPoint;
      put("centre", r.id, r.alignment.Id, r.name, { x: p.X, y: p.Y, z: p.Z }, x.Station, 0);
    }
    for (const [i, path] of r.offsets.entries()) for (const p of path.points)
      put(path.kind, r.id, r.id + "/" + i, path.name, p, p.stationM, undefined, p.bulge);
    for (const a of r.assemblies ?? []) for (const c of a.components) for (const s of c.sections)
      for (const p of s.points) put("assembly " + c.kind, r.id, c.id, a.sourceId + "/" + c.name, p, s.stationM, p.offsetM);
    for (const a of r.assets) {
      for (const [i, p] of a.points.entries()) put(a.Kind, r.id, a.AssetId, a.instance, p, i ? undefined : a.Parameters.stationM, a.Parameters.offsetM);
      for (const p of a.stopLine ?? []) put("stop", r.id, a.AssetId, a.instance, p);
    }
  }
  for (const net of view.networks) {
    for (const n of net.nodes) {
      if (n.rimM !== undefined) put("rim", net.id, n.id, n.name, { ...n, z: n.rimM });
      if (n.invertM !== undefined) put("invert", net.id, n.id, n.name, { ...n, z: n.invertM });
    }
    for (const p of net.pipes) {
      put("pipe start", net.id, p.id, p.name, p.start);
      put("pipe end", net.id, p.id, p.name, p.end);
    }
  }
  return lines.join("\r\n") + "\r\n";
}

/** R12 entities on labelled layers. Sampled 3D polylines are for CAD coordination. */
export function civilDxf(view: CivilExchange) {
  const data: (string | number)[] = [0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1009", 0, "ENDSEC"];
  const layers = ["CENTRE", "EDGE", "RETURN", "OFFSET", "SIGN", "MARKING", "LIGHTING", "SIGNAL", "BARRIER", "STOP", "PIPE", "TERRAIN", "PAVEMENT", "ASSEMBLY"];
  data.push(0, "SECTION", 2, "TABLES", 0, "TABLE", 2, "LAYER", 70, layers.length + 1);
  for (const [i, name] of ["0", ...layers].entries()) data.push(0, "LAYER", 2, name, 70, 0, 62, i % 7 + 1, 6, "CONTINUOUS");
  data.push(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES");
  function coords({ x, y, z }: Point, n = 0) { data.push(10 + n, x, 20 + n, y, 30 + n, z); }
  function path(layer: string, points: readonly Point[]) {
    if (points.length === 1 && points[0]) {
      data.push(0, "POINT", 8, layer);
      coords(points[0]);
    } else if (points.length > 1) {
      data.push(0, "POLYLINE", 8, layer, 66, 1, 10, 0, 20, 0, 30, 0, 70, 8);
      for (const p of points) {
        data.push(0, "VERTEX", 8, layer);
        coords(p);
        data.push(70, 32);
      }
      data.push(0, "SEQEND", 8, layer);
    }
  }
  function mesh(layer: string, points: Point[], faces: readonly { a: number; b: number; c: number }[]) {
    for (const face of faces) {
      data.push(0, "3DFACE", 8, layer);
      for (const [i, n] of [face.a, face.b, face.c, face.c].entries()) {
        const p = points[n];
        if (!p) throw new Error("TIN references a missing vertex.");
        coords(p, i);
      }
    }
  }
  for (const r of view.corridors) {
    for (const a of r.assemblies ?? []) for (const c of a.components)
      mesh("ASSEMBLY", c.sections.flatMap(s => s.points), c.faces);
    // Sections of a tied side road start at the edge. Include its actual axis origin.
    const first = r.alignment.Entities[0]?.StartPoint, profile = r.alignment.Profiles[0]?.Entities[0]?.StartPoint;
    const samples = r.alignment.SampleLines.map(({ CenterPoint: p }) => ({ x: p.X, y: p.Y, z: p.Z }));
    if (first && profile && (r.alignment.SampleLines[0]?.Station ?? -Infinity) > r.alignment.StartStation + 1e-6)
      samples.unshift({ x: first.X, y: first.Y, z: profile.Y });
    path("CENTRE", samples);
    for (const line of r.offsets) {
      const a = line.points[0], b = line.points.at(-1);
      if (line.kind === "return" && a?.bulge && b) {
        // The blend follows the actual section edge. A line between the tangent levels misses the crown.
        const seam: Point[] = [];
        for (const row of r.sections) {
          const p = a.bulge > 0 ? row.points.at(-1) : row.points[0];
          if (!p) throw new Error("Incomplete return seam.");
          seam.push(p);
          if (Math.hypot(p.x - b.x, p.y - b.y) < .000001) break;
        }
        const end = seam.at(-1);
        if (!end || Math.hypot(end.x - b.x, end.y - b.y) > .000001) throw new Error("Missing kerb return tangency.");
        path("RETURN", seam);
      } else path(line.kind.toUpperCase(), line.points);
    }
    for (const a of r.assets) {
      path(a.Kind.toUpperCase(), a.points);
      if (a.stopLine) path("STOP", a.stopLine);
    }
    mesh("PAVEMENT", r.sections.flatMap(s => s.points), r.faces);
  }
  for (const net of view.networks) for (const p of net.pipes) path("PIPE", [p.start, p.end]);
  for (const s of view.surfaces) mesh("TERRAIN", s.points, s.faces);
  data.push(0, "ENDSEC", 0, "EOF");
  return data.join("\r\n") + "\r\n";
}
