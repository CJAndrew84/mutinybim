// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import type { SiteFrame } from "@permitzip/bim-kernel";
import { checkPlacement } from "./corridor-landxml";
import { gridFrame } from "./landxml-frame";
import { escapeXml, parseLandXmlPipeNetworks, type LandXmlPipeNetwork, type LandXmlPipe } from "./landxml-networks";
import { fmt } from "./landxml-write";
import { networkDesignSchema, networkMaterials, networkServices, type NetworkSummary, type NetworkDesign } from "./network-design";

type Frame = ReturnType<typeof gridFrame>;
const settings = z.strictObject({ service: networkDesignSchema.shape.service, flowLps: z.number().optional(), minCoverMm: z.number().optional() });
const services = (s: NetworkDesign["service"]) => ["storm", "sanitary", "water"].includes(s) ? s : "other";
const materials = new Map([
  [String(networkMaterials.ductile.materialId), "DIP"], [String(networkMaterials.concrete.materialId), "RCP"],
  [String(networkMaterials.hdpe.materialId), "HDPE"], [String(networkMaterials.pvc.materialId), "PVC SDR-35"],
]);

function networkXml(n: NetworkSummary, frame: Frame) {
  const name = escapeXml(n.name);
  const service = networkDesignSchema.shape.service.parse(Object.entries(networkServices).find(([, kind]) => kind === n.serviceKind)?.[0]);
  const data = { service, flowLps: n.design?.flowLps, minCoverMm: n.design?.minCoverMm };
  // LandXML keys span the file. Scope node marks and pipe names by network, even if names repeat across services.
  const prefix = name + " / ";
  const marks = new Map(n.nodes.map(node => [node.id, prefix + escapeXml(node.name)]));
  const inverts = new Map(n.nodes.map(node => [node.id, [] as string[]]));
  const height = (z: number) => fmt(frame.toGrid({ x: 0, y: 0, z }).z);
  if (!n.pipes.length || new Set(marks.values()).size !== n.nodes.length || new Set(n.pipes.map(p => p.name)).size !== n.pipes.length) {
    throw new Error(n.name + " needs pipes with unique IDs and unique node names. Use roads only to exclude utilities.");
  }
  const pipes = n.pipes.map(p => {
    const first = p.startId && marks.get(p.startId), last = p.endId && marks.get(p.endId);
    if (!p.startId || !p.endId || !first || !last || first === last || p.startInvertMm === undefined || p.endInvertMm === undefined) {
      throw new Error(p.name + " needs linked structures and inverts at both ends. Use roads only to exclude utilities.");
    }
    const ref = prefix + escapeXml(p.name);
    inverts.get(p.startId)?.push('<Invert flowDir="out" refPipe="' + ref + '" elev="' + height(p.startInvertMm) + '"/>');
    inverts.get(p.endId)?.push('<Invert flowDir="in" refPipe="' + ref + '" elev="' + height(p.endInvertMm) + '"/>');
    return '<Pipe name="' + ref + '" oID="' + escapeXml(p.id) + '" refStart="' + first + '" refEnd="' + last +
      '" length="' + fmt(p.lengthMm * frame.scale / 1000) + '"' + (p.gradientPct !== undefined ? ' slope="' + fmt(p.gradientPct / 100) + '"' : '') +
      '><CircPipe diameter="' + fmt(p.diameterMm) + '" material="' + escapeXml(materials.get(p.material) ?? p.material) + '"' +
      (p.manningN ? ' mannings="' + fmt(p.manningN) + '"' : '') +
      (p.hazenWilliamsC ? ' hazenWilliams="' + fmt(p.hazenWilliamsC) + '"' : '') + '/></Pipe>';
  });
  const nodes = n.nodes.map(point => {
    const grid = frame.toGrid({ x: point.xMm, y: point.yMm, z: 0 });
    const diameter = point.diameterMm;
    return '<Struct name="' + marks.get(point.id) + '" oID="' + escapeXml(point.id) + '"' +
      (point.rimMm !== undefined ? ' elevRim="' + height(point.rimMm) + '"' : '') +
      (point.invertMm !== undefined ? ' elevSump="' + height(point.invertMm) + '"' : '') +
      "><Center>" + fmt(grid.y) + " " + fmt(grid.x) + "</Center>" +
      (typeof diameter === "number" && diameter > 0 ? '<CircStruct diameter="' + fmt(diameter) + '"/>' : '<Connection/>') +
      inverts.get(point.id)?.join("") + "</Struct>";
  });
  return ['<PipeNetwork name="' + name + '" oID="' + escapeXml(n.id) + '" pipeNetType="' + services(service) + '">',
    "<Structs>", ...nodes, "</Structs>", "<Pipes>", ...pipes, "</Pipes>",
    '<Feature code="MutinyBIM.Network.v1"><Property label="settings" value="' + escapeXml(JSON.stringify(data)) + '"/></Feature>',
    "</PipeNetwork>"].join("\n");
}

