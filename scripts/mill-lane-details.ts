// SPDX-License-Identifier: Apache-2.0
/** Convert the road products of the supplied R08 example into corridor dependants.
 * Restrict by revision digest. Other sites and even other versions of this survey
 * must keep their own references until they have their own mapping. */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { SingleThreadedFragmentsModel, type ItemData } from "@thatopen/fragments";
import { Vector3 } from "three";
import { readModelSnapshot, type BimElement } from "@permitzip/bim-kernel";
import { readCorridor } from "../packages/bim-pack-civil/src/corridor-model";
import { detailRecord, type CorridorDetailRule } from "../packages/bim-pack-civil/src/corridor-details";
import type { LinkedPaving } from "../packages/bim-pack-civil/src/linked-paving";
import { millLaneGround } from "./mill-lane-ground";
import { millLaneMarking } from "./mill-lane-markings";

const sources = [
  { id: "mill-lane-proposed", sha: "619ccbaef87a1d8ae432b9f34c5c288fd5603a527d17f4e62ca6c054731b9c51", files: ["model.json", "studies.json"], count: 65 },
  { id: "mill-lane-existing", sha: "ae30b87449845a715e5d54456548d4aa1f085226eff3c762f0c7ca3b15c2c076", files: ["existing.json"], count: 47 },
];

// R08 has a 2.85 m footway behind the 150 mm kerb. Ends within a run
// remain measured from the start. The two inner ends move with the junction.
function course(code: string, layer: string): LinkedPaving {
  const side = /^(S|RE|ME)/.test(code) ? "right" : "left";
  const section: Pick<LinkedPaving, "zone" | "fromMm" | "toMm"> = (() => {
    switch (code) {
      case "SW": case "NW1": return { zone: "through", toMm: 60000 };
      case "SE": case "NE1": return { zone: "through", fromMm: 190000 };
      case "S": return { zone: "through", fromMm: 60000, toMm: 190000 };
      case "NW2": return { zone: "before", fromMm: 60000 };
      case "NE2": return { zone: "after", toMm: 190000 };
      case "RW": case "RE": return { zone: "return" };
      case "MW1": case "ME1": return { zone: "approach", toMm: 45008.741 };
      case "MW2": case "ME2": return { zone: "approach", fromMm: 45008.741 };
      default: throw new Error("Unmapped footway " + code);
    }
  })();
  return { kind: "course", side, ...section, widthMm: 2850, crossfall: .02,
    coverMm: layer === "1" ? 0 : layer === "2" ? 25 : 80, depthMm: layer === "1" ? 25 : layer === "2" ? 55 : 150 };
}

function pad(n: number): LinkedPaving {
  const centre = n <= 2 ? 106500 : n <= 4 ? 133500 : 15000;
  return { kind: "tactile", side: n % 2 ? "left" : "right", zone: "through",
    fromMm: centre - 1396, toMm: centre + 1396, insetMm: 14, widthMm: 2792, depthMm: 6, coverMm: -6, crossfall: .02,
    crossing: n <= 2 ? { bound: "before", originalMm: 110400 } : n <= 4 ? { bound: "after", originalMm: 129600 } : { bound: "exit", originalMm: 11200 } };
}

function attr(item: ItemData, key: string) {
  const a = item[key];
  if (!a || Array.isArray(a) || typeof a.value !== "string") return "";
  return a.value;
}

function facets(model: SingleThreadedFragmentsModel, id: number) {
  const [x = 0, y = 0, z = 0] = model.getCoordinates();
  const vertices: number[][] = [], triangles: number[][] = [], seen = new Map<string, number>();
  const v = new Vector3();
  for (const mesh of model.getItemsGeometry([id])[0] ?? []) {
    const index: number[] = [];
    if (!mesh.positions) continue;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      v.fromArray(mesh.positions, i).applyMatrix4(mesh.transform);
      const point = [v.x - x, z - v.z, v.y - y].map(value => Math.round(value * 1e6) / 1000);
      const key = point.join(",");
      const local = seen.get(key) ?? vertices.length;
      if (!seen.has(key)) { seen.set(key, local); vertices.push(point); }
      index.push(local);
    }
    const indices = mesh.indices ? Array.from(mesh.indices, n => index[n]) : index;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      if (a === undefined || b === undefined || c === undefined) throw new Error("Invalid R08 triangle.");
      if (a !== b && b !== c && c !== a) triangles.push([a, b, c]);
    }
  }
  return { vertices, triangles };
}

