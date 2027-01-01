# Highway drainage in Civil

[Mill Lane Proposed](https://mutinybim-highways.netlify.app/?stage=proposed) · [Civil workspace](HIGHWAY-CORRIDORS.md) · [Civil roadmap](CIVIL-ROADMAP.md)

## Existing Drainage Assessment

Open [Existing](https://mutinybim-highways.netlify.app/?stage=existing) or [Proposed](https://mutinybim-highways.netlify.app/?stage=proposed). In **Civil → Drainage & utilities** choose **Assess existing drainage**. This adds the synthetic R08 Existing SW01 survey to the review. The source reference remains unchanged. On other projects, select a connected native storm network or **Load existing survey**. Without a survey the original generator remains available.

### From assessment to a 3D network

On a phone, open **Browser → Drainage & utilities**. In **Properties**, tap **Assess existing drainage** and then **Generate highway drainage** under the survey counts. The Mill Lane defaults work without locking a decision or importing a file. Wait for the option selector. **Show drainage preview** takes you back to it after inspecting the survey.

Generation uses the last applied roads. Check the option, clearance flags, proposed diversions and hydraulic results. **Apply network** adds the selected option to the model. Choose **Select network in 3D** to inspect it. For a saved design use **Review highway drainage**. **Applied** indicates the current selection is already saved.

If generation fails, read the message beside Generate and check the named input, connection or invert before retrying. A project needs an applied road corridor. If saving is blocked, you can still compare options on valid applied roads. Finish pending road edits or resolve the indicated network conflict before applying. A fixed or edited member stays protected. Changing inputs clears the preview.

### Chamber treatment and proposed removals

In **Assets and interventions**, select an existing manhole or gully and open **Chamber treatment**. Decide how to deal with the original chamber independently of where the diverted flow goes.

| Method | Proposed work | What remains |
| --- | --- | --- |
| Method to confirm | Record the affected asset for review | Physical treatment still to be agreed |
| Excavate and demolish | Lift out the chamber, backfill the excavation and reinstate the surface | No retained chamber |
| Fill in place · concrete | Remove the lid or grating and risers, fill with concrete and reinstate | Filled lower section |
| Fill in place · suitable backfill | Remove the lid or grating and risers, fill with suitable backfill and reinstate | Backfilled lower section |

Enter the proposed surface reinstatement, for example **Tarmac**, and any notes. A cut level is the absolute survey level in metres at the top of the retained section. It must lie above the invert and below the rim. Leave it blank if unknown. Select **Set treatment** before changing assets. Generate again and apply or replace the network to save. A treatment is used only when the selected option supersedes the original asset or records its abandonment. It cannot disconnect a flow path.

Use **Select network in 3D**, then open the removals control at the top left. Select an asset to identify it by its survey ID. **Mark removals** shows red crosses and dashed lines through the road. Amber identifies buried sections or abandoned assets. **After works** suppresses the original geometry being replaced and keeps the amber indications. **Show originals with new works** restores the previous display without changing the survey, the model revision or the view's saved visibility settings.

**Removals CSV** lists each affected source once, including runs replaced to reconnect a relocated chamber. It records method, levels, cut depth from the existing rim, reinstatement and notes. Reused paths and retained connection structures stay outside the removal set. Check unconfirmed methods before making any assumptions about excavation.

The markings are 3D review graphics. An unconfirmed cut is represented by a location symbol. The model does not infer slab thickness, reinstatement extent, backfill quantity or specification. The linked IFC stays intact. Treatment data travels with the Civil project JSON. The drainage review IFC and the original pricing allowances do not include demolition or fill solids.

Mill Lane uses the verified SW01 survey and the matching reference's IFC GlobalIds. The Proposed comparison uses inferred A-suffix counterparts where tags differ. Its markers use the original Existing locations. An unrelated survey can show marks at its own coordinates but cannot hide arbitrary linked geometry. Stale or edited managed networks require review before the markers are shown again.

### Detailed assessment

1. **Trace the system.** In **Assets and interventions**, choose a structure or pipe. Follow its arrows and highlighted downstream path. Inspect rim and invert levels, gradients, pipe bores, cover and catchment areas. A terminal chamber can be a study boundary. It does not establish an outfall or permission to discharge.
2. **Assess the road.** Review the change in impermeable road area, levels and pipe cover. Check clearance against services and new works after generation. Proposed cover uses the lowest intersecting road face over each pipe axis. Existing cover interpolates between rims. Missing and partial road coverage need survey. Rim differences over 25 mm flag adjustment. Pre-existing shallow pipes are flagged even if levels stay the same.
3. **Review interventions.** Choose Retain, Reuse, Adjust, Extend, Divert, Replace, Abandon or Remove, add a note and choose **Lock decision**. These are recorded decisions for review. The tool never demolishes, disconnects or edits the reference. It refuses to decommission an active flow path. Resolve conflicting locks or release them explicitly. Enter verified condition, local area, independent inflows and discharge limits against the appropriate assets.
4. **Check flows.** Set the rainfall and runoff in **Design inputs**. R08 defaults to replacing all surveyed local road areas. Imported surveys default to additive loading. Switch between the two explicitly. Off-site inflows remain in both cases. Select **Generate highway drainage**, then **Capacity and downstream flows**. The three flows are existing, contribution from the option and combined demand. New runs terminating separately contribute to the overall total and stay outside the existing pipe calculations.
5. **Compare options.** Compare up to three eligible low-invert connections and the fixed outfall, or set a receiving asset. The search compares new inlets with eligible matches within 2 m in plan and 150 mm in level, protecting locked inverts. Each matched catchment loads the original gully exactly once. The new pipework ends at the selected interface, shown as OF001. Connection detailing and any physical tie-in still require design. Up to six layouts per outlet and reuse case go forward to the assessment. Blockers, physical overlaps and then all clearance and intervention flags take priority over the selected objective. The balanced score uses cost / 100 + kgCO₂e / 20 + m³ excavation + metres installed − metres reused. Change illustrative unit rates to suit the project. Allowances for interventions use the original lengths and depths or one structure. Removal, abandonment, storage, traffic management and other enabling works need separate quantities and pricing.
6. **Apply and edit.** Save **Assessment JSON** for the full survey, options basis, paths, decisions, rates, checks and selected results. **Apply network** stores the inputs and decision locks on the managed system. Use **Select network in 3D** and **Save JSON**. Applying road edits reruns the assessment with changed alignments, corridors and Template targets. If the previous receiving asset, reused inlets or locks can no longer be honoured, the last layout remains and is marked stale. Review the flags and generate a replacement. Review changed native surveys explicitly. Keep identifiers stable between surveys.

### Survey and calculation limits

**Survey JSON** exports a reusable example. Supply a name, source, crs of EPSG:27700 and matching verticalDatum. Use unique string identifiers. Every node needs id, kind (Gully, Manhole or Outfall), x, y, rim and invert in metres. Optional node fields include diameter, areaM2, offsiteLps, limitLps, boundary and condition. Each pipe needs id, from, to, diameter (bore), us and ds (individual end inverts), with optional outer, n and condition. Supported condition values are Unknown, Good, Poor and Failed. Only directed, branching gravity systems with a single downstream route per node are supported. Incomplete connections, loops and flow splits need resolution. Native storm snapshots use connected endpoints. Foul sewers stay in the utility check.

The Mill Lane survey contains 24 gullies, 20 manholes, 24 connections and 18 carriers. Existing catchment areas assign each original road triangle to its nearest grate by centroid. The Proposed SW01 comparison repeats this estimate on current road faces using the proposed reference grates. It matches 53 tags directly and infers 33 A-suffix counterparts. Check all matches. The reference check excludes the AT branch, assumed sewer tie, attenuation and control. Generated options instead use the corridor crossfall and kerb capture calculation. These are separate scenarios.

Peak runoff in L/s is rainfall in mm/h × area in m² × runoff factor / 3600. Demand propagates to each downstream link without clipping it to capacity. Full-bore Manning capacity, selected utilisation, adverse falls and supplied boundary limits are screened. SW-N-MH08 and SW-S-MH08 have no verified onward route. Unknown external flows contribute zero and produce a warning. The generator checks combined demand before accepting a tie. A review layout can still have flagged diversions and clearance issues. Check **Assumptions and gaps**. Use the combined dynamic study to include the receiving system. Verify surveyed catchments, inlet interception, receiving assets, backwater, controls, storage, flooding, construction details and consents before relying on a design.


## Automatic diversions

**Assess existing drainage** enables **Automatic diversions** for a newly loaded survey. Older saved studies keep the original behaviour until you enable this switch and regenerate. Script authors can set `settings.existing.divert` to `true`. The **Divert** decision applies to the surveyed asset ID. A locked decision protects that asset and can prevent relocation of an adjacent structure. A blocked route must be reviewed before applying.

1. Choose **Generate highway drainage** and select a layout. The search uses the assessment for that layout. Short dashes show proposed replacements. A source structure may move and a source pipe may become several legs with intervening chambers. The generator tries alternate horizontal offsets and falls while retaining surveyed end inverts. Each moved structure also triggers reconnection of incident pipes. Each source is counted once.
2. Inspect **Diversion schedule**, **Diversions CSV** and **Assessment JSON** for source IDs, replacement IDs, shifts, lengths, gaps and outstanding checks. **Diverted JSON** contains the connected revised survey for comparison. Preserve the original separately. The selected option’s replacement lengths are measured. Option ranking, price and carbon still use preliminary allowances.
3. **Apply network** adds new works, diverted pipes, moved structures, chambers and interface structures to the linked review network. **Select network in 3D** selects these elements. The reference remains visible unless hidden. Retained survey runs stay in the reference. The combined hydraulic model uses each path once, substituting the new legs for the superseded runs.
4. Check the location of each grate against the actual channel and confirm tie-ins, falls, cover, clearance, missing surface data and working space. Candidate routes use a bounded search. A falling route can still breach a target. Neither a route nor the **Reuse** decision is construction approval.

## Dynamic hydraulics

Choose **Run dynamic hydraulics** for the displayed option. The browser runs EPA SWMM 5.2.2 in WebAssembly with dynamic-wave routing. With a survey, compare **Existing**, **New works alone** and **Combined**. Without one, the new highway layout runs alone. Pick a result and move the time slider to inspect system flows, stored volume, hydraulic grade, depth, local flooding and signed link flows. **Maximum levels and flows** uses the SWMM routing summaries, which capture peaks between plotted samples.

**SWMM results ZIP** contains the solver inputs, reports, Civil ID mapping, node and link summaries and hydrographs for all cases. Match hydrograph columns to `series.csv`. Flow is in L/s and levels in grid metres. Check node warnings, nonconverging steps, continuity, flood losses and residual volume. The reported system volumes round to whole cubic metres. Export before closing the preview or changing options. The editable Civil model stores the design and diversion settings. Hydraulic trials are transient and must be rerun after edits.

### Hydraulic basis

- Rain, duration and runoff factor come from **Design inputs**. A block event or equal-volume triangle drives local direct runoff with no lag or bypass. The triangular peak is twice the mean. Independent off-site contributions remain constant through recession. With **Replace existing road runoff**, the existing local areas are removed from the combined case. Matched inlets receive their assigned proposed catchments once.
- Zero tailwater gives free discharge. A positive value fixes the water level above each surveyed terminal invert. A boundary chamber uses a virtual 5 m extension falling at 1 in 1,000. It represents a boundary assumption. The two Mill Lane onward routes and capacities remain unknown.
- Enter a positive **Trial storage** volume to add a virtual store above the proposed connection in the new and combined cases. The store has a constant plan area, 1 m active depth, 0.3 m freeboard and an ideal gated control that reaches the design limit at 0.1 m differential head. Zero removes both. Verify drawdown after the storm and test tailwater sensitivity. Hydrographs omit surface routing and flooded water leaves the system.
- The screen continues to rank candidate layouts by the original steady checks. The dynamic study routes the selected option, including backwater, storage and surcharge. Check any local continuity or instability warnings against a calibrated model. Use verified catchments, duration and return periods before evaluating actual performance. A modelled peak at all exits is distinct from the flow through a single controlled outlet.


## Walk through Mill Lane R08

1. In **Browser → Civil**, choose **Drainage & utilities**. On a narrow screen open the **Properties** drawer. Keep the existing **New network** and **Pipe XML** tools for individually authored runs.
2. Review **Design inputs**. Mill Lane Proposed supplies a training outfall, a synthetic storm and 19 synthetic service envelopes derived from the Proposed reference. Other projects need a fixed outfall and project-specific inputs. Apply road edits before running the search.
3. Choose **Generate highway drainage**. The dashed pipes and structure markers in plan belong to the option under review. Choose another option to compare the layout, length, cover and clearance flags. The generator uses the solved corridor sections in the model, including dependent roads and Template targets.
4. Use **Retain an invert** to bind a structure to its corridor, side, type and chainage. Adjust the locked level in **Design inputs**, then generate again. When a lock has no unique match, review or release it. The solver never transfers it to the next gully.
5. Choose **Apply network**. Choose **Select network in 3D** to select the saved structures and runs together. The ground hides buried parts in the normal view. The drainage review panel reports design flow and cover. The generic selection inspector summarises counts and 3D length. The linked source remains available for comparison. Use **Save JSON** to keep a complete editable project. **Review highway drainage** reopens the calculations and exports for the saved inputs.
6. Apply a change to an alignment, a corridor, a kerb return or a Template target. The editor rebuilds the managed system alongside the affected corridors. Undo restores the prior road and drainage together. If the solver cannot honour the design, the last network remains in the model. Check the update warning before using any outputs. A manually modified or externally connected member blocks automated replacement and removal.

The managed design stores its inputs, reference services, selected rank and source geometry check with the native system. Regeneration tries the same rank and falls back to the best available option if the old rank no longer exists. Other Civil pipes are included by nominal diameter. After editing those networks or changing the project origin, check for an update warning and generate again. **Remove** targets only the managed design. An imported v4 job is a separate fixed network.

## How options are ranked

A deterministic beam search retains six candidate sets of gully connections. The planner samples channel levels and low points, allocates pavement triangle areas, tests chamber spacing, offsets, depth and branch connections, and sizes falling pipes against the runoff estimate using Manning full-bore capacity. It rejects impossible grades, depths, bores and lock assignments. It ranks viable alternatives by overlapping envelopes, clearance flags, then the selected objective. A proposal can still have flags. The tool uses explicit rules and search without a trained model or remote inference.

The current scope is an unrotated EPSG:27700 metre grid at unit scale with a named vertical datum, one through road and up to nine directly attached branches on one site level. Only gravity drainage is generated. Utilities are reference envelopes for coordination. Pressure systems, utility diversion design, flow control hardware and automatic terrain infill require separate engineering.

## Local data exchange

- **Utility JSON** accepts an array of routes. Each entry needs a unique `Id`, `Kind`, outside `Diameter` in metres and an ordered `Points` array of absolute `{x,y,z}` centreline coordinates. An optional `Source` records provenance. Example below uses the synthetic training grid.
- **Pipe catalogue** accepts an array of bore records, for example `[{"diameter":0.225,"outsideDiameter":0.26,"suppliedlength":3}]`. All dimensions use metres. The catalogue must cover all required sizes. Where no outside diameter is supplied the export uses an assumed wall. Generic material uses the native concrete family for display.
- **v4 job JSON** reads compatible CoDe.Drain gravity nodes and pipes. Confirm the grid and datum if the input lacks metadata. Review the preview, then choose **Add network** to add fixed native geometry. Imported jobs do not carry hydraulic checks or clearance results. Unrecognised vendor fields are discarded.
- Imported routes and catalogue dimensions become part of saved design data. Review permissions before sharing project JSON, scripts or exports.

```json
[{"Id":"W1","Kind":"Water","Diameter":0.25,"Points":[{"x":424980,"y":369990,"z":98},{"x":424980,"y":370010,"z":98}]}]
```

## Outputs and limits

**Export review model and schedules** acts on the displayed option. Its drainage IFC includes component geometry, connectivity, utility envelopes and review properties. The workspace IFC button separately exports the persisted whole model. The IFC and the pipe and node CSVs include generated diversion geometry. The diversion schedule lists its own checks separately from the highway clearance CSV. **Job JSON** carries the proposed geometry, inputs, assumptions and results. Use Civil **Save JSON** for an editable round trip.

The original **SWMM free** and **SWMM trial** buttons export the highway layout alone for separate EPA SWMM runs. Use **SWMM results ZIP** above for routed cases with existing assets and diversions. The trial uses a virtual constant-area store, 1 m active depth and 0.3 m freeboard with an idealised discharge curve. It takes 125% of the block storm excess, rounded up to a whole cubic metre with a 1 m³ minimum. The export does not place or verify a real attenuation system.

Before construction, confirm survey and utility data, missing cover, outfall level, consent and tailwater, storm durations and climate allowances, surface flow paths, gully interception and bypass, surcharge, backwater, flooding, treatment, exceedance, access, trench support, products, clearances and details. Generic geometry, trial storage and quantities are for engineering review only.

[Script example](../packages/bim-script/examples/civil-highway-drainage.ts) · [Script kit](reference/script-kit/civil.md) · [Command regression tests](../packages/bim-pack-civil/__tests__/storm-design.test.ts)
