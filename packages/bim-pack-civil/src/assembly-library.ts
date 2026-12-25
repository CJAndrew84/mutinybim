// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { assemblyDefinitionsSchema, type AssemblyDefinition } from "./assembly-types";

const library = z.strictObject({
  format: z.literal("MutinyBIM.Civil.Assemblies"), version: z.literal(1), units: z.literal("mm"),
  definitions: assemblyDefinitionsSchema.refine(a => a.length > 0, "Choose at least one assembly."),
});
const limit = 2 * 1024 * 1024;
function size(text: string) {
  if (new TextEncoder().encode(text).length > limit) throw new Error("Split the library into files under 2 MiB.");
}
export function assemblyLibraryJson(definitions: readonly AssemblyDefinition[]): string {
  const result = JSON.stringify(library.parse({ format: "MutinyBIM.Civil.Assemblies", version: 1, units: "mm", definitions }), null, 2);
  size(result);
  return result;
}
export function readAssemblyLibrary(text: string): AssemblyDefinition[] {
  size(text);
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error("Invalid JSON. Select a civil assembly library."); }
  const result = library.safeParse(value);
  if (!result.success) throw new Error("Invalid civil library · " + result.error.issues.slice(0, 3).map(i => i.path.join(".") + " " + i.message).join(", "));
  return result.data.definitions;
}