export function projectNetworksXml(networks: readonly NetworkSummary[], frame: Frame) {
  if (!networks.length) return [];
  if (new Set(networks.map(n => n.name.toLowerCase())).size !== networks.length) throw new Error("Use unique network names for LandXML.");
  return ["<PipeNetworks>", ...networks.map(n => networkXml(n, frame)), "</PipeNetworks>"];
}

function materialOf(pipe: LandXmlPipe) {
  switch (pipe.rawMaterial?.toUpperCase()) {
    case "CONCRETE": case "RCP": case "CIVIL.RCP": return "concrete";
    case "HDPE": case "CIVIL.HDPE": return "hdpe";
    case "DIP": case "DUCTILE IRON": case "CIVIL.DIP": return "ductile";
    case "PVC SDR-35": case "PVC SDR35": case "CIVIL.PVC_SDR35": return "pvc";
    default: throw new Error("Check the pipe material in " + pipe.name + ". Only RCP, HDPE, DIP and PVC SDR-35 are supported.");
  }
}

/** Follow actual references, never the order of Structs or Pipes. Do not flatten a branch, a cycle or a dropped invert. */
function asNetworkDesign(n: LandXmlPipeNetwork, frame: Frame): NetworkDesign {
  const meta = n.settingsJson ? settings.parse(JSON.parse(n.settingsJson)) : undefined;
  const service = meta?.service ?? n.pipeNetType.toLowerCase();
  const serviceCheck = networkDesignSchema.shape.service.safeParse(service);
  if (!serviceCheck.success || (meta && services(meta.service) !== n.pipeNetType)) throw new Error("Supply an unambiguous utility service for " + n.name + ".");
  const first = n.pipes[0];
  if (!first || n.structures.length !== n.pipes.length + 1 || n.pipes.length > 99) throw new Error(n.name + " needs one connected linear network with 2–100 nodes.");
  const all = new Map(n.structures.map(p => [p.name, p]));
  const starts = new Map(n.pipes.map(p => [p.refStart, p]));
  const ends = new Map(n.pipes.map(p => [p.refEnd, p]));
  const sources = n.structures.filter(p => !ends.has(p.name));
  if (sources.length !== 1 || starts.size !== n.pipes.length || ends.size !== n.pipes.length) throw new Error("Cannot flatten a branched network or cycle.");
  const material = materialOf(first);
  const nodes: NetworkDesign["nodes"] = [];
  const prefix = n.name + " / ";
  let current = sources[0];
  while (current && nodes.length < n.structures.length) {
    const incoming = ends.get(current.name), outgoing = starts.get(current.name);
    const z = outgoing?.startInvertMm ?? incoming?.endInvertMm;
    const level = current.elevRimMm;
    if (level === undefined || z === undefined || (outgoing && outgoing.startInvertMm === undefined) ||
        (incoming && (incoming.endInvertMm === undefined || Math.abs(incoming.endInvertMm - z) > .001)) ||
        (current.elevSumpMm !== undefined && Math.abs(current.elevSumpMm - z) > .001)) {
      throw new Error("Supply rim and continuous invert levels at " + current.name + ". Separate sump levels need a detailed network.");
    }
    if (outgoing && (outgoing.nominalDiameterMm !== first.nominalDiameterMm || materialOf(outgoing) !== material || outgoing.shape.kind !== "circular")) {
      throw new Error("Use one circular bore and material per network.");
    }
    const pt = frame.toLocal({ x: current.xMm / 1000, y: current.yMm / 1000, z: z / 1000 });
    nodes.push({ name: meta && current.name.startsWith(prefix) ? current.name.slice(prefix.length) : current.name,
      xMm: pt.x, yMm: pt.y, invertMm: pt.z, rimMm: frame.toLocal({ x: 0, y: 0, z: level / 1000 }).z });
    current = outgoing && all.get(outgoing.refEnd);
  }
  if (nodes.length !== n.structures.length || current) throw new Error("Disconnected network or cycle.");
  return networkDesignSchema.parse({ ...meta, name: n.name, service, material, diameterMm: first.nominalDiameterMm, nodes });
}

export function networksFromLandXml(xml: string, site?: SiteFrame) {
  if (xml.length > 12_000_000) throw new Error("Choose a smaller LandXML utility file.");
  const result = parseLandXmlPipeNetworks(xml);
  checkPlacement(result.placement, site);
  if (result.problems.length) throw new Error(result.problems.join(" "));
  if (result.networks.some(n => n.hasCurvedPipes)) {
    throw new Error("Curved pipes cannot be imported as straight links.");
  }
  if (new Set(result.networks.map(n => n.name.toLowerCase())).size !== result.networks.length) throw new Error("Duplicate network name.");
  const frame = gridFrame(site);
  return { networks: result.networks.map(n => asNetworkDesign(n, frame)), notes: result.notes };
}
