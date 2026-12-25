# Civil infrastructure workspace

Open [MutinyBIM Civil Infrastructure](https://mutinybim-highways.netlify.app/) or choose **Civil → Civil workspace** on the MutinyBIM ribbon. In the menu layout, look under **Trades → Civil**. This workspace edits native Civil corridors in the current model. Each corridor holds its horizontal alignment, vertical alignment, section template and widening controls. **BIM model** returns to the ordinary editor for the coordinated model, drawings, schedules and IFC export. The earlier **Civil → Corridor** dialog remains available there.

## Try Mill Lane R08

Use [Proposed](https://mutinybim-highways.netlify.app/), [Existing](https://mutinybim-highways.netlify.app/?stage=existing) or [Studies](https://mutinybim-highways.netlify.app/?stage=studies). The [3D model](https://mutinybim-highways.netlify.app/?view=3d) opens the coordinated BIM editor. These are synthetic training models. If a device struggles with the 3D model, open the [plan-first workspace](https://mutinybim-highways.netlify.app/?view=plan).

1. Choose **Mill Lane - widened approach and taper** in the project explorer. **Fit alignment** zooms to the road and **Fit project** includes visible references. Toggle drainage, utilities, contours, kerbs and other reference layers independently.
2. In **Horizontal**, select the second control point. The outgoing right arc has a 170 m radius. Try 155 m. This holds both end coordinates on this arc. Check the change of bearing at the join in the geometry table and undo the change.
3. In **Vertical**, type 30 in the **Ch.** box and press Enter. Use **Insert PVI at 30.000**. Set the PVI level to 0.850 m and the curve length to 15 m. Check the BVC at 22.500 m and EVC at 37.500 m. The finished level at the PVI differs from the tangent intersection. Click a curve result to locate it. These are exercises with synthetic values.
4. Maximise the long section to see the level bands. **Sections** shows a cut looking along increasing chainage. Use the arrows to visit sampled sections or type a precise chainage. The analytic query leaves the pavement mesh unchanged.
5. Under **Corridor**, compare the half widths at chainage 25 m and the end of the taper. Change **Depth (m)** from 0.475 to 0.500 to see the approach volume change from 76.95 to 81.00 m³. **Quantities** includes the current draft in the project sum.
6. Choose **Apply** to save in the active model. **Undo** and **Redo** are for the current draft. Discarding edits returns to the saved model. **Save JSON** downloads an applied model. **Open JSON** creates a separate browser workspace. Each stage has its own local history. Clearing browser storage removes local changes.
7. Use **BIM model → Sheets → Issue → Export IFC** for native solids. In the Civil inspector use **LandXML** for the centreline, profile and finished TIN. **Sections CSV** exports sampled offsets and levels. The **Alignment geometry table** button beside Undo opens plan and profile schedules with separate CSV exports.

The four editable approaches exclude the junction core. The bridge, junction returns, utilities, markings and other linked assets keep their original positions as the design changes. The Studies stage adds 44 linked study objects. The linked plan outlines are simplified projections, for orientation only. They do not supply terrain levels. The 3D view uses the underlying Fragments links. Direct IFC export includes the native roads and excludes linked context. Quantities use gross sections without deducting R08's 25 approach openings.

## Start a project

Choose **New project** on the web to create a blank metric project and bookmark its local address. **New alignment** starts a draft with an illustrative straight and a crowned template. Give it a name, replace its geometry and click **Create**. You can duplicate a design, or import one continuous LandXML alignment and its profile using **Import alignment** in the inspector. The workspace uses the current template and resets widening and fixed section direction for a new import. Always check the local origin, datum and units. Use the layer and properties buttons on smaller displays.

| Tool | Work in the active model |
| --- | --- |
| Horizontal | Pick vertices or enter local easting and northing. Draw replaces the centreline after its second point, keeping the end levels and removing intermediate PVIs, widening and fixed section directions. Extend, split, drag and snap with the plan tools. Escape ends a drawing operation. Scroll to zoom and use Pan to reposition. |
| Vertical | Click the graph with **PVI** active or insert at chainage. Drag to move a PVI. Shift locks chainage during a drag. Type a level, a grade or a symmetric parabolic curve length. A grade edit moves the adjacent point vertically. K uses metres per percentage point. |
| Corridor | Set offsets, crossfalls, thickness, sample spacing and skew. Introduce left and right half-width controls by chainage. |
| Terrain | Import a LandXML TIN up to 2 MB or select a model grading surface. Inspect the TIN on plan, ground samples along the profile, cut and fill to formation, and the actual coverage. |
| Sections | Check offsets, surface levels, formation levels and width at the linked station. Positive offsets are left looking forward. |
| Quantities | Check current length, plan area, finished area, thickness, pavement volume and project totals. Sum only non-overlapping corridors for a net take-off. |
| Site | Open pipe routing, the part catalogue or schedules in the BIM editor. Available parts depend on the current project catalogue. |

### Alignment controls

Bearings are clockwise from grid north. Enter a tangent bearing and length, or select arc direction and radius. Arc radius edits hold both ends unless **Hold tangents on radius edits** is active. That option refits a tangential minor arc between two straights. Select an interior bend between straights and use **Fit curve** to trim both legs to the requested radius. Both legs must retain usable lengths. To add a tangent arc at the end, select **Arc left** or **Arc right** under **Extend alignment**. The geometry table reports signed changes of bearing, positive to the right. It flags tangent discontinuities and unrounded grade breaks for inspection.

Moving the start chainage shifts all stations. Changing plan length moves the final profile point and the width control at the very end. Interior chainages keep their positions relative to the start. If a shorter design would overlap a vertical curve, shorten that curve or move its PVI before retrying. Plan and profile edits affect a single corridor. Check tie-ins to adjoining elements separately.

### MCP

Use the existing script tools with `civil.designAlignment(ctx, design, options)`. Omit operations to inspect the current geometry. Horizontal operations run before vertical operations. Supply `stationMm` to get an analytic cross section. The function returns a proposed design, horizontal elements, vertical geometry and length. Pass the result to `civil.saveCorridor` with the version read from the model to store the change. The [example script](../packages/bim-script/examples/civil-corridor.ts) demonstrates a 30 m tangent fillet, parabolic crest, terrain comparison, quantities and LandXML exchange.

## Build a browser-local editor

Run `npm ci` and `node --import tsx scripts/build-civil-static.ts` to create a blank metric project under `dist/civil-static`. Serve this directory at the root of an HTTPS site or on localhost. The root Netlify configuration uses this build. To preload a project, pass a model JSON path or a dedicated public data directory as the final argument, or set `CIVIL_MODEL_PATH`. The Mill Lane download includes a ready-to-use data directory.

The directory requires `model.json`. It can contain `existing.json`, `studies.json`, `references.json` and the named Fragments files. Keep unrelated files out of this directory. The build copies JSON and Fragments into the public deployment. Each model ID gets its own browser storage slot. Use a new ID to publish a new baseline without overwriting local work.

The browser build runs the MutinyBIM editor and model synchronisation in one tab. Shared projects, server-backed collaboration and remote MCP connections require a separate model server. The current Civil script kit works through the standard MCP check, preview and apply tools. It is not exposed as a public write endpoint on this site.

The hosted example also includes a plan file for each stage. To add this to another linked project, run `python3 scripts/civil-plan.py linked-context.ifc --output Data/project-id.plan.json` before building the web app. Replace `project-id` with the exact local model ID, with letters, numbers, underscores or hyphens. Register the 3D link in `references.json`. The optional converter uses IfcOpenShell, NumPy and Shapely 2. It projects selected triangulated IFC objects in local axes and skips unsupported geometry. Use only reference objects, excluding native roads. The optional `--study` IFC adds a separate layer. Review all visible layers and the data directory before publishing.

## Try the compact dialog in the Showcase

Use Node 22.13 or newer in the root of this branch.

```sh
npm ci
npm run demo
```

Open [the local Showcase](http://localhost:3095/m/showcase-demo?view=plan). The demo stores edits in memory until the server stops. Use a persistent model server for project work.

1. Open **Trades → Civil → Corridor**. Choose **South access road** from **Model corridor**. The road continues the south parking apron on the **C-101** civil plan.
2. Choose **Existing Grade** under **Ground comparison**. The 48 m road is 6 m wide and falls 75 mm from the centre to each edge. Confirm a footprint of 288.00 m² and a material volume of 100.80 m³ at 0.35 m depth.
3. Step through the sections. The section indicator moves along the plan and profile. At chainage 24 m the vertical curve passes below the intersection of the two design grades.
4. Change **Depth (m)** to **0.4**. The footprint stays fixed, the material increases to **115.20 m³** and the formation drops by 50 mm. Compare cut and fill before saving.
5. Select **Update corridor**. Reopen it from the list to check the revision, or use Undo. Export **Sections CSV** and **LandXML** from the draft at any time. **Cancel** leaves the saved model alone.

## Compact corridor dialog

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

Horizontal length uses analytic lines and arcs. The finished surface is triangulated with additional samples targeting 10 mm plan and 5 mm vertical chord errors on curves. Areas are measured on the resulting facets. The footprint is the sum of projected areas. Material volume is the footprint multiplied by the constant vertical depth. Widths and curve intervals affect the approximation.

Cut and fill use the Civil TIN overlay between the selected ground and **formation**, the underside of the pavement. Each overlapping facet is split at zero difference. The two quantities are geometric volumes within the footprint. They exclude lateral earthworks, topsoil, shrinkage, bulking and material allowances.

## Exchange and automation

- **Sections CSV** gives one row per template point per sampled station, including projected coordinates, finished levels, formation, optional ground level and centreline grade. Offsets follow each actual section, including taper and mitre extensions.
- **LandXML** writes the alignment, vertical profile and finished TIN in local metres, with northing first. **Import LandXML** takes one continuous alignment with one design profile. The draft supplies the template, depth, width controls, section direction and interval. Review these when importing a different alignment. Model coordinates and levels must already use matching local origins. There is no grid or datum conversion. Choose a file up to 8 MiB. The editor supplies the export time. Script output uses the pack's fixed reference date for repeatability.
- **IFC** exports the pavement as pitched solid geometry in an IfcGeographicElement with object type CIVIL_CORRIDOR. Use LandXML for alignment exchange. An IFC import does not recreate the design parameters.
- Run `npm run example -- civil-corridor` to build a crowned road with a tangent, a 30 m radius bend and a parabolic crest. The [working example](../packages/bim-script/examples/civil-corridor.ts) creates and revises the road, compares it with a synthetic ground model and reads back the exported alignment. [Civil script reference](reference/script-kit/civil.md) covers all six corridor functions. Script coordinates, levels, offsets, lengths and depths use **millimetres**.

## Scope and limits

This version models a single continuous corridor per element with up to 500 horizontal points, 500 profile points, 64 template vertices, 2,000 sampled sections and 8,000 top triangles. Split longer routes at a suitable station. It refuses folded or self-overlapping footprints and overlapping vertical curves. Transitions such as clothoids, station equations, changes to template topology, superelevation transitions, junction modelling, separate material courses and automatic daylight slopes are outside this workflow. No highway standard checks are implied.

Run the geometry, model, scripting, editor and IFC regressions with `npx jest --runInBand corridor-geometry corridor-model civil-corridor corridor-dialog`.
