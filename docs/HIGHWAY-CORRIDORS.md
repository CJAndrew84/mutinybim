# Civil infrastructure workspace

Open [MutinyBIM Civil Infrastructure](https://mutinybim-highways.netlify.app/) or choose **Civil → Civil workspace** on the MutinyBIM ribbon. In the menu layout, look under **Trades → Civil**. This workspace edits native Civil corridors in the current model. Each corridor holds its horizontal alignment, vertical alignment, section template and widening controls. **BIM model** returns to the ordinary editor for the coordinated model, drawings, schedules and IFC export. The earlier **Civil → Corridor** dialog remains available there.

For drainage, utilities, street lighting, traffic signals, roadside assets and vehicle tracking, open the [coordination study](https://mutinybim-highways.netlify.app/?stage=coordination). See the [exchange guide](CIVIL-EXCHANGE.md) for the editable JSON contract, LandXML checks and desktop handover.
Try the [civil component library](CIVIL-ASSEMBLIES.md) in the [Mill Lane assembly study](https://mutinybim-highways.netlify.app/?stage=assemblies). It includes bus stops, a crossing, a dropped kerb and two widths of vehicle access.


## Try Mill Lane R08

Use [Proposed](https://mutinybim-highways.netlify.app/), [Existing](https://mutinybim-highways.netlify.app/?stage=existing) or [Studies](https://mutinybim-highways.netlify.app/?stage=studies). The [3D model](https://mutinybim-highways.netlify.app/?view=3d) opens the coordinated BIM editor. These are synthetic training models. If a device struggles with the 3D model, open the [plan-first workspace](https://mutinybim-highways.netlify.app/?view=plan).

The through alignment is **Dale Road** from Ch. 1080.000 to 1320.000. **Mill Lane** begins on it at Ch. 1200.000, with its own chainage from 0.000 to 76.429. Both have continuous design profiles. This is a reconstruction from the R08 IFC axes, vertical layouts and pavement boundaries on the synthetic project grid.

| Control | Existing | Proposed and Studies |
| --- | --- | --- |
| Dale Road | 7.0 m wide | 7.0 m wide, tapering to 10.0 m from Ch. 1140 to 1178 and back to 7.0 m from Ch. 1247 to 1270 |
| Mill Lane | 6.0 m wide | 6.8 m at the junction, tapering to 6.0 m from Ch. 25 to 45.009 |
| Return radii | 10.0 m each | 6.2 m each |
| Mainline kerb gap | Ch. 1187 to 1213 | Ch. 1190.4 to 1209.6 |
| Outer tangencies on Mill Lane | Ch. 13.5 | Ch. 11.2 |

### Edit the junction

1. Choose **Dale Road → Junction**. Select **Ch. 1200.000** to see the crossing. Its finished centreline elevation is 0.000 m in local coordinates. The 90 m sag curve passes above the PVI at −0.0675 m.
2. Choose **Mill Lane**. Change the **Left radius** to 7.2 m. The western kerb opening moves 1 m west, the eastern one stays put. Use the tangency buttons and **Sections** to inspect the blend.
3. Set **Mainline Ch.** to 1201. The complete side road moves 1 m east. Its start level, approach direction, kerb returns, mainline opening and solids are recalculated together. **Undo design edit** steps back through the draft. **Apply** saves the affected roads together, with version checks. Detach to remove the connection and close the mainline kerb opening.
4. Use **Offsets** to inspect each linked edge. Choose **New offset alignment** and edit the offsets at each end. Pick a chainage and **Insert control** to introduce another taper. **CSV** exports local setting-out points in metres. A circular return uses the signed bulge on the first of two points. It has its own station origin. Other offset strings use parent chainage and sampled sections. Positive offsets are left looking ahead. Beyond the pavement the outer segment's slope is extrapolated.
5. **Generate junction tapers** converts extra widths, lengths and a hold distance into editable station controls. Review the affected range before replacing the existing controls. Edit either half width independently in **Width controls**. Keep the opening on a constant-width segment. When establishing a new width, set both plateau controls before applying.
6. **Horizontal** on Mill Lane shows the 170 m right-hand bend. **Vertical** shows the 6 m sag curve. Select the second profile point or maximise the long section to inspect design and formation levels. Kerb faces have 125 mm upstand, 150 mm width and 160 mm embedment. **Quantities** separates kerb material from pavement.
7. **Save JSON** keeps an editable project. **IFC 4.3** in the web header exports the applied model. **BIM model** opens coordinated 3D. **References** moves and rotates each context file. Reference placement is a browser preference stored separately for each workspace. The reference objects are excluded from the road export. Asset positions in a linked file do not follow road edits.

The connected example uses a separate browser storage slot. Open [the previous proposed model](https://mutinybim-highways.netlify.app/?legacy=1) in the original browser to recover earlier approach edits and save them to JSON. Add the same query parameter to the Existing or Studies stage. Earlier files keep independent approach segments. The current context omits the superseded junction pavement and kerbs.

The modelled pavement runs from the through-road edge along Mill Lane. The axis continues inside the through road to its centre. A full-width side-road section inside that area describes the projected template only. The main road owns the shared pavement. The kerb returns widen the first physical sections, with heights blended into the secondary template. The mainline edge across the opening interpolates between the return tangencies and the centre. The pavement represents the 475 mm combined depth of the four courses. The take-off is gross of small service openings. Use the source R08 files to examine local drainage details and individual courses.

## Start a project

Choose **New project** on the web to create a blank metric project and bookmark its local address. **New alignment** starts a draft with an illustrative straight and a crowned template. Give it a name, replace its geometry and click **Create**. You can duplicate a design, or import one continuous LandXML alignment and its profile using **Import alignment** in the inspector. The workspace uses the current template and resets widening and fixed section direction for a new import. Always check the local origin, datum and units. Use the layer and properties buttons on smaller displays.

| Tool | Work in the active model |
| --- | --- |
| Horizontal | Pick vertices or enter local easting and northing. Draw replaces the centreline after its second point, keeping the end levels and removing intermediate PVIs, widening and fixed section directions. Extend, split, drag and snap with the plan tools. Escape ends a drawing operation. Scroll to zoom and use Pan to reposition. |
| Vertical | Click the graph with **PVI** active or insert at chainage. Drag to move a PVI. Shift locks chainage during a drag. Type a level, a grade or a symmetric parabolic curve length. A grade edit moves the adjacent point vertically. K uses metres per percentage point. |
| Junction | Attach the start of a secondary road to the left or right side of a saved through road. Control mainline station, left and right radii and kerbs. |
| Offsets | Select edge strings, generate tapers or author named station and offset controls. |
| Checks | Set project limits for curvature, tangent breaks, gradients, crest and sag K, crossfall, edge runoff, left and right tapers and return radii. Export exceedances or jump to their chainages. |
| Corridor | Set offsets, crossfalls, thickness, sample spacing and skew. Introduce left and right half-width controls by chainage. |
| Terrain | Import a LandXML TIN up to 2 MB or select a model grading surface. Inspect the TIN on plan, ground samples along the profile, cut and fill to formation, and the actual coverage. |
| Sections | Check offsets, surface levels, formation levels and width at the linked station. Positive offsets are left looking forward. |
| Quantities | Check current length, plan area, finished area, thickness, pavement volume and project totals. Sum only non-overlapping corridors for a net take-off. |
| Networks | Edit a service route and inspect its profile, cover and crossing clearances. |
| Assets | Place and schedule signs, markings, lighting, signals and barriers. |
| Tracking | Review the vehicle path along a road or into a connected side road. |
| Exchange | Review the grid and save or import geometry, or download a package for the current revision. |
| Site | Open pipe routing, the part catalogue or schedules in the BIM editor. Available parts depend on the current project catalogue. |

### Alignment controls

Bearings are clockwise from grid north. Enter a tangent bearing and length, or select arc direction and radius. Arc radius edits hold both ends unless **Hold tangents on radius edits** is active. That option refits a tangential minor arc between two straights. Select an interior bend between straights and use **Fit curve** to trim both legs to the requested radius. Both legs must retain usable lengths. To add a tangent arc at the end, select **Arc left** or **Arc right** under **Extend alignment**. The geometry table reports signed changes of bearing, positive to the right. It flags tangent discontinuities and unrounded grade breaks for inspection.

Moving the start chainage shifts all stations. Changing plan length moves the final profile point and the width control at the very end. Interior chainages keep their positions relative to the start. If a shorter design would overlap a vertical curve, shorten that curve or move its PVI before retrying. For connected roads the mainline controls the side-road origin, initial bearing and opening level. Junction stations are absolute. Check them after changing the station datum.

For a transition, select a PI between two straights. Enter a radius and **Spiral length each (m)** to insert a tangent clothoid, arc and clothoid. For example, try R20 with two 10 m transitions on perpendicular 60 m tangents. Each clothoid varies curvature linearly along its length. Entry and exit may also be appended separately. Use **Corridor → Superelevation** to specify left and right outward slopes by chainage or **Bank curve** for the run-in, full bank and run-out of a selected circular curve. Check the cross sections, then inspect **Checks**. Example thresholds are illustrative. Use the agreed design criteria and assess any standards departures independently.

### MCP

Use the existing script tools with `civil.designAlignment(ctx, design, options)`. Omit operations to inspect the current geometry. Horizontal operations run before vertical operations. Supply `stationMm` to get an analytic cross section. The function returns a proposed design, horizontal elements, vertical geometry and length. Pass the result to `civil.saveCorridor` with the version read from the model to store the change. The [example script](../packages/bim-script/examples/civil-corridor.ts) demonstrates a 30 m tangent fillet, parabolic crest, terrain comparison, quantities and LandXML exchange.

Use [civil-junction](../packages/bim-script/examples/civil-junction.ts) on a blank model for the proposed road layout. Save the mainline first, then use a side-road design with a junction referencing its ID. The command resolves and stores the tie and openings. Read back both versions before a further edit. The corridor report includes offsetAlignments. The designAlignment calculation accepts spiral geometry and bank options and reports criteria exceedances. The example creates the native roads, without context links.

## Build a browser-local editor

Run `npm ci` and `node --import tsx scripts/build-civil-static.ts` to create a blank metric project under `dist/civil-static`. Serve this directory at the root of an HTTPS site or on localhost. The root Netlify configuration uses this build. To preload a project, pass a model JSON path or a dedicated public data directory as the final argument, or set `CIVIL_MODEL_PATH`. Use the connected data files for this release if rebuilding the hosted example.

The directory requires `model.json`. It can contain `existing.json`, `studies.json`, `coordination.json`, `references.json` and the named Fragments files. Keep unrelated files out of this directory. The build copies JSON and Fragments into the public deployment. Each model ID gets its own browser storage slot. Use a new ID to publish a new baseline without overwriting local work.

The browser build runs the MutinyBIM editor and model synchronisation in one tab. Shared projects, server-backed collaboration and remote MCP connections require a separate model server. The current Civil script kit works through the standard MCP check, preview and apply tools. It is not exposed as a public write endpoint on this site.

The hosted example also includes a plan file for each stage. To add this to another linked project, run `python3 scripts/civil-plan.py linked-context.ifc --output Data/project-id.plan.json` before building the web app. Replace `project-id` with the exact local model ID, with letters, numbers, underscores or hyphens. Register the 3D link in `references.json`. The optional converter uses IfcOpenShell, NumPy and Shapely 2. It projects selected triangulated IFC objects in local axes and skips unsupported geometry. Use only reference objects, excluding native roads. The optional `--study` IFC adds a separate layer. Review all visible layers and the data directory before publishing.

## Try the Civil workspace in the Showcase

Use Node 22.13 or newer in the root of this branch.

```sh
npm ci
npm run demo
```

Open [the local Showcase](http://localhost:3095/m/showcase-demo?view=plan). The demo stores edits in memory until the server stops. Use a persistent model server for project work.

Open **Civil → Civil workspace**, select **South access road**, then **Offsets**. The C-101 road has a left setting-out string tapering from 3.0 to 3.5 m and back to 3.0 m. Choose **Terrain** to compare the 48 m road against Existing Grade. The 6 m-wide pavement falls 75 mm from centre to edge. At 350 mm depth its gross volume is 100.80 m³. At 400 mm depth it is 115.20 m³.

## Compact corridor dialog

Use the full workspace for advanced geometry. The compact dialog can inspect these roads and protects their extra controls from being overwritten.

- Select **New corridor**. The initial local coordinates are illustrative. Replace them with your own or choose **Draw alignment in plan** and pick the centreline in the direction of increasing chainage. Choose a level first. A 3D view without an active level uses the first available level for a new road.
- **Alignment** uses easting and northing in metres. A zero bulge draws a straight. A non-zero bulge defines the outgoing circular arc by the signed tangent of one quarter of its sweep. Enter 0.414213562373095 for a 90° anticlockwise arc or its negative for clockwise. The final point ends the alignment. Straight corners use a mitre. Use tangent arcs for smooth bends.
- **Profile** uses absolute chainages and levels in metres above project zero. The first and last chainages follow the alignment. Insert interior points to define grade intersections. Enter a positive curve length for a symmetric parabolic vertical curve or zero for a grade break. When changing the start chainage or route length, review interior chainages.
- **Template** sets the offsets and changes in level from the profile, both in metres. Enter increasing offsets from right (negative) to left (positive) looking along the alignment. Include the centre at zero offset and zero height. For a 2.5% fall over 3.65 m, enter a height of −0.09125 m. The vertical pavement depth stays constant.
- **Widths** controls widening and narrowing. Add rows at the start and end of a taper, then enter chainage and positive left and right half widths. Intermediate widths are linear. Widths hold beyond the first and last controls. The offsets and heights on each side scale together, preserving crossfall. Remove all controls to restore the template widths.
- Leave the section direction blank for normal sections. Set a fixed direction in degrees anticlockwise from east for skewed or grid-aligned sections. The ray must point to the left as chainage increases. A due north road uses 180° for east–west sections.
- Set the section interval and use the arrows or slider to examine sections. Extra samples capture alignment breaks, curves, grade changes and high or low points. The sampling can omit regular stations inside a tight corner to prevent a fold. The vertical scales of the profile and section are exaggerated independently.
- Choose a grading TIN to compare against the design. This selection is temporary. A dashed trace joins available ground samples. The volume calculation uses the underlying triangles. A partial overlap warning means the earthwork covers only the indicated area. Missing ground elevations remain blank in the CSV.
- Save with **Create corridor**. Select a saved corridor or choose it from the list to edit it. If another editor changes the record, reopen it before saving. Normal model locks and edit permissions apply.

## Check the numbers

Horizontal length uses lines, circular arcs and clothoids. The finished surface is triangulated with additional samples targeting 10 mm plan and 5 mm vertical chord errors on curves. Areas are measured on the resulting facets. The footprint is the sum of projected areas. Material volume is the footprint multiplied by the constant vertical depth. Widths and curve intervals affect the approximation.

Cut and fill use the Civil TIN overlay between the selected ground and **formation**, the underside of the pavement. Each overlapping facet is split at zero difference. The two quantities are geometric volumes within the footprint. They exclude lateral earthworks, topsoil, shrinkage, bulking and material allowances.

## Exchange and automation

- **Sections CSV** gives one row per template point per sampled station, including projected coordinates, finished levels, formation, optional ground level and centreline grade. Offsets follow each actual section, including taper and mitre extensions.
- **Exchange → Project XML** exports a shared or local project with multiple alignments. **Browse XML** offers individual designs, surfaces and supported networks.
- The single-road **LandXML** command exchanges the horizontal and vertical design and finished TIN in local metres, northing first. Clothoids are supported. Superelevation controls use a MutinyBIM feature property. A generic recipient may ignore that extension. Import reads a single alignment and profile on the project datum. Reconnect junctions and review the template, widths and offsets after import.
- **IFC** writes IFC4X3_ADD2 with IfcRoad, IfcAlignment, horizontal and vertical layout segments, 3D centreline geometry, exact circular return plans with sampled vertical levels and sampled offset curves. Road and kerb solids share a physical product for each corridor. Crossfall is reflected in geometry. IFC reimport does not restore editable corridor parameters. Retain JSON for authoring.
- Run `npm run example -- civil-corridor` to build a crowned road with a tangent, a 30 m radius bend and a parabolic crest. The [working example](../packages/bim-script/examples/civil-corridor.ts) creates and revises the road, compares it with a synthetic ground model and reads back the exported alignment. [Civil script reference](reference/script-kit/civil.md) covers the corridor and exchange functions. Script coordinates, levels, offsets, lengths and depths use **millimetres**.

## Scope and limits

This version models a single continuous corridor per element with up to 500 horizontal points, 500 profile points, 64 template vertices, 2,000 sampled sections and 8,000 top triangles. Split longer routes at a suitable station. It refuses folded or self-overlapping footprints and overlapping vertical curves. The current automatic junction is an orthogonal T on a straight, constant-width mainline edge with room for both tangent returns and a straight initial side-road tangent. Use independent designs for skew junctions, roundabouts, curved mainline openings and complex islands. Single spirals must keep one curvature sign and less than 180° deflection. Split at zero curvature for reversals. Station equations, template topology changes, automatic daylight slopes and separate course solids are outside this workflow. The criteria compare design controls, including nominal edge runoff. They do not evaluate the blended junction surface or certify a highway standard.

Run the focused tests with `npx jest --runInBand connected-junction junction-seams clothoid superelevation road-alignment-export civil-workspace corridor-model`.
