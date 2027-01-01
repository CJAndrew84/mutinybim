# Civil infrastructure workspace

Open [MutinyBIM Civil Infrastructure](https://mutinybim-highways.netlify.app/) or choose **Civil → Civil workspace** on the ribbon. In the menu layout, choose **Trades → Civil**. Press `/` to find a tool by name.

Civil opens as a document in the same model as the plans, drawings and 3D view. In **Browser → Civil**, select a road under **Alignments**. Choose a Civil tool and edit its values in **Properties**. The plan, profile and cross section follow the selected chainage. On small screens, open **Browser** and **Properties** as drawers.

- With **Select** active, click an assembly, road asset, offset or kerb return on the active alignment, or a saved network in plan. **Properties** shows the same selection as the Browser. Drag to pan.
- **Undo** and **Redo** step through edits to the active road draft. **Apply** or `Ctrl+S` commits the road to the model. Once applied, the editor uses the shared model history. For a network, choose **Save network**.
- Choose **3D** to inspect the last applied design. Switching documents keeps the draft open. Return to the **Civil** document tab to continue. Closing the tab or changing roads prompts you to discard any unfinished edits.
- In the hosted app, open **Files** (folder icon) on the project bar to switch Mill Lane stages, manage linked references, start a project or open JSON. On a phone, open **Project actions** first. After applying edits, use **Save JSON** beside **Files** to download an editable copy or **IFC 4.3** to export the model for coordination.

To generate drainage for the applied roads, open [Mill Lane Proposed](https://mutinybim-highways.netlify.app/?stage=proposed) and choose **Civil → Drainage & utilities → Generate highway drainage**. Review an option in plan, then choose **Apply network** and **3D**. See [Highway drainage](HIGHWAY-DRAINAGE.md) for inputs, invert locks, v4 job exchange, IFC and SWMM.

For drainage, utilities, street lighting, traffic signals, roadside assets and vehicle tracking, open the [coordination study](https://mutinybim-highways.netlify.app/?stage=coordination). See the [exchange guide](CIVIL-EXCHANGE.md) for the editable JSON contract, LandXML checks and desktop handover.
Try the [civil component library](CIVIL-ASSEMBLIES.md) in the [Mill Lane assembly study](https://mutinybim-highways.netlify.app/?stage=assemblies). It includes bus stops, a crossing, a dropped kerb and two widths of vehicle access.

## Local saves and recovery

In the static test bed, **Local model** means the example has opened. **Draft** means that the edits still need applying. Wait for **Saved locally** after applying. Only this browser has the changes. Use **Save JSON** to keep an editable backup elsewhere. The JSON contains the applied model without linked reference files or the full undo history.

If **Save failed** appears, keep the tab open. Use **Download recovery JSON**, check the downloaded file, then reopen the model. A second tab may have stored a newer revision. Opening the JSON creates a separate workspace. Unapplied draft changes are excluded from the recovery file.

See the [Civil roadmap](CIVIL-ROADMAP.md) for implementation status and remaining checks.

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

### Inspect the applied road network

In **Browser → Civil**, expand **Road network**. Proposed has two roads, one junction and three stretches. Select a stretch for its midpoint. Select **Dale Road / Mill Lane** under Dale Road to see the cross section at Ch 1200.000 m. Under Mill Lane the same junction opens the junction editor at Ch 0.000 m because its first 5 m lie inside Dale Road. Apply edits to refresh the network. Cancel a discard prompt to keep your current draft.

Native roads appear alongside corridors. Pick a native stretch and enter a chainage to inspect strip offsets and levels. Positive offsets are left looking along increasing chainage. When entering a return radius, the Civil side road faces away from the mainline and the native approach faces towards it.

**Unjoined** identifies a potential plan crossing without a modelled junction. Check the levels before acting. An omitted junction can indicate a stale opening or tie. Review the affected designs before reapplying. The network does not join crossing geometry automatically or add any material quantities.

In a script, call `civil.roadNetwork(ctx)` with `reads: { all: true }`, or read all components, levels, road strips, junctions, corners and `civil.corridor` records. Use `edge.corridorId` to locate an editable corridor. For a native edge, `edge.roadId` identifies the strip group. Graph ids are opaque. Neither kind of road needs a duplicate in the other format.

### Edit an existing native road

Open [Native roads · practice](https://mutinybim-highways.netlify.app/?stage=native) directly, or choose it from the model stage list under **Files**. This synthetic R08 exercise follows the original axes, with constant lane widths taken at the junction, 1.85 m example footways and the original vertical parabolas on both axes. Use Proposed for the original tapers, corridor profiles and linked reference models. Each stage saves separately.

1. In **Road network**, choose **Edit road** for Dale Road. The applied stretch buttons remain available for inspecting saved sections while you work.
2. Change the first left lane from 5 to 5.2 m, keeping its 2.5% fall and 475 mm depth. At Ch 1140 m, review the surface section. The outer edge is 130 mm below the axis. The lane preview covers 1,248 m² and 592.8 m³ over 240 m. These are native layout quantities before any engineering approval.
3. Choose **Apply road**. Wait for **Saved locally** in the static editor. **3D** opens the applied model. Return to the Civil tab to continue.
4. Choose **Edit junction** and change the left return from 6.2 to 7.2 m. Check the through and side tangencies and the unchanged right radius, then choose **Apply junction**. Use **Save JSON** to keep the applied model.

You can edit names, start and end chainages, strip width, fall, step and depth. Blank start and end follow the existing alignment. Positive fall slopes down away from the centreline on either side. A positive step rises from the preceding edge. The native editor keeps the axis, strip order, uses and materials. The strip editor keeps the existing rows. Choose **Edit alignment** for geometry changes. If an edit would invalidate a connection, correct the draft before applying. If another edit changes the saved revision, check the latest model before re-entering your changes.

### Edit a native alignment

Open the [native Mill Lane exercise](https://mutinybim-highways.netlify.app/?stage=native) in a fresh browser profile to reproduce the values below. Changes stay in that browser until you use **Save JSON**. Keep a backup before changing a working design.

1. Open **Civil → Alignments → Mill Lane** or **Road network → Mill Lane → Edit alignment**. When a native road is open, the ribbon's Horizontal and Vertical commands open its centreline.
2. In **Horizontal**, keep PI 2 at X 0 m, Y 52 m and radius 170 m. Enter **8** under **Transition (m)**. This puts an 8 m clothoid at each end of the circular arc. Check TS, SC, CS and ST at Ch 29.519, 37.519, 66.333 and 74.333 m. The plan length changes from 76.429398 m to 76.426136 m. The left rail shows the applied design until you commit the draft.
3. Switch to **Vertical**. On a fresh native example there are three points. The middle vertical point of intersection (PVI) is at Ch 8 m, level −0.200 m. Change its **Curve (m)** from **6** to **10**. This value is the full length. Keep the existing endpoint levels. The dashed lines show the tangents and the solid line shows the design profile.
4. Check the beginning and end of the vertical curve (BVC and EVC) at Ch 3 and 13 m. The low point is at Ch 7.808 m, level −0.135 m. The PVI is where the two tangents meet. Its level differs from the finished surface at that chainage. K is the curve length in metres divided by the absolute grade change in percentage points.
5. Choose **Apply alignment** once for both edits. Wait for **Saved locally**. Choose **3D** and pick the curved arm. Open **Edit road** for the updated quantities. Undo and Redo act on the combined edit.
6. Try a 40 m transition, a 19 m vertical curve or a 0.5 m increase in the Mill Lane start level. Each should block Apply. Use **Discard** to return to the last applied design.

**Working with an older model** — If Mill Lane still shows 27 profile points, you have the earlier sampled exercise. Save a JSON backup and open the test bed in a fresh browser profile to try the three-point version. The editor keeps existing grade breaks. It never infers a parabola from a sequence of measured levels.

Blank or zero length removes the chosen curve or transition. The plan editor supports tangent circular arcs and equal entry and exit clothoids with a circular arc between them. The profile supports symmetric crest and sag parabolas on interior PVIs. Adjacent curves may meet without overlapping. An untouched profile moves with a new starting chainage. An anchored final station follows changes of plan length. Review all connected roads before applying.

### Create or adjust kerb returns

Open [Native roads](https://mutinybim-highways.netlify.app/?stage=native) or [Proposed](https://mutinybim-highways.netlify.app/?stage=proposed). In **Browser → Civil** choose **Kerb returns**. The Civil ribbon also opens **Kerb Return Alignment Designer**. Use **Edit** to see the same controls if the Properties rail is hidden. Choose **Edit** again to return to the drawing.

**Adjust a connected junction**

1. Choose a junction in Properties. Select a return in the drawing or use **Left return** and **Right return**. On native roads look towards the through road. On a connected corridor look away from it along increasing side-road chainage. On Mill Lane the native left return is east and the corridor left return is west.
2. Drag an end circle along its approach to set a radius, or type **Return radius (m)** and press Enter. The control in the centreline PI table changes the road bend. The designer changes the kerb. The side-road cut and the through-road opening follow the two tangency points.
3. For two tangent arcs choose **Compound · two radii**. Enter the radius at each end in metres and set **Entry share of turn (%)**. This is the share of the total angle swept by the first arc. Both radii can vary independently. Use **Copy settings** only when the other corner should take all the same settings.
4. In **Vertical alignment**, keep the existing profile or choose **Parabola between ties**. **Midpoint lift (mm)** measures the signed vertical distance from the straight chord at half the return length. A positive value raises the surface. The two endpoint levels remain tied to the parent roads. Check drainage and end gradients separately. Position the pointer over the long section to locate a sample in plan.
5. Inspect **Return assembly**. **Custom kerb depth** sets the total depth measured down from the kerb top. Choose **Independent transition** for a separate target section and entry and exit tapers.
6. Choose **Apply returns**. Wait for **Saved locally**. Open **3D** to check the applied solid. Undo and Redo operate on the draft until Apply, then on the model. Use **Save JSON** to keep a copy outside this browser.

**Create a junction**

Choose **Pick edges**. Click the through-road edge facing the junction and then the side-road edge, or use the two lists. Edge names in the picker follow increasing road chainage. Pan by dragging the background. Use the zoom buttons to separate nearby edges. An existing pair offers **Edit connected return**. For new work, pick two different roads of the same type on the same level, enter the initial radius and choose **Preview returns**. Review both corners before applying.

- **Native roads** can meet on tangents or curves at a crossing angle of 15° or more. Set the approach end if needed. Its road must reach the through carriageway. The solver follows the actual parent edges, including smooth transitions. Shorten the return if the contact would fall outside a road.
- **Connected corridors** rotate the side road onto a perpendicular tie. The through edge must be straight and constant in width over the opening. The initial side tangent must cross that edge. The return can extend onto the first smooth bend. A second bend, an abrupt change of direction, a width break at tangency or folding sections can prevent a solution.
- The carriageway edges are offsets from the two road alignments. Road-linked returns rebuild the opening and approach cuts. The [road-junction example](../packages/bim-script/examples/road-junction.ts) shows the native script.

**Taper a section independently**

1. Choose a corner, then **Return assembly → Independent transition**. The target width, upstand and depth are in millimetres. Where a continuous footway exists, enter its target width as well. Use the section selector to inspect the entry, middle and exit.
2. Enter the taper lengths as percentages of the total return length. For example, 20% in and 30% out holds the target from 20% to 70% of local chainage. Their sum cannot exceed 100%. This is separate from **Entry share of turn**, which is an angle.
3. Check that the narrowest radius accommodates the widest section and the depth covers the upstand. Native ties need a kerb of known depth immediately outside the carriageway and the same strip types in order at both ends. Dimensions can differ when a transition is active. Connected corridors taper the kerb only.
4. Apply, check the sweep in 3D and reopen the saved return. The opposite corner has its own settings.

**Construct an independent return**

Choose **Construction strings**. This creates a separate editable object. It leaves road openings and cuts untouched. Select **Draw entry**, click at least two points towards the corner, then **Draw exit** and click away from the corner. Drag the background to pan. Use **Finish drawing** before moving the tangent grips. Set precise coordinates or elevations in Properties. A new drawn entry starts at zero elevation.

Alternatively, paste one vertex per line using X, Y and absolute level in metres. The optional fourth value is the signed bulge of the outgoing arc. It equals the tangent of one quarter of its signed sweep. The sweep control lets you enter degrees instead. A positive sweep turns left. Select the active span on each string and reverse travel when necessary. A positive offset is always left in the original vertex order.

**Copy an alignment segment** takes an independent snapshot of a line or circular arc up to 180° with its endpoint levels. Construction strings use a linear grade between vertices. Later changes to the source alignment do not move that copy. For an associative road tie use **Pick edges**.

For a reproducible example on Mill Lane, enter these two rows in **Entry coordinates**.

```text
-40, 10, 0, 0.05
-18, 10, 0.15
```

Enter these rows in **Exit coordinates**.

```text
-18, 10, 0.15
-18, 32, 0.30
```

Set the entry offset to +0.25 m. Use 6 m and 9 m radii, a 40% entry share and a +60 mm lift. Set a 1,800 mm tie footway before enabling a transition. Try a 200 mm kerb, 80 mm upstand, 335 mm total depth and 1,200 mm footway with 20% and 30% tapers. The kerb and footway share the total depth on an independent return. Expect a length of 11.966 m. Apply and reopen the object from **String returns** or the junction list. The equivalent script operation is `civil.stringReturn` with coordinates and dimensions in millimetres.

**Check Mill Lane R08**

On an unchanged example, edit only the left return. Use a 6 m entry, 9 m exit, one third of the 90° turn on the entry arc (33.333333%), a +60 mm lift and 355 mm depth. The first arc is 30° and the second is 60°. Their combined length is 4π m. The table gives the expected tangent locations.

| Model | Dale Road chainage (m) | Mill Lane chainage (m) | Opposite radius (m) |
| --- | ---: | ---: | ---: |
| Native roads | 1210.900 | 13.598 | 6.200 |
| Proposed corridor | 1189.100 | 13.598 | 6.200 |

The displayed return uses its own chainage from zero at the through-road tangency. The tie table uses each parent’s chainage. Measurements here describe the synthetic example only.

To reach the bend, use the east corner, **Left return** on Native or **Right return** on Proposed. Set the entry to 30 m, exit to 40 m and entry share to 33.333333%. The native Mill Lane contact is at Ch 46.969 m. The Proposed model has a side width transition and fixed sections. Its contact is at Ch 46.621 m. The long return on the west side of Proposed would overlap a mainline width change. Reduce the radius there.

### Script a native alignment edit

Scripts can call `civil.alignment` with `reads: { all: true }` in the script manifest, the current axis ID, its existing level, a name, the complete PI list and `replace: true`. Pass lengths with units. Omitting the start station or profile retains its current definition. An explicit empty profile clears the grade points. The Civil command checks the working revision and connected geometry. See the [Civil script reference](reference/script-kit/civil.md).

For the synthetic native exercise only, this example adds 8 m transitions while retaining the existing vertical profile. To define a parabola, include the complete profile and specify `curveLength` on an interior point, as in [road-corridor](../packages/bim-script/examples/road-corridor.ts). Run it once on an unedited copy. Use the script preview to review the affected axis before applying.

```ts
import { civil, defineScript, units } from '@permitzip/bim-script'

export default defineScript({
  kind: 'layout',
  reads: { all: true },
  parameters: {},
  run(ctx) {
    const { m } = units
    civil.alignment(ctx, {
      id: 'r08-mill-axis', name: 'Mill Lane', level: 'site-datum', replace: true,
      points: [
        { x: m(0), y: m(0) },
        { x: m(0), y: m(52), radius: m(170), transitionLength: m(8) },
        { x: m(5.28), y: m(76) },
      ],
    })
  },
})
```

### Edit the junction

1. Select **Dale Road** in **Browser → Civil**, then choose **Road junction**. Select **Ch. 1200.000** to see the crossing. Its finished centreline elevation is 0.000 m in local coordinates. The 90 m sag curve passes above the PVI at −0.0675 m.
2. Choose **Mill Lane** under **Through alignment**. Set **Left radius (m)** to 7.2. The western kerb opening moves 1 m west and the eastern one stays put. Use the tangency buttons and **Cross sections** to inspect the blend.
3. Return to **Road junction** and set **Mainline Ch. (m)** to 1201. The complete side road moves 1 m east. Its start level, approach direction, kerb returns, mainline opening and solids are recalculated together. **Undo** steps back through the draft. **Apply** saves the affected roads together, with version checks. Detach to remove the connection and close the mainline kerb opening.
4. Use **Offset alignments** to inspect each linked edge. Choose **New offset alignment** and edit the offsets at each end. Pick a chainage and **Insert control** to introduce another taper. **CSV** exports local setting-out points in metres. A circular return uses the signed bulge on the first of two points. It has its own station origin. Other offset strings use parent chainage and sampled sections. Positive offsets are left looking ahead. Beyond the pavement the outer segment's slope is extrapolated.
5. **Generate junction tapers** converts extra widths, lengths and a hold distance into editable station controls. Review the affected range before replacing the existing controls. Edit either half width independently in **Width controls**. Keep the opening on a constant-width segment. When establishing a new width, set both plateau controls before applying.
6. **Horizontal alignment** on Mill Lane shows the 170 m right-hand bend. **Vertical alignment** shows the 6 m sag curve. Select the second profile point or maximise the long section to inspect design and formation levels. Kerb faces have 125 mm upstand, 150 mm width and 160 mm embedment. **Quantities** separates kerb material from pavement.
7. Choose **Files → References** to move or rotate a context file. The browser remembers placement separately for each workspace. Linked objects stay in place when the road changes and are excluded from the IFC export, except for the individually bound Mill Lane practice products described below.

The Mill Lane Existing, Proposed and Studies examples also have three derived **Corridor-clipped ground** surfaces. Applying a corridor, alignment or Template target change re-cuts their uncut synthetic substrate against the solved carriageway, kerb, top footway and assembly surfaces. The three source IFC ground products are hidden by exact provenance only when their replacements have bodies; other context stays linked. The editable IFC includes those derived terrain surfaces, not a revised copy of the linked IFC. The restored area is inferred from the original pre-cut synthetic terrain; it is not suitable for survey or earthwork measurement. If an extremely tight return folds a footway, that course remains unresolved; adjust the return or footway before using the resulting design. Vertical changes may require a separate daylight/tie-in grading design.

The connected example uses a separate browser storage slot. Open [the previous proposed model](https://mutinybim-highways.netlify.app/?legacy=1) in the original browser to recover earlier approach edits and save them to JSON. Add the same query parameter to the Existing or Studies stage. Earlier files keep independent approach segments. The original IFC remains available as a comparison reference. For the connected R08 example, supported original footway, tactile and marking products are replaced in the design by corridor-linked geometry.

The modelled pavement runs from the through-road edge along Mill Lane. The axis continues inside the through road to its centre. A full-width side-road section inside that area describes the projected template only. The main road owns the shared pavement. The kerb returns widen the first physical sections, with heights blended into the secondary template. The mainline edge across the opening interpolates between the return tangencies and the centre. The pavement represents the 475 mm combined depth of the four courses. The take-off is gross of small service openings. Use the source R08 files to examine local drainage details and individual courses.

### Check what drives a corridor

In **Proposed**, select **Mill Lane → Road junction**. Leave the right radius at 6.2 m and change the left to 15 m. The left return now meets Mill Lane at Ch 20.000 m. The Dale Road kerb opens from Ch 1181.600 to 1209.600 m. Check the filled road and kerb footprint in plan, then choose **Apply changes** before opening 3D. **Saved 3D** shows the last applied model while you have a draft. The Kerb Return Alignment Designer calls the same operation **Apply returns**.

The linked IFC is an immutable comparison reference, not the editable road. In a corridor model the plan starts with the original Paving, Kerbs and Markings layers hidden. Click **Original IFC off** to compare the original road lines with the design. Select **Files → Linked IFC in 3D** to hide or restore all linked 3D references for this session. Neither switch edits source IFC bytes.

The connected synthetic R08 example includes linked footway courses, tactile paving and road markings. These follow the solved corridor sections and junction opening; the same model supplies the 3D body and IFC writer. The original reference geometry is not overwritten. Open an old connected R08 local workspace to load its missing example bindings without replacing saved alignments. Arbitrary third-party IFC is still a reference, and needs an explicit object mapping to become editable.

After **Apply changes**, wait for **Saved locally**. The **IFC 4.3** control shows when the derived IFC is updating and when a revision is ready. Download it to get the selected copy's current saved revision; the download excludes linked reference files. Drafts do not trigger regeneration. A newer saved revision supersedes older export work; exporting while the model changes asks you to retry. Review export warnings before using the file in coordination.

1. Open **Offset alignments** and choose **Target left edge** or **Target right edge** to start with the current half widths. Alternatively, pick an existing named offset and set **Target point** to the corresponding pavement edge. Existing guides stay unbound until you assign them.
2. Enter signed offsets from the alignment in metres. Positive is left looking ahead. Negative is right. Each side accepts one horizontal control. Values interpolate linearly and hold beyond the end stations. The template and crossfall set heights unless a vertical target overrides them. Return widening is applied once, after the edge controls.
3. For example, set the first left offset on Mill Lane to 3.8 m. With the 15 m return the Dale Road opening starts at Ch 1181.200 m. To adjust the through road, keep its edge constant across the opening. Change both endpoints of the plateau before applying. An invalid intermediate design cannot be applied.
4. Choose **Guide only** to release a bound edge and use its manual widths again. Apply to save the relationship. Save the editable JSON to keep the source controls and fallback widths. An IFC export is a snapshot.

An alignment edit rebuilds its connected corridors in order, including tie levels, pavement, kerb openings, sections and quantities. Changing the chainage origin relabels the direct junction stations without moving them. Each downstream junction must clear both returns of its parent. The editor rejects circular dependencies and overlapping openings. Independent construction strings and unbound guides do not move a road.

### Template targets

Choose **Civil → Connect → Template targets**, or open **Corridor template → Template targets**. Click a vertex in the cross section or select it from **Template point**. The list follows the template from right to left looking ahead. The highlight in plan follows the selected point. The readout gives its solved offset and Z at the current chainage.

| Setting | Effect |
| --- | --- |
| **Horizontal target** | Use an existing signed offset alignment on this road or choose **Create offset target**. A new offset starts at the nominal position including any width taper. A positive value moves left. |
| **Height above profile** | Enter a signed difference from the alignment design profile. The point follows future profile edits. |
| **Absolute model level** | Enter a fixed local Z. On the R08 model a local 0.310 m corresponds to a grid elevation of 100.310 m. |
| **Use template offset** or **Use template height** | Release just that direction. **Release both targets** restores the underlying template, widths and crossfall. The named offset remains available as a guide. |

You can use either direction on its own. Each schedule has its own chainages. Set the station in the bottom bar and choose **Add offset**, **Add height** or **Add level**. The new row starts at the interpolated value. A single row supplies a constant value. Beyond a series, the nearest end value holds. Changing the height datum converts each existing row at its own station. Review the interpolation between rows on a curved profile.

On a fresh [Mill Lane Proposed](https://mutinybim-highways.netlify.app/?stage=proposed), select **Mill Lane** and the middle point, **2 · Crown**. Create an offset of 0.250 m and a height above profile of 0.075 m. At Ch 25.000 the crown is 250 mm left of the alignment with a local elevation of 0.334 m. The profile stays at 0.259 m. **Apply changes** updates the 3D model. Save JSON to retain editable targets. LandXML keeps target definitions in the MutinyBIM section extension. Other readers may use only the solved sections and surface.

Targets are attached to vertices. Inserting an adjacent vertex keeps the target on the original vertex. Release targets before deleting their point or replacing a template. Link a different offset to each point and keep points in order. Crossings and coincident points prevent Apply. The side-road mouth stays on the main road, with interior targets blended in by the nearer return exit. The kerb returns and opening still control the shared boundary.

#### Link a separate alignment, survey string or terrain

Open **Civil → Connect → Template targets**. Select a point in the section or in Properties. The horizontal and vertical selectors are independent. Select the same source for both directions or combine different sources.

| Choose | What the point follows |
| --- | --- |
| **Alignment** | Another Civil corridor axis or native alignment. Each section intersects its plan geometry. The vertical target uses the source profile at the intersection's own chainage. The chainages on the two roads can differ. |
| **String** | A Civil 3D feature line or imported XYZ reference. The intersection supplies the offset, the interpolated level, or both. |
| **Terrain** | A grading surface or imported triangulated survey. It samples the elevation at the point's solved XY, including a horizontal adjustment. This option is vertical only. |

A positive horizontal adjustment moves the point left looking ahead. A positive vertical adjustment raises it. For example, use the surveyed edge in plan and put the proposed surface 50 mm above ground by entering **0.050** as the vertical adjustment. The opening and kerb returns still govern junction ties. The alignment and the original template remain editable.

Pick a source running alongside the road. It must meet each required section once and cover the run. Dale Road crosses Mill Lane and cannot serve as a parallel target along the whole side road. Short strings, multiple intersections, uncovered terrain, crossed points and circular dependencies can prevent Apply. Review the chainage in the diagnostic and correct the data or release the affected direction. Check **Apply changes** before reviewing the saved solids in **View applied road in 3D**.

**Try the two synthetic survey files with Mill Lane**

1. Open [Mill Lane Proposed](https://mutinybim-highways.netlify.app/?stage=proposed). Select Mill Lane, then **2 · Crown** in Template targets.
2. Choose **Import target data**. Use the string option and load [Mill-Lane-survey-string.csv](civil-samples/Mill-Lane-survey-string.csv). Name it **R08 survey string** and choose **Import source**.
3. Repeat with the terrain option and [Mill-Lane-trial-terrain.csv](civil-samples/Mill-Lane-trial-terrain.csv), named **R08 trial TIN**.
4. Select the string as the horizontal target, adjusted by **0.050 m**. Select the terrain as the vertical target, adjusted by **0.035 m**.
5. At Ch 25.000 the string is 0.200 m left. The adjusted crown is 0.250 m left. The terrain there is at local Z 0.3475 m. The crown is at 0.3825 m, or 100.3825 m on the shared grid. The profile stays at local Z 0.259 m.
6. Apply and save JSON. Reopen **Import target data**, choose **Reload** on the string and change the first two X values from −0.2 to −0.4. Choose **Replace source** and apply. The same point should now be 0.450 m left at local Z 0.3805 m. The 2 mm fall comes from resampling the terrain at the new position.

The samples are synthetic training data. Use **local metres**, with columns east, north and level above project zero. Convert shared survey coordinates first. A string accepts one X,Y,Z row per point with an optional header. A TIN uses V,X,Y,Z vertex rows followed by F,i,j,k triangle rows numbered from one. A CSV may contain up to 4,096 points and 8,000 faces within 1 MB. A corridor holds up to 16 imported and linked sources together.

Native edits and rebuilding a model terrain update affected corridors in the same transaction. An uploaded CSV is embedded in the project. Reload a revised file on its owning corridor to refresh it and the other roads that use it. The browser does not monitor files on disk. **Save JSON** preserves editable links. The LandXML extension includes source geometry and IDs. To edit a model link after importing into a different project, supply the original source or select a new one.

## Start a project

In the hosted app, choose **Files → New project** for a blank metric project and bookmark its local address. In **Browser → Civil**, use **New alignment** (+) beside **Alignments** to start with an illustrative straight and crowned template. Name it in **Properties**, replace the geometry and choose **Apply**.

You can also use **Duplicate alignment** or, with **Horizontal alignment** active, choose **Design exchange → Import alignment** in **Properties**. Import reads one continuous LandXML alignment and profile, keeps the current template and resets widening and fixed section direction. Check the local origin, datum and units.

| Tool | Work in the active model |
| --- | --- |
| Horizontal alignment | Pick vertices or enter local easting and northing. Draw replaces the centreline after its second point, keeping the end levels and removing intermediate PVIs, widening and fixed section directions. Extend, split, drag and snap with the plan tools. Escape ends a drawing operation. Scroll to zoom and use Pan to reposition. |
| Vertical alignment | Click the graph with **PVI** active or insert at chainage. Drag to move a PVI. Shift locks chainage during a drag. Type a level, a grade or a symmetric parabolic curve length. A grade edit moves the adjacent point vertically. K uses metres per percentage point. |
| Road junction | Attach the start of a secondary road to the left or right side of a saved through road. Control mainline station, left and right radii and kerbs. |
| Offset alignments | Select edge strings, generate tapers or author named station and offset controls. |
| Design checks | Set project limits for curvature, tangent breaks, gradients, crest and sag K, crossfall, edge runoff, left and right tapers and return radii. Export exceedances or jump to their chainages. |
| Corridor template | Set offsets, crossfalls, thickness, sample spacing and skew. Introduce left and right half-width controls by chainage. |
| Civil assemblies | Place and customise bus stops, crossings, dropped kerbs and vehicle accesses. |
| Terrain & earthworks | Import a LandXML TIN up to 2 MB or select a model grading surface. Inspect the TIN on plan, ground samples along the profile, cut and fill to formation, and the actual coverage. |
| Cross sections | Check offsets, surface levels, formation levels and width at the linked station. Positive offsets are left looking forward. |
| Quantities | Check current length, plan area, finished area, thickness, pavement volume and project totals. Sum only non-overlapping corridors for a net take-off. |
| Drainage & utilities | Edit a service route and inspect its profile, cover and crossing clearances. |
| Road assets & signals | Place and schedule signs, markings, lighting, signals and barriers. |
| Vehicle tracking | Review the vehicle path along a road or into a connected side road. |
| Civil data exchange | Review the grid and save or import geometry, or download a package for the current revision. |
| Site & utilities | Open pipe routing, the part catalogue or schedules in the BIM editor. Available parts depend on the current project catalogue. |

### Alignment controls

Bearings are clockwise from grid north. Enter a tangent bearing and length, or select arc direction and radius. Arc radius edits hold both ends unless **Hold tangents on radius edits** is active. That option refits a tangential minor arc between two straights. Select an interior bend between straights and use **Fit curve** to trim both legs to the requested radius. Both legs must retain usable lengths. To add a tangent arc at the end, select **Arc left** or **Arc right** under **Extend alignment**. The **Alignment geometry table** reports signed changes of bearing, positive to the right. It flags tangent discontinuities and unrounded grade breaks for inspection.

Moving the start chainage shifts all stations. Changing plan length moves the final profile point and the width control at the very end. Interior chainages keep their positions relative to the start. If a shorter design would overlap a vertical curve, shorten that curve or move its PVI before retrying. For connected roads the mainline controls the side-road origin, initial bearing and opening level. Junction stations are absolute. Check them after changing the station datum.

For a transition, select a PI between two straights. Enter a radius and **Spiral length each (m)** to insert a tangent clothoid, arc and clothoid. For example, try R20 with two 10 m transitions on perpendicular 60 m tangents. Each clothoid varies curvature linearly along its length. Entry and exit may also be appended separately. Use **Corridor template → Superelevation** to specify left and right outward slopes by chainage or **Bank curve** for the run-in, full bank and run-out of a selected circular curve. Check the cross sections, then inspect **Design checks**. Example thresholds are illustrative. Use the agreed design criteria and assess any standards departures independently.

### MCP

Use the existing script tools with `civil.designAlignment(ctx, design, options)`. Omit operations to inspect the current geometry. Horizontal operations run before vertical operations. Supply `stationMm` to get an analytic cross section. The function returns a proposed design, horizontal elements, vertical geometry and length. Pass the result to `civil.saveCorridor` with the version read from the model to store the change. The [example script](../packages/bim-script/examples/civil-corridor.ts) demonstrates a 30 m tangent fillet, parabolic crest, terrain comparison, quantities and LandXML exchange.

Use [civil-junction](../packages/bim-script/examples/civil-junction.ts) on a blank model for the proposed road layout. Save the mainline first, then use a side-road design with a junction referencing its ID. The command resolves and stores the tie and openings. Read back both versions before a further edit. The corridor report includes offsetAlignments. The designAlignment calculation accepts spiral geometry and bank options and reports criteria exceedances. The example creates the native roads, without context links.

## Build a browser-local editor

Run `npm ci` and `node --import tsx scripts/build-civil-static.ts` to create a blank metric project under `dist/civil-static`. Serve this directory at the root of an HTTPS site or on localhost. The root Netlify configuration uses this build. To preload a project, pass a model JSON path or a dedicated public data directory as the final argument, or set `CIVIL_MODEL_PATH`. Use the connected data files for this release if rebuilding the hosted example.

The directory requires `model.json`. It can contain `native.json`, `existing.json`, `studies.json`, `coordination.json`, `assemblies.json`, `references.json` and the named Fragments files. Keep unrelated files out of this directory. The build copies JSON and Fragments into the public deployment. Each model ID gets its own browser storage slot. Use a new ID to publish a new baseline without overwriting local work.

To add the optional native practice stage to a copy of the Mill Lane Proposed data directory, run the following from the repository root. Keep the original source model and its references in the directory. The generator checks the expected synthetic site and both road axes before writing.

```sh
node --import tsx scripts/build-mill-lane-native.ts /path/to/mill-lane/model.json /path/to/mill-lane/native.json
node --import tsx scripts/build-civil-static.ts /path/to/mill-lane
```

The browser build runs the MutinyBIM editor and model synchronisation in one tab. Shared projects, server-backed collaboration and remote MCP connections require a separate model server. The current Civil script kit works through the standard MCP check, preview and apply tools. It is not exposed as a public write endpoint on this site.

The hosted example also includes plan files for the Existing, Proposed and Studies stages. To add this to another linked project, run `python3 scripts/civil-plan.py linked-context.ifc --output Data/project-id.plan.json` before building the web app. Replace `project-id` with the exact local model ID, with letters, numbers, underscores or hyphens. Register the 3D link in `references.json`. The optional converter uses IfcOpenShell, NumPy and Shapely 2. It projects selected triangulated IFC objects in local axes and skips unsupported geometry. Use only reference objects, excluding native roads. The optional `--study` IFC adds a separate layer. Review all visible layers and the data directory before publishing.

## Try the Civil workspace in the Showcase

Use Node 22.13 or newer in the root of this branch.

```sh
npm ci
npm run demo
```

Open [the local Showcase](http://localhost:3095/m/showcase-demo?view=plan). The demo stores edits in memory until the server stops. Use a persistent model server for project work.

Open **Civil → Civil workspace**, select **South access road**, then **Offset alignments**. The C-101 road has a left setting-out string tapering from 3.0 to 3.5 m and back to 3.0 m. Choose **Terrain & earthworks** to compare the 48 m road against Existing Grade. The 6 m-wide pavement falls 75 mm from centre to edge. At 350 mm depth its gross volume is 100.80 m³. At 400 mm depth it is 115.20 m³.

## Compact corridor dialog

Open the dropdown beside **Civil workspace** and choose **Corridor**. Use the full workspace to edit advanced geometry. The compact dialog lets you inspect these roads and protects their extra controls from being overwritten.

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
- **Civil data exchange → Project XML** exports a shared or local project with multiple alignments. **Browse XML** offers individual designs, surfaces and supported networks.
- The single-road **LandXML** command exchanges the horizontal and vertical design and finished TIN in local metres, northing first. Clothoids are supported. Superelevation controls use a MutinyBIM feature property. A generic recipient may ignore that extension. Import reads a single alignment and profile on the project datum. Reconnect junctions and review the template, widths and offsets after import.
- **IFC** writes IFC4X3_ADD2 with IfcRoad, IfcAlignment, horizontal and vertical layout segments, 3D centreline geometry, exact circular return plans with sampled vertical levels and sampled offset curves. Road and kerb solids share a physical product for each corridor. Crossfall is reflected in geometry. IFC reimport does not restore editable corridor parameters. Retain JSON for authoring.
- Run `npm run example -- civil-corridor` to build a crowned road with a tangent, a 30 m radius bend and a parabolic crest. The [working example](../packages/bim-script/examples/civil-corridor.ts) creates and revises the road, compares it with a synthetic ground model and reads back the exported alignment. [Civil script reference](reference/script-kit/civil.md) covers the corridor and exchange functions. Script coordinates, levels, offsets, lengths and depths use **millimetres**.

## Scope and limits

This version models a single continuous corridor per element with up to 500 horizontal points, 500 profile points, 64 template vertices, 2,000 sampled sections and 8,000 top triangles. Split longer routes at a suitable station. It refuses folded or self-overlapping footprints and overlapping vertical curves. The current automatic junction is an orthogonal T on a straight, constant-width mainline edge with room for both tangent returns and a straight initial side-road tangent. Use independent designs for skew junctions, roundabouts, curved mainline openings and complex islands. Single spirals must keep one curvature sign and less than 180° deflection. Split at zero curvature for reversals. Station equations, template topology changes, automatic daylight slopes and separate course solids are outside this workflow. The criteria compare design controls, including nominal edge runoff. They do not evaluate the blended junction surface or certify a highway standard.

Run the focused tests with `npx jest --runInBand connected-junction junction-seams clothoid superelevation road-alignment-export civil-workspace corridor-model`.
