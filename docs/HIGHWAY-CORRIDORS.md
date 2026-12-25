# Highway corridors

Use **Trades → Civil → Corridor** in the editor with the Civil add-on enabled. In the ribbon layout, use **Civil → Corridor**. The command stores an editable road as a single model element. Its horizontal geometry, vertical profile and typical section drive the plan, 3D pavement, terrain queries, section data and quantities.

## Open Mill Lane on the web

Open the [Proposed model](https://mutinybim-highways.netlify.app/), [Existing model](https://mutinybim-highways.netlify.app/?stage=existing) or [Studies model](https://mutinybim-highways.netlify.app/?stage=studies). These are synthetic R08 training models. Use a WebGL 2 browser. [Plan view](https://mutinybim-highways.netlify.app/?view=plan) is a lighter way to start.

1. Select **Corridor** on the top bar. Choose **Mill Lane - widened approach and taper** under **Model corridor**.
2. Under **Widths**, compare the 3.4 m half widths at chainage 25 m with the 3 m half widths at chainage 45.009 m. Step through the sections. The grid-aligned sections keep the model's east–west cuts through the bend.
3. Change **Depth (m)** from 0.475 to 0.5. The approach volume changes from 76.95 m³ to 81.00 m³. Choose **Cancel** to discard it or **Update corridor** to keep it in this browser.
4. Use **Save JSON** for a portable copy of the edited native model. **Open JSON** creates a separate workspace. Each stage has its own local history. Clearing browser storage removes local changes. Other visitors receive the original examples.
5. Use **Sheets → Issue → Export IFC** for the saved native model. Use **LandXML** in the corridor dialog for centreline, profile and finished surface exchange.

Both stages have four editable approaches. The junction core and remaining R08 assets are linked read-only geometry. Studies adds 44 linked study objects over the proposal. The links retain their original position when a corridor changes. The JSON carries the native design. The site supplies its matching links. Native IFC export includes the four roads and excludes linked context. The analytic crown and gross pavement solids do not deduct the 25 source openings in these approaches.

## Build a browser-local editor

Run `npm ci` and `node --import tsx scripts/build-civil-static.ts` to create a blank metric project under `dist/civil-static`. Serve this directory at the root of an HTTPS site or on localhost. The root Netlify configuration uses this build. To preload a project, pass a model JSON path or a dedicated public data directory as the final argument, or set `CIVIL_MODEL_PATH`. The Mill Lane download includes a ready-to-use data directory.

The directory requires `model.json`. It can contain `existing.json`, `studies.json`, `references.json` and the named Fragments files. Keep unrelated files out of this directory. The build copies JSON and Fragments into the public deployment. Each model ID gets its own browser storage slot. Use a new ID to publish a new baseline without overwriting local work.

The browser build runs the MutinyBIM editor and model synchronisation in one tab. Shared projects, server-backed collaboration and remote MCP connections require a separate model server. The current Civil script kit works through the standard MCP check, preview and apply tools. It is not exposed as a public write endpoint on this site.

## Try a measured change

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

## Design a road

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
- Run `npm run example -- civil-corridor` to build a crowned road with a tangent, a 30 m radius bend and a parabolic crest. The [working example](../packages/bim-script/examples/civil-corridor.ts) creates and revises the road, compares it with a synthetic ground model and reads back the exported alignment. [Civil script reference](reference/script-kit/civil.md) covers all five functions. Script coordinates, levels, offsets, lengths and depths use **millimetres**.

## Scope and limits

This version models a single continuous corridor per element with up to 500 horizontal points, 500 profile points, 64 template vertices, 2,000 sampled sections and 8,000 top triangles. Split longer routes at a suitable station. It refuses folded or self-overlapping footprints and overlapping vertical curves. Transitions such as clothoids, station equations, changes to template topology, superelevation transitions, junction modelling, separate material courses and automatic daylight slopes are outside this workflow. No highway standard checks are implied.

Run the geometry, model, scripting, editor and IFC regressions with `npx jest --runInBand corridor-geometry corridor-model civil-corridor corridor-dialog`.
