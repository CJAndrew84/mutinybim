# Civil exchange and coordination

[Open the Mill Lane coordination study](https://mutinybim-highways.netlify.app/?stage=coordination) · [Highway design guide](HIGHWAY-CORRIDORS.md) · [Exchange schema](civil-exchange.schema.json) · [Script reference](reference/script-kit/civil.md)

## Start with the editable model

1. Open the coordination study. The roads use the synthetic R08 proposed layout. The added networks and roadside assets are illustrative. They occupy a separate model without the linked context from the other stages.
2. Choose **Drainage & utilities** and select **West carrier**. Compare its profile with the **Lighting duct** crossing. At E 424947.000, N 370003.200 the nominal clearance of 286 mm falls 14 mm short of the 300 mm study setting. Change the carrier bore from 300 to 375 mm and choose **Save network**. With fixed inverts the clearance drops to 211 mm. Check the new cover too. Use an unedited copy for the checks below.
3. Select **Dale Road** in **Browser → Civil**. In **Road assets & signals**, inspect the placement and timing of the signals, then **Play signals**. Under **Vehicle tracking**, choose **Turn into Mill Lane**, set a design vehicle and play the route. Review the path and steering warnings before changing any kerb geometry.
4. Apply road edits and save network edits before exporting. In the hosted app, **Save JSON** beside **Files** on the project bar downloads the editable project. **Files → Open JSON** restores it in the browser. Keep separate copies at issue milestones. A model saved in one browser is local to that browser.
5. For a handover use **Civil data exchange → Exchange package**. Unzip the download. Keep the manifest with the files. Send linked models separately. The ZIP contains the native project, so review its contents before sharing.

## Choose the right file

| File or command | Use | What to check |
| --- | --- | --- |
| `project.json` | Full MutinyBIM snapshot with a versioned civil view | Reopen this file to retain native controls, junction dependencies, templates and linked asset placement. External reference files are excluded. |
| `manifest.json` | Project ID, revision, UTC export time, coordinate frame, road IDs, counts and entry sizes in bytes | Compare the ID, revision and file sizes. Verify file integrity separately. |
| `project.xml` | Metric LandXML 1.2 for civil software | Check centreline geometry, profiles, roadways, sections, TINs, offset strings and supported pipe networks. Receiving software can ignore features. |
| `alignments.json` | Direct import and export in Civil 3D and OpenRoads Designer | Profile X means chainage and Y means level. Review the selected alignment and profile as a new independent design. |
| `assets.json` and `assets/<AssetId>.json` | Schedule and individual records for asset integrations | Match by ID and source. Native placement rules remain in the project. |
| `survey.csv` and `reference.dxf` | Shared coordinate checks and CAD overlays | DXF R12 geometry uses sampled lines, points and faces. A return bulge in the CSV applies to the outgoing segment. |
| **Export IFC 4.3** | Separate IFC4X3_ADD2 model for coordination | Check IfcRoad and IfcAlignment, kerbs and road bodies. Roadside solids share their road product. Use the asset records for individual properties. |

### Civil 3D and OpenRoads Designer

Use the [desktop JSON add-ins](../tools/civil-json/README.md) in a metric model on the agreed site grid. Export **Alignment JSON** or use the `project.json` snapshot from the ZIP. The desktop commands read the design alignments and profiles. They write an alignment array for the browser or the other host.

| Host | Import | Export |
| --- | --- | --- |
| Civil 3D 2026 | `MUTINYJSONIN` | `MUTINYJSONOUT` |
| OpenRoads Designer 2026 | `MUTINYJSON IMPORT` | `MUTINYJSON EXPORT` |

Select the intended road in MutinyBIM, then use **Civil data exchange → Browse alignment JSON**. Choose a returned profile and **Review as revision** to preserve the existing corridor, assets and links. Check the connected geometry before **Apply**. Alternatively, **Review as new road** makes an independent draft. For horizontal-only imports supply local start and end levels. Full host testing remains outstanding. The [installation guide](../tools/civil-json/README.md) gives the acceptance steps and limits.

### Optional LandXML exchange

For a separate metric LandXML workflow, export **Project XML** and select a shared or local frame. Check the receiver's import report. **Browse XML** offers individual alignment and profile pairs, surfaces and supported networks. Check names, units, grid, stationing and part mappings before saving. Cross sections and triangulated surfaces may import without their original authoring controls.

### Mill Lane reference checks

| Control in the untouched coordination study | Expected |
| --- | --- |
| Project grid | Synthetic EPSG 27700, Newlyn, scale 1, rotation 0°, origin E 425000, N 370000, level 100 m |
| Dale Road | One through centreline from 1080.000 to 1320.000 m |
| Side road | Mill Lane 0.000 at Dale Road 1200.000, end approximately 76.429 m |
| Finished level at intersection | 100.000 m shared, 0.000 m local. Measure on the sag curve. The PVI lies below this level. |
| Road data | Two parent alignments, seven derived strings, 447 design sections and 1,341 section points in the project XML |
| Scheduled assets | Eight lights, three signal heads, 18 marking instances, one sign and one barrier |
| Utilities | Two networks with three pipe segments in total |

## JSON contract

Validate the `civilExchange` property against the [Draft 2020-12 schema](civil-exchange.schema.json). The parent snapshot contains native element records in the model's own units. It remains the editable source. The reader accepts earlier snapshots without the civil view. When a view is present it checks the version, rebuilds geometry and compares values. Unsupported versions, inconsistent junctions and stale views fail on open. Preserve array order. Use the alignment import or model commands for changes instead of editing the derived view.

- The format is `MutinyBIM.Civil`, version `1.0.0`. Use project ID and revision together. Generated alignment and asset identifiers belong to the source model. Keep source IDs and revision information when matching updates.
- Positions use easting, northing and height in metres. LandXML point text puts northing first. The shared transform scales distances from the internal origin, including heights, then applies the origin translation. A null CRS requires explicit confirmation of the local grid.
- Grid chainages and section offsets follow the grid scale. Positive offsets lie to the left looking along increasing station. Physical template dimensions, material thicknesses, nominal bores and quantities use ground dimensions. Angles named Deg are degrees. Alignment record directions and sweep magnitudes are radians, bearings clockwise from north.
- A corridor face indexes the section points flattened in station order, starting at zero. Terrain faces index the corresponding surface's own points. Named offsets include station and optional outgoing bulge. The native controls retain the rules that generated the strings.
- Alignment arrays include Id, Name, Entities, Profiles, SampleLines, Stations and CustomData. The reader checks supported tangent, circular, clothoid and symmetric parabolic geometry, endpoint consistency and declared datum information. Unsupported entities require review in the source tool.
- Each individual asset has SchemaVersion 1, AssetId, Kind, Units, CatalogueId, CatalogueVersion, numeric Parameters and Sources. The schedule also carries shared points and calculated quantities. A source revision identifies the originating road version.

## Coordination scope

| Workflow | Available | Boundaries |
| --- | --- | --- |
| Roads | Horizontal and vertical controls, widening, banking, connected T junctions, sections, TIN comparison and quantities | See [geometry limits](HIGHWAY-CORRIDORS.md#scope-and-limits). Complex junctions, station equations, changing template topology and automatic daylighting need further work. |
| Networks | Storm, sanitary, water, fire water, gas, electrical and telecom routes, profile editing, cover and clearance review, applicable full-flow and pressure estimates | Editable routes are straight-segment chains with one nominal bore and material. Branching, drops, mixed parts, dynamic drainage simulation and detailed clash envelopes require further design. Check wall thicknesses and service protection separately. |
| Roadside assets | Station and offset placement, signs, markings, lighting, signals, barriers, foundation solids, quantities and connected load | No photometric calculation, structural verification, certified sign fabrication, restraint-system selection or standards approval. Signal playback illustrates a phase plan. It is unsuitable for controller programming. |
| Vehicle tracking | Selected rigid and articulated examples, route offset, turn, steering review, playback and JSON | The sweep uses a limited set of native obstacles. Inspect linked geometry, roadside furniture, vertical clearances and specialist vehicles independently. |
| Production | Native project, exchange files, field data, scripting and coordination model | Full survey adjustments, parcels, rail workflows, native drawing production and complete third-party feature parity remain outside this release. |

The example thresholds are for comparison. Resolve the intentional clearance warning and agree design criteria before any issue for construction.

## MCP and reproducibility

Use the normal script check, preview and apply sequence on a model server. Run [civil-junction](../packages/bim-script/examples/civil-junction.ts) on a blank project and then [civil-coordination](../packages/bim-script/examples/civil-coordination.ts). Inspect the preview before applying. The hosted static editor has no public MCP write endpoint.

The [civil kit](reference/script-kit/civil.md) exposes `civil.saveNetwork`, `civil.networks`, `civil.roadTracking`, `civil.readAlignments` and `civil.exchange`. The exchange read uses only the visible model slice. Include the site, levels, roads, grading surfaces and network members. Its JSON output is the derived view alone. Use **Save JSON** for a full reopenable snapshot. Script geometry input uses local millimetres unless a field says otherwise.

Run the focused checks with `npx jest --runInBand civil-exchange project-landxml road-assets network-design civil-networks civil-project-grid civil-corridor`.
