# Civil components and corridor assemblies

[Open the Mill Lane assembly study](https://mutinybim-highways.netlify.app/?stage=assemblies). It opens on the sheltered bus stop at Ch 1100 m on Dale Road. This is an editable design exercise based on the connected R08 junction. The placements are illustrative additions and the separate R08 example stays unchanged.

In the [Civil workspace](HIGHWAY-CORRIDORS.md), choose **Civil assemblies**. You can also open **Library → Civil assemblies**, search for a detail and choose **Open in Civil**. A new alignment can hold a library and placements in its first draft. Apply the road to store them in the project.

## Place and reuse a detail

1. Select the road in **Browser → Civil**, then choose **Civil assemblies**. In **Properties → Catalogue**, search by name, part or material. The thumbnail uses a nominal 7 m road.
2. Pick a chainage on the plan or enter **Insertion Ch. (m)**, select **Road side**, then choose **Place on corridor**. A crossing has parts on both sides, so place the pair once. In the study, try a vehicular access on the right at Ch 1280 m.
3. Check the plan and cross section. Select a placement under **Assemblies** in the Browser or **Placed** in Properties to change its chainage, side or definition. **Place again** suggests another chainage. Review the proposed position before placing.
4. Choose **Apply**. In the hosted app, use **Save JSON** beside **Files** on the project bar to download the editable project. Local browser changes are private to that browser profile. The public example stays unchanged.
5. Under **Quantities**, download **Assembly quantities CSV** for the active road. A kerb row measures the length and volume of the affected run including both transitions. It is already in the corridor kerb total. Counting it again would overstate the takeoff.

## Build a reusable arrangement

Choose **New assembly** (+) or **Duplicate & customise**. Add individual parts or copy all the parts from another assembly. Reorder, duplicate or remove parts, change their materials and dimensions, then choose **Save assembly** and **Apply**. Parts copied from another assembly become independently editable. The project library is shared across the project's alignments and each custom definition is stored on its authoring road.

For example, copy a dropped kerb, add a bollard, set its offset beyond the rear of the landing and adjust the start and end to position it along the road. Check the bollard base against the actual surface elevation. Component order controls the list, with position defined by the dimensions of each part. The editor does not cut holes in intersecting solids.

Editing a saved definition makes a new revision. Existing placements keep their embedded revision until **Update this placement** or **Replace** is used. Removing the source definition leaves those placements intact. Use **Library JSON → Selected** or **All saved on this road** to share definitions across projects. **Import** checks the file before changing the draft. A conflicting local or built-in ID creates an independent copy.

### Starter catalogue

| Group | Multi-component arrangements |
| --- | --- |
| Public transport | Sheltered bus stop, boarding platform, passenger shelter |
| Crossings | Single dropped kerb, matching pair, striped pedestrian crossing, cycle crossing |
| Accesses | Vehicle crossover, double driveway, service yard |
| Paths | Layered footway, segregated cycle track |
| Roadside | Verge with markers, guardrail, bollard group, bench |
| Parking | Parking bay, EV charging bay |

The **Components** category contains 21 individual starters. They use five geometry types for kerbs, slabs, markings, posts and panels. They include a lighting column, a drainage channel and a shelter canopy. To analyse a functioning network, lighting circuit or traffic signal, use the corresponding discipline tools.

## Geometry rules

- Dimensions inside the designer are in millimetres. Start and end run along increasing chainage relative to the insertion point. A negative start places part of the assembly before that point. Restationing the alignment shifts its placements with the start chainage.
- **Placement side** follows the selected left or right side looking ahead. **Opposite side** mirrors the lateral reference. A positive offset goes outwards from the chosen anchor. The exported signed civil offset is positive to the left.
- **Road edge** follows widening and tapers. **Kerb back** adds the corridor kerb width where one exists. **Centreline** uses the axis. **Full carriageway** spans the top of the road and follows every break in its crossfall.
- Top levels are relative to the pavement underneath, or to the edge level beyond it. Enter an outer level to set a transverse slope. Depth extends vertically down from the top. Posts and panels use rectangular sections. In a ramp, the two end tapers are included inside its length.
- A kerb component changes the continuous kerb profile. Its width comes from the road. On an unkerbed road, placing a kerbed detail adds corridor kerbs with 150 mm width and 125 mm normal upstand. The model uses a 160 mm embedment. Removing the detail restores the normal profile and leaves the road's kerb setting in place.
- Check the projected extents and levels after editing widths, grades or crossfalls. Kerb overlaps on the same edge, junction openings, return conflicts and out-of-range parts block Apply. Split an arrangement around a junction. Other parts can overlap. Check physical clashes, accessibility, drainage, clearances and project specifications separately.

The starter dimensions, surface treatments and material labels are examples. They carry no manufacturer approval or standards certification. Assembly takeoff reports gross quantities for each part. Earthworks use the road formation and exclude excavations for individual components.

## Exchange and MCP

The [working example](../packages/bim-script/examples/civil-assemblies.ts) runs on a blank model or after `civil-junction`. Run it once in a clean study. With the Civil add-on loaded, use the script kit through the MCP check, preview and apply workflow.

- `civil.assemblyLibrary(ctx, search?)` searches the starter catalogue. Read `road.design.assemblyLibrary` for custom definitions.
- `civil.placeAssembly(ctx, design, { id, stationMm, side, definition })` returns a design with a pinned copy. Pass the returned design to `civil.saveCorridor` with the current road version to update an existing road.
- `civil.assemblySchedule(ctx, roadId)` returns one quantity row per component in ground units.

[Project JSON](CIVIL-EXCHANGE.md) retains native definitions and the exact placement snapshots. In the shared civil view, each road with placements adds an optional `assemblies` array. It provides stable IDs, definition revision, grid chainage and offset in metres, 3D top sections with base elevations, zero-based triangle indices and ground quantities. The separate `MutinyBIM.Civil.Assemblies` library file uses version 1 and millimetres throughout.

The **Exchange package** includes a CSV per populated road and reusable JSON per road with custom definitions. Survey CSV includes component top points. DXF includes top meshes on the ASSEMBLY layer. IFC 4.3 includes component solids grouped with each road body. IFC and the current Civil 3D and OpenRoads alignment adapters do not recreate the custom assembly editor or individual native subassemblies.

A library file accepts up to 64 definitions and 2 MiB. Each road accepts up to 64 saved definitions, 128 placements, 1,024 placed components and 16,000 assembly top triangles. An assembly can contain up to 64 parts. Existing corridor and section limits also apply.
