# Highway corridors

Use **Trades → Civil → Corridor** in the editor with the Civil add-on enabled. In the ribbon layout, use **Civil → Corridor**. The command stores an editable road as a single model element. Its horizontal geometry, vertical profile and typical section drive the plan, 3D pavement, terrain queries, section data and quantities.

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
- **Template** sets the offsets and changes in level from the profile, both in metres. Enter increasing offsets from right (negative) to left (positive) looking along the alignment. Include the centre at zero offset and zero height. For a 2.5% fall over 3.65 m, enter a height of −0.09125 m. The same template and vertical pavement depth apply throughout.
- Set the section interval and use the arrows or slider to examine sections. Extra samples capture alignment breaks, curves, grade changes and high or low points. The sampling can omit regular stations inside a tight corner to prevent a fold. The vertical scales of the profile and section are exaggerated independently.
- Choose a grading TIN to compare against the design. This selection is temporary. A dashed trace joins available ground samples. The volume calculation uses the underlying triangles. A partial overlap warning means the earthwork covers only the indicated area. Missing ground elevations remain blank in the CSV.
- Save with **Create corridor**. Select a saved corridor or choose it from the list to edit it. If another editor changes the record, reopen it before saving. Normal model locks and edit permissions apply.

## Check the numbers

Horizontal length uses analytic lines and arcs. The finished surface is triangulated with additional samples targeting 10 mm plan and 5 mm vertical chord errors on curves. Areas are measured on the resulting facets. The footprint is the sum of projected areas. Material volume is the footprint multiplied by the constant vertical depth. Widths and curve intervals affect the approximation.

Cut and fill use the Civil TIN overlay between the selected ground and **formation**, the underside of the pavement. Each overlapping facet is split at zero difference. The two quantities are geometric volumes within the footprint. They exclude lateral earthworks, topsoil, shrinkage, bulking and material allowances.

## Exchange and automation

- **Sections CSV** gives one row per template point per sampled station, including projected coordinates, finished levels, formation, optional ground level and centreline grade. At a mitre, the nominal offset measures perpendicular to the adjacent straights.
- **LandXML** writes the alignment, vertical profile and finished TIN in local metres, with northing first. **Import LandXML** takes one continuous alignment with one design profile. The draft supplies the template, depth and interval. Model coordinates and levels must already use matching local origins. There is no grid or datum conversion. Choose a file up to 8 MiB. The editor supplies the export time. Script output uses the pack's fixed reference date for repeatability.
- **IFC** exports the pavement as pitched solid geometry in an IfcGeographicElement with object type CIVIL_CORRIDOR. Use LandXML for alignment exchange. An IFC import does not recreate the design parameters.
- Run `npm run example -- civil-corridor` to build a crowned road with a tangent, a 30 m radius bend and a parabolic crest. The [working example](../packages/bim-script/examples/civil-corridor.ts) creates and revises the road, compares it with a synthetic ground model and reads back the exported alignment. [Civil script reference](reference/script-kit/civil.md) covers all five functions. Script coordinates, levels, offsets, lengths and depths use **millimetres**.

## Scope and limits

This version models a single continuous corridor per element with up to 500 horizontal points, 500 profile points, 64 template vertices, 2,000 sampled sections and 8,000 top triangles. Split longer routes at a suitable station. It refuses folded or self-overlapping footprints and overlapping vertical curves. Transitions such as clothoids, station equations, changing templates, superelevation transitions, junction modelling, separate material courses and automatic daylight slopes are outside this workflow. No highway standard checks are implied.

Run the geometry, model, scripting, editor and IFC regressions with `npx jest --runInBand corridor-geometry corridor-model civil-corridor corridor-dialog`.