export async function convertExampleRoads(directory: string) {
  const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const optional = async (name: string) => readFile(path.join(directory, name)).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
    return undefined;
  });
  for (const source of sources) {
    const buffer = await optional(source.id + ".frag");
    if (!buffer || digest(buffer) !== source.sha) continue;
    const linked = new SingleThreadedFragmentsModel(source.id, buffer);
    await linked.ready;
    try {
      const ids = linked.getItemsWithGeometry();
      const items = linked.getItemsData(ids, { attributesDefault: true, relationsDefault: { attributes: false, relations: false } });
      for (const filename of source.files) {
        const raw = await optional(filename);
        if (!raw) continue;
        const model = readModelSnapshot(raw.toString(), filename);
        if (model.modelId !== (filename === "studies.json" ? "mill-lane-studies" : source.id)) continue;
        const elements = { ...model.elements };
        if (!elements["r08-dale"] || !elements["r08-mill"] || elements["r08-FW-S-1"]) continue;
        const dale = readCorridor(elements["r08-dale"]).design, mill = readCorridor(elements["r08-mill"]).design;
        const guids = new Set<string>();
        const ground: Parameters<typeof millLaneGround>[0] = [];
        for (const [i, item] of items.entries()) {
          const tag = attr(item, "Tag"), entity = attr(item, "_category"), name = attr(item, "Name");
          const guid = attr(item, "_guid"), localId = ids[i];
          function add(host: BimElement | undefined, rule: CorridorDetailRule, suffix = "") {
            const id = "r08-" + tag + suffix;
            if (!host || elements[id] || !guid || (!suffix && guids.has(guid))) throw new Error("Check IFC source " + tag);
            elements[id] = detailRecord(host, id, name + suffix, rule, source.id, suffix ? undefined : guid);
            guids.add(guid);
          }
          const fw = /^FW-([A-Z0-9]+)-([123])$/.exec(tag);
          if (entity === "IFCGEOGRAPHICELEMENT" && /^TR-[WES]$/.test(tag) && localId !== undefined) {
            ground.push({tag, name, guid, ...facets(linked, localId)});
          } else if (entity === "IFCCOURSE" && fw?.[1] && fw[2]) {
            add(elements[/^[MR]/.test(fw[1]) ? "r08-mill" : "r08-dale"], course(fw[1], fw[2]));
          } else if (entity === "IFCPAVEMENT" && /^TP-0[1-6]$/.test(tag)) {
            const n = Number(tag.slice(-1));
            add(elements[n > 4 ? "r08-mill" : "r08-dale"], pad(n));
          } else if (entity === "IFCSURFACEFEATURE" && tag.startsWith("RM-") && localId !== undefined) {
            const { vertices, triangles } = facets(linked, localId);
            const split = tag === "RM-STOP-J" || tag === "RM-DY-J";
            for (const target of split ? ["r08-dale", "r08-mill"] as const : [undefined]) {
              const { host, marking } = millLaneMarking(tag, vertices, triangles, dale, mill, target);
              add(elements[host], { kind: "marking", layout: marking }, split && target === "r08-mill" ? "-Mill" : "");
            }
          }
        }
        if (guids.size !== source.count) throw new Error("Unexpected number of R08 road details: " + guids.size);
        millLaneGround(ground, elements, source.id);
        await writeFile(path.join(directory, filename), JSON.stringify({ ...model, elements }));
        console.log(filename, guids.size, "linked road products");
      }
    } finally { linked.dispose(); }
  }
}
