# Civil contribution roadmap

1 January 2027 · Both Civil branches · [Highways guide](HIGHWAY-CORRIDORS.md)

The development target is native MutinyBIM. The static build is a browser-local test bed. Mill Lane R08 is synthetic training data. No engineering approval is implied.

## Existing drainage removals and chamber treatment · 1 January 2027

- [x] Derive original assets from applied diversion members, reconnections and explicit interventions. Preserve retained tie-ins and active reuse paths. Support earlier saved studies and suppress stale markings.
- [x] Record full excavation, concrete fill or suitable backfill separately from the hydraulic intervention. Keep the cut level optional and record surface reinstatement and notes per chamber.
- [x] Compare removal marks, the proposed finished view and originals in the live 3D model. Use temporary element visibility and export **Removals CSV**.

Mill Lane R08 Existing has 11 affected pipes and 3 structures, including one reconnection. Proposed has 15 pipes and 4 structures, including two reconnections. Eight of the 19 Proposed reference matches use inferred A-suffix correspondences. The survey remains the source of the original position.

[Chamber treatment workflow](HIGHWAY-DRAINAGE.md#chamber-treatment-and-proposed-removals) · [Saved records](../packages/bim-pack-civil/__tests__/storm-diversion.test.ts) · [Editor tests](../packages/bim-editor/__tests__/civil-removals.test.tsx)

Still open for construction detailing are verified wall and slab dimensions, excavation and reinstatement extents, material specifications, quantities and phased demolition or fill solids in IFC.

## Generating highway drainage after assessment · 1 January 2027

- [x] Keep **Generate highway drainage** beside the survey summary in Properties. Move focus to the options or explain a failed search. Show the action needed when generation or saving is unavailable.
- [x] Allow comparison on applied roads during a read-only session or saved-network conflict. Preserve checks on applying, replacing and removing a network.

**Regression check.** In a disposable copy of Mill Lane Existing, raising the saved G007 rim by 10 mm disabled Generate after assessment in the previous build. The updated phone layout returned 24 options from the same copy. Replace and Remove remained disabled and Civil identified G007. With the unmodified Existing and Proposed models, switching options, closing the preview, generating again, applying and reopening the saved option all passed in a 412 × 810 touch viewport.

[Mobile workflow](HIGHWAY-DRAINAGE.md#from-assessment-to-a-3d-network) · [Editor regression tests](../packages/bim-editor/__tests__/civil-networks.test.tsx)

## Dynamic hydraulics and proposed diversions · 1 January 2027

[How to run the study](HIGHWAY-DRAINAGE.md#automatic-diversions) · [Diversion tests](../packages/bim-pack-civil/__tests__/drainage-diversions.test.ts) · [Routing tests](../packages/bim-editor/__tests__/civil-swmm.test.ts)

- [x] Generate alternatives for each **Divert** decision on the selected option. Relocate structures, reconnect incident runs and retain survey inverts, locked decisions and receiving structures. Record source IDs, replacement lengths, flow, capacity, clearance, cover and unresolved checks.
- [x] Include replacement geometry in the plan, native 3D network, drainage review IFC 4.3 and schedules. Regenerate after changes to the road, preserve the existing reference, and refuse conflicting locks or edits to owned geometry.
- [x] Run EPA SWMM 5.2.2 dynamic-wave routing in the browser for the original network, new works alone and the combined network. Compare block and triangular events, tailwater and controlled storage. Review hydrographs, levels, surcharge, flooding and continuity. Export inputs, reports, ID mapping and time series.

### Mill Lane R08 diversion review

The synthetic Proposed test locks **Reuse** on SW-S-P07 and connects at SW-S-MH07. All 17 affected assets received proposals. Moving two manholes and two gullies and rerouting 13 pipes also required reconnections at SW-S-P01 and SW-S-GL01. The 32 replacement legs total 266.60 m. The search identified no negative gaps on these proposals. The minimum gap is only 32 mm. Thirteen source runs miss the 300 mm clearance target, nine miss the 950 mm cover target and five have incomplete surface coverage. These counts overlap. Confirm the two relocated grate positions.

On the Existing road a short route for SW-R-GL01 would have overlapped P-MH014 by 69 mm. The extended search takes four legs around the junction. The revised SW-R-GL01 route has a 23 mm gap to P-MH013. Across the entire Existing option the smallest gap is 18 mm at SW-M-GL01. The 27 replacement legs total 222.47 m. Eleven source runs fall below the clearance target, six below the cover target and six have incomplete surface coverage.

| Road model | Divert + reconnect | Replacement legs | Native structures / runs | Combined peak at exits | Routing continuity error |
| --- | --- | --- | --- | --- | --- |
| Existing | 13 + 1 | 27 | 68 / 66 | 32.57 L/s | +0.065% |
| Proposed | 17 + 2 | 32 | 69 / 66 | 36.68 L/s | −0.049% |

The 60 mm/h, 30 min block storm at C = 0.90 used free boundaries, replacement of original road areas and no attenuation. Neither combined run reported surcharge or flooding. SWMM identified a local continuity discrepancy on the lightly wetted SW-S-MH06 branch of 7.25% and 5.89% respectively. Global continuity does not resolve this warning. Both onward routes are unverified.

The diverted branches receive no assigned inflow under the replacement assumption. In a separate sensitivity run, a synthetic 0.5 L/s at each of 24 gullies and SW-M-MH04 exercised all 27 and 32 replacement legs. Combined peaks became 44.87 and 49.18 L/s. This test does not estimate actual upstream flows.

After saving and reopening, changing the left return to 15 m regenerated 24 and 34 replacement legs respectively. The Proposed design retained its receiving chamber and reuse lock. Both managed networks could be removed without altering the original survey.

### Test bed and independent checks

[Highways build 6b377776](https://6b37777624532408aa2e8e0e--mutinybim-highways.netlify.app/) runs [c971960](https://github.com/CJAndrew84/mutinybim/commit/c971960463ae620acc95f87ca355546ed48e3559). The linked references are unchanged. **Select network in 3D** selected 134 native elements on Existing and 135 on Proposed. IFC 4.3 checks matched both sets of pipes and structures. Independent mesh measurements verified all 59 replacement pipes and 62 associated structures, including interfaces.

Rerunning the browser inputs with EPA SWMM 5.2.4 gave combined block peaks of 32.49 L/s on Existing and 36.68 L/s on Proposed. The table above reports the embedded 5.2.2 results. Treat the model as sensitive to solver choice and downstream assumptions.

The Proposed sensitivity test used an equal-volume triangle, 0.20 m tailwater, 50 m³ trial storage and a 10 L/s ideal control. Three junctions surcharged in the combined browser run, with no reported flooding. The controlled link peaked at 10 L/s. All exits together peaked at 10.60 L/s in 5.2.2 and 10.85 L/s in 5.2.4. The survey-only case with this rainfall and tailwater gave 61.41 and 60.86 L/s respectively. Confirm with a calibrated network before using these values for design.

- [ ] Resolve shortfalls, obtain surveyed boundaries, off-site flows and downstream limits, verify network condition and investigate local continuity before detailed design.
- [ ] Add calibrated inlet capture and bypass, flow splits, connected surface exceedance paths, physical storage design, detailed construction sequencing and cost ranking using fully routed quantities.


## Existing Drainage Assessment · 1 January 2027

[Assessment walkthrough](HIGHWAY-DRAINAGE.md#existing-drainage-assessment) · [Existing](https://mutinybim-highways.netlify.app/?stage=existing) · [Proposed](https://mutinybim-highways.netlify.app/?stage=proposed) · [Tests](../packages/bim-pack-civil/__tests__/existing-drainage.test.ts)

- [x] Trace SW01 and native or imported storm systems from inlets through carriers, including branch junctions, drops, end inverts, grades, catchments and boundaries.
- [x] Compare road areas, levels and cover against the solved 3D road faces. Screen new and existing assets for clearance. Distinguish a pre-existing shortfall from worsening cover.
- [x] Record Retain, Reuse, Adjust, Extend, Divert, Replace, Abandon and Remove decisions with reasons and stable asset IDs. Keep original references intact.
- [x] Route existing, proposed and combined peak flows through the downstream system. Track displaced catchments separately from off-site inflows. Flag missing survey and limits.
- [x] Compare fixed discharge and existing connections, matched gullies, total conflicts and overlaps, excavation, indicative cost, carbon and length reused. The rates are editable.
- [x] Recheck applied designs after alignment, corridor and Template target changes. Preserve the receiving asset, reused inlets, invert locks and decisions. Retain the last layout for review if regeneration fails.

### Mill Lane R08 verification

Both synthetic SW01 references contain 44 structures and 42 pipes. The Proposed reference retains 53 tagged assets. The 33 A-suffix correspondences require review. The assessment follows SW-M-P01 through SW-N-MH05 to the north boundary. The two terminal manholes lack verified onward routes.

At 60 mm/h and 0.90 runoff, assigning each original road face to its nearest grate gives 2,157.94 m² and 32.37 L/s. Proposed road faces give 2,445.01 m² and 36.68 L/s. With reuse locked on SW-S-P07, changing the Proposed left kerb return from 6.2 m to 15 m took the generated runs from 561.395 m to 571.835 m and demand to 37.28 L/s. The saved and reopened model retained SW-S-MH07 and the original 30 m carrier.

The browser exercise applied native networks, saved JSON, selected generated elements in 3D and exported IFC 4.3. Independent geometry reads confirmed 39 runs and 40 structures for Existing and 34 runs and 35 structures for the Proposed tie-in case. The reference survey stays separate from the native option.

[Build 6b376e83](https://6b376e83e116d2b794fbcabc--mutinybim-highways.netlify.app/) published [a832366](https://github.com/CJAndrew84/mutinybim/commit/a832366af85ae1b4a8a147454ae352c63f9a0bd8) to the Highways test bed. The live exercise compared 24 options for each stage. The Proposed case locked Reuse on SW-S-P07 and screened 19 reference utility routes. The 30 m carrier has an estimated full-flow capacity of 61.16 L/s at a fall of 0.40%. The onward capacity at SW-S-MH08 is unknown. The option had 33 flagged existing assets and one further clearance flag. Seventeen existing assets were marked for diversion review. No gully reuse was assumed. The flags increased to 35 after the 15 m radius edit. The live save was reopened and the edited layout was saved and read again.

The focused checks passed 55 tests across 12 suites. Changed-file type checking, ESLint, example generation, dependency licences and the separately repeated kernel timing test passed. The wider change check timed out and the full workspace type check exceeded the available memory. Full CI remains outstanding.

- [ ] Verify survey condition, contributing areas, off-site inflows, utility clearances, proposed diversions, discharge consent and downstream capacity. Resolve cover issues before reuse.
- [ ] Verify physical demolition and connection sequences separately from the dynamic review cases. The initial steady screen assigns no attenuation credit.


## Highway drainage and utility coordination · 1 January 2027

[Walkthrough and limits](HIGHWAY-DRAINAGE.md) · [Proposed test bed](https://mutinybim-highways.netlify.app/?stage=proposed) · [Script example](../packages/bim-script/examples/civil-highway-drainage.ts)

- [x] Add a generator inside **Civil → Drainage & utilities**. Preview ranked alternatives in plan and apply the chosen option as native structures, runs and a linked system. Keep manual networks, Pipe XML, the coordination study and the existing rainfall calculation.
- [x] Rebuild managed drainage alongside applied corridor, alignment and terrain changes, including dependent Template targets. Preserve protected members and retain the previous solution if a road change makes regeneration infeasible. Cover undo, stale proposals and save/reopen in regression tests.
- [x] Add fixed outfall inputs, invert locks, bore catalogues, reference utilities, clearance screening, review schedules, IFC 4.3 and SWMM exports. Import compatible CoDe.Drain v4 gravity geometry through JSON. The browser uses native Civil calculations and contains no proprietary source or product catalogue.
- [x] Test Mill Lane R08 with 19 synthetic service routes and a 0.30 m screening limit. At 6.2 m and 15 m left return radius the first options have 24 gullies, 11 manholes, one outfall and 35 pipes. Plan length changes from 497.992 m to 512.191 m. Both have zero flagged pairs and five unverified cover samples. Check runoff allocation at 96 m² and 140 m² of junction openings respectively.
- [x] Select the saved network in the combined Mill Lane 3D model. The browser selected 71 elements and reported 498.029 m of sloping runs. The revision 2 whole-model IFC contained 35 pipes, 24 gullies, 12 other structures and three clipped ground products. Applying the 15 m radius in the reopened project changed 3D length to 512.228 m and reduced the affected ground mesh area by 28.71 m². The three ground IDs stayed stable.
- [x] Check generated and reimported review geometry in two independent IFC readers. Run free and trial-controlled cases in EPA SWMM 5.2.4. A synthetic 60 mm/h, 30-minute block storm with runoff factor 0.90 gave free peaks of 36.68 and 37.28 L/s. Virtual stores of 61 and 62 m³ with an idealised 10 L/s limit produced no simulated flooding. The downstream end of P-MH009 ran full for about 1.2 hours under backwater. These are sensitivity checks.
- [ ] Resolve off-road cover from surveyed terrain, junction flow paths, gully interception, tailwater and real control sizing. Confirm products, construction details, utility survey, access and approvals before construction use.
- [ ] Extend beyond single-through-road gravity studies to multiple generated outfalls, utility diversions and pressure networks. Retain engineering review for automated layouts.

## Dependent ground clipping · 31 December 2026

- Reconstruct the missing road area in the three digest-matched Mill Lane R08 ground products, retaining the original surveyed-style top triangles and intentional internal site holes. The inferred substrate is synthetic practice data, not a surveyed existing-grade model.
- Recut the immutable substrate from the applied carriageway, kerbs, top footway courses and other non-marking corridor assembly faces. Restore the former footprint when geometry moves or narrows. Source IFC fragments remain untouched; replacement uses exact per-product provenance.
- An existing saved R08 example receives only the missing ground bindings on reopen; the current corridor, template targets and road details are preserved. The native and unrelated projects are not remapped.
- Regression: [ground clip tests](../packages/bim-pack-civil/__tests__/corridor-ground.test.ts) compare covered area on widening, narrowing, moving and overlapping footprints, preserve the original height plane and migrate an older snapshot without modifying its host. All 18 tests across four focused suites passed; eight changed TypeScript files passed targeted diagnostics and targeted ESLint passed.
- Independent IFC4X3_ADD2 read-back: west ground area changed from 7,931.753 to 7,903.044 m² with the left return enlarged from 6.2 to 15 m; east ground area was unchanged within 0.001 m² and south ground was unchanged. All three ground products retained the original GlobalIds and had non-empty meshes; before/after exports contained zero warnings.
- A local Chromium WebGL2 session with the full Proposed reference enabled saved the 15 m radius, automatically regenerated the IFC for revision 2, and entered the combined 3D view with a live context. Two earlier runs timed out or crashed while applying under concurrent testing; immutable-dependency mesh caching and isolated rerun improved the outcome.
- Published the [existing Netlify test bed](https://mutinybim-highways.netlify.app/?stage=proposed) via [deployment 6b36d856](https://6b36d85649c05ec33e2e8d79--mutinybim-highways.netlify.app/?stage=proposed), ready and current. Generated add-on documentation was updated. Source guards passed 177 tests (two skipped); the aggregate check timed out during the documentation check, so full repository-wide checks remain open.
- Remaining scope: genuine unclipped terrain input, survey-quality infill, daylight grading at altered vertical levels, generic user-managed reference clipping, visual screenshot acceptance on a physical GPU/mobile device and full upstream Showcase/MCP integration.

## Applied road and IFC regeneration · 31 December 2026

[Highways guide](HIGHWAY-CORRIDORS.md) · [IFC refresh regression](../packages/bim-editor/__tests__/civil-applied-ifc.test.ts) · [Mill Lane corridor regression](../packages/bim-pack-civil/__tests__/corridor-edge-targets.test.ts) · [Markings regression](../packages/bim-pack-civil/__tests__/linked-markings.test.ts)

- [x] Derive the applied IFC from the durable, selected model revision; start regeneration only after a saved commit, discard obsolete jobs, reuse ready exports and retry when a file is evicted.
- [x] Use the common corridor geometry for the linked pavement courses, tactile paving and road markings in the plan, saved 3D model and IFC writer. Keep reference files immutable and retain the original IFC comparison controls.
- [x] Repair closely spaced width-break samples without relaxing the loft's folded-mesh validation. In the supplied R08 example the 45.009 m transition now retains all six previously failing footway courses.
- [x] Read back independent IFC4X3_ADD2 files from the saved Proposed and Existing examples. Proposed: all 67 derived details (65 original products, with two split at the junction) have bodies, both before and after changing the left radius from 6.2 to 15 m. Existing: all 47 have bodies before and after. The exported files had zero warnings or skipped objects. The Studies model had all 67 bodies before and after.
- [x] Independently measure the two Proposed carriageway meshes: left return 6.2 → 15 m, right return stays 6.2 m, main-road opening start 1190.4 → 1181.6 m, end remains 1209.6 m. Both road GlobalIds are unchanged.
- [x] Independently read the crown vertices from three IFC exports at Mill Lane Ch 25.000: 0.250 m left / local Z 0.3825 m, then 0.450 m left / Z 0.3805 m after shifting the linked string, then 0.450 m left / Z 0.5055 m after raising the linked terrain by 0.125 m. All three exports have distinct geometry hashes and the same road GlobalId.
- [x] Browser-local Apply changes saved revision 2, generated the corresponding IFC automatically and downloaded it. Independent read-back of the browser downloads reproduced both road solids and the 15 m return. The isolated 3D view reached an active WebGL2 context. The first combined reference run timed out at Apply. A second run on the live site saved revision 2, regenerated and downloaded the IFC with references enabled; independent read-back matched the isolated run. Its subsequent 3D capture was interrupted by a deployment replacing a lazy chunk. A fresh full-context 3D verification remains open.
- [x] Publish [Netlify test bed](https://mutinybim-highways.netlify.app/?stage=proposed) ([verified IFC build](https://6b36d2d9da7fcf054ce27dbd--mutinybim-highways.netlify.app/); [final cleanup deployment](https://6b36d3cc12796948722ca14a--mutinybim-highways.netlify.app/)). SHA-256 matched all nine sampled served assets, including application entry, proposed/existing/studies/native seeds and both reference fragments.
- [ ] General-purpose third-party IFC road-product conversion, user-authored detail bindings, script kit exposure and full native Showcase integration beyond the R08 static test bed.

**Release checks.** 41 tests across five focused suites passed; 177 source guard tests passed and two were skipped. Targeted TypeScript diagnostics passed across 18 files. Targeted ESLint passed after explicit paving completeness checks; the six corridor regression and five IFC refresh tests passed again. The aggregate check was stopped during generated documentation checks under resource pressure; the documentation generator subsequently completed. Full repository type/lint/test and live MCP coverage remain open.

**Scope.** The IFC output describes the editable model, not an in-place revision of a linked IFC. Geometry mapping is scoped to the exact synthetic R08 reference digest. Non-road context stays linked. This does not imply all highway assets or imported IFC objects become editable. A wider change may require revising the detail definition.

## Template targets from other geometry · 31 December 2026

[Mill Lane walkthrough](HIGHWAY-CORRIDORS.md#link-a-separate-alignment-survey-string-or-terrain) · [Dependency checks](../packages/bim-pack-civil/__tests__/linked-corridor-dependencies.test.ts) · [Section sampling](../packages/bim-pack-civil/__tests__/target-sampling.test.ts) · [Editor checks](../packages/bim-editor/__tests__/civil-linked-targets.test.tsx)

- [x] Use a separate Civil or native alignment and evaluate its own profile at the section intersection. Keep a signed adjustment per direction.
- [x] Link 3D feature lines, grading surfaces and imported XYZ or triangulated CSV data. Reuse an import on another corridor. Reload revisions by stable ID.
- [x] Rebuild affected corridors and junctions on source edits. Block dependency cycles, missing sources, ambiguous intersections, lost terrain coverage and crossing points.
- [x] Extend the script kit, JSON view and LandXML section extension. Run the Civil example and a separate read-only script preview.
- [x] Verify the combined model in Chromium WebGL2 with the linked R08 site visible. Reopen the revised design in a fresh tab. Exercise CSV import, replacement, a terrain revision, independent adjustments and refused coverage in a 414 × 810 touch viewport.
- [x] Verify the [implementation on both Civil branches](https://github.com/CJAndrew84/mutinybim/commit/e4cb65f61ec84e3acd268487c0c3e1d5f774f0c4) on the [Netlify test bed](https://6b36c58bd2c0183a8c8d4ea6--mutinybim-highways.netlify.app/?stage=proposed). All 21 sampled files matched the tested build at each URL, including the seed models and Civil workflow.

**Staged checks.** The 23 focused suites passed all 201 tests. The Civil example ran successfully. Eight searches through a separate local MCP client returned `civil.saveCorridor` first. The seven-step preview reported five creations and left the model summary unchanged. The synthetic [XYZ string](civil-samples/Mill-Lane-survey-string.csv) and [trial terrain](civil-samples/Mill-Lane-trial-terrain.csv) match the data checked in the browser.

### Mill Lane R08 checks on the deployed build

In the synthetic Proposed model the profile stayed at grid level 100.259 m at Ch 25.000. Local adjustments are in metres, positive left and up. The three shared vertices with Dale Road remained coincident. The browser saved the following crown positions.

| Test at Ch 25.000 | Offset left (m) | Grid level (m) |
| --- | ---: | ---: |
| Survey string +0.050 and trial TIN +0.035 | 0.250 | 100.3825 |
| Move the survey string another 0.200 m left and resample the TIN | 0.450 | 100.3805 |
| Raise the TIN by 0.125 m without releasing the link | 0.450 | 100.5055 |
| Switch elevation to the survey string +0.025 | 0.450 | 100.3750 |
| Use a separate native alignment +0.250 horizontally and +0.075 vertically | 0.250 | 100.3340 |
| Raise the native profile's last PVI by 0.200 m | 0.250 | 100.3837 |

The first trial used the two sample files. The second used a disposable copy with the native practice alignment added. The source edit advanced the dependent corridor by one version. A fresh browser tab reopened the same model and exchange data. Truncating the string prevented Apply. A separate command test raised a model terrain 140 mm and verified that its surface-relative feature line and the corridor following it rose together after save and reopen.

For the combined 3D check, the right edge used the native alignment with a −0.065 m adjustment. The crown still used the survey string and trial terrain. At Ch 25 the right edge was at 100.194 m. All 868 triangles had positive plan orientation. Summing their areas independently gave 467.1425 m² in 3D and 466.5122 m² in plan. The staged view included the linked site. The deployed view isolated the native design. Saved models agreed across runs after normalising generated import IDs.

**Verification limits.** Chromium used a touch viewport and software WebGL2. Two initial browser processes crashed while running concurrently with other checks. Both workflows passed when rerun with fewer concurrent jobs. This is a test-bed result. Hardware testing and engineering approval remain open.

ESLint and targeted TypeScript checks passed for all 38 changed TypeScript files. The build emitted no warnings. All 42 source guard suites passed (177 tests passed, two skipped). All 50 generated documents were current. The benchmark launcher could not open its local socket. Running the same 12 cases through the Node loader passed. The licence scan flagged 12 generated WebAssembly files in the build directory. Each matched its installed dependency and the staged bundle byte for byte. The source-tree scan passed after separating the generated output. The checked-in third-party notice still differs from this platform's installed packages. No dependency versions changed. The combined check timed out during repository-wide type checking. Full type checking, type-aware lint, wider CI and contributor sign-off remain open for upstream review.

**Scope.** Survey files use model-local metres. Replace the file on the owning corridor to bring in a revision. Future work includes station-limited links, picking branches of intersecting strings, transforming third-party survey grids on import and synchronisation with remote reference files.

## Template targets · 31 December 2026

[Designer walkthrough](HIGHWAY-CORRIDORS.md#template-targets) · [Geometry tests](../packages/bim-pack-civil/__tests__/template-targets.test.ts) · [Exchange tests](../packages/bim-pack-civil/__tests__/template-target-exchange.test.ts)

- [x] Pick any corridor template vertex, including the crown, and assign an offset alignment, a height relative to the design profile or a fixed local level.
- [x] Keep horizontal and vertical chainages independent. Restore either direction separately. Retain the original alignment, nominal template and width tables.
- [x] Follow the solved pavement in plan, cross sections, 3D and take-off. Preserve the shared opening and reject crossed points, missing strings and duplicate assignments.
- [x] Persist the relationships through editable JSON and the MutinyBIM LandXML section extension. Reopen older edge-only models. Include a working civil-junction script example.
- [x] Verify staged Mill Lane R08 in a 414 × 810 touch viewport and a separate Chromium session with software WebGL2. Both sessions saved identical model JSON. Reopening restored both targets. Releasing one kept the other active.
- [x] With both crown targets active, increase the left kerb radius from 6.2 to 15 m. The return exit moved from Ch 11.200 to 20.000, the Dale Road opening began at Ch 1181.600 and all three shared vertices stayed coincident. The Ch 25 crown kept its position.
- [x] Repeat the browser and radius checks on the [Netlify test bed](https://6b36a4927728eb210a8d5014--mutinybim-highways.netlify.app/?stage=proposed). Both Civil branches received [the implementation](https://github.com/CJAndrew84/mutinybim/commit/f992fa36a7adfc57d602d593996ac3135aa09a77).

### Mill Lane target verification

The deployed and staged builds saved byte-identical models for the same crown edit in phone-sized Chromium and desktop WebGL2. With the linked IFC hidden, the viewer displayed the applied native roads. On both builds the 6.2 m returns gave the following results at Ch 25.000. Levels are grid elevations.

| Crown targets | Offset left (m) | Crown level (m) | Alignment level (m) | Pavement area in 3D (m²) |
| --- | ---: | ---: | ---: | ---: |
| 0.250 m left and 0.075 m above profile | 0.250 | 100.334 | 100.259 | 467.203 |
| Height above profile only | 0.000 | 100.334 | 100.259 | 467.200 |
| Fixed local level of 0.310 m only | 0.000 | 100.310 | 100.259 | 475.566 |
| Offset only | 0.250 | 100.259 | 100.259 | 466.822 |
| Both released | 0.000 | 100.259 | 100.259 | 466.821 |

All 804 triangles kept their orientation. Independently summing their areas matched the reported quantities. The plan area stayed at 466.512 m². The measured gap at all three shared vertices was 0 mm. Increasing the left radius to 15 m with both targets in place changed the 3D area to 507.226 m².

All 138 Civil pack tests and 27 editor tests passed. The civil-junction example ran successfully. ESLint and targeted TypeScript checks passed for 49 changed files. The static build reported zero warnings. The main site and the deployment URL each matched all 21 sampled files. Browser checks used a 414 × 810 touch viewport and 1440 × 900 desktop Chromium with SwiftShader on the live site. Hardware testing and engineering approval remain open.

In a separate local MCP session, searching for “template targets” returned `civil.saveCorridor` first. The Mill Lane example passed validation with zero findings. The seven-step preview included the Lane break and Mill Lane west strings. The model summary remained unchanged at revision 0.

The combined repository check passed 42 source guard suites (177 tests passed, two skipped), 50 generated document checks, lockfile, dependency licence and package boundary checks. Its benchmark launcher could not open a local socket. All 12 benchmark cases passed separately through the Node loader. The combined run timed out during type checking. The standalone repository-wide type check was killed with exit code 137. The full type check remains open. The checked-in third-party notice differs from this machine’s installed dependency list, including platform-specific binaries. No dependencies changed in this work. Full type-aware lint, wider tests and contributor sign-off remain open for upstream review.

The original offset and level schedules remain available. The extension above adds separate geometry sources to both selectors.

## Corridor dependencies and edge targets · 31 December 2026

[Mill Lane walkthrough](HIGHWAY-CORRIDORS.md#check-what-drives-a-corridor) · [Dependency tests](../packages/bim-pack-civil/__tests__/corridor-dependencies.test.ts) · [Edge tests](../packages/bim-pack-civil/__tests__/corridor-edge-targets.test.ts) · [Editor tests](../packages/bim-editor/__tests__/civil-template-targets.test.tsx)

- [x] Solve affected connected roads from the through road outwards. Recalculate return openings, profiles and tie levels in one edit. Move the tie PVI on narrowing as well as widening. Repair the old opening on detach or reparenting.
- [x] Allow a named horizontal offset to drive either pavement edge. Keep manual widths as the fallback. Use effective widths for return tangencies, the pavement surface, kerb solids, checks, quantities and exchange.
- [x] Display the modelled kerb footprints and distinguish the preview from saved 3D. Give fixed IFC road layers their own plan comparison switch and the linked 3D references a separate session switch.
- [x] Accept a delayed save confirmation only if the submitted draft is still current and the newer revision matches. Preserve edits made since the timeout and require a reload on a conflicting save.
- [x] Exercise R08 Proposed in a 414 × 810 Chromium viewport. Changing the left return from 6.2 to 15 m placed 141 interior pavement boundary samples on the arc. The exit moved from Ch 11.200 to 20.000 m. The original corner appeared only with IFC road layers visible.
- [x] Change Dale Road’s width, first easting and starting profile level. Bind a 4.25 m left offset, save, reopen, release it and recover the original 4.50 m half width and pavement area.
- [x] Open the applied design in Chromium 158 with software WebGL2, with the 3D reference hidden. Verify the deployed files and compare both saved models.

The 12 Civil pack suites passed 116 tests. Five editor suites passed 25 tests. The civil-junction script ran successfully. ESLint and targeted TypeScript diagnostics passed on all 36 changed TypeScript files. The combined check timed out during the docs step after 42 source guard suites passed, with two individual tests skipped. The separate docs check passed all 50 files. Lockfile, lint allowance and package boundary licence checks passed. The full repository type, lint and related test gates remain for CI.

### Mill Lane verification

Both Civil branches received [the dependency changes](https://github.com/CJAndrew84/mutinybim/commit/e73500674da5c10a21cbde6d7cb418f595740aee). The [Netlify test bed](https://6b369e55ea1781a86b1acf75--mutinybim-highways.netlify.app/?stage=proposed) uses the same bundle tested locally. The site URL and the deployment URL each matched all 21 sampled files, including the Civil workflow, local models, linked references and licences.

In both the local and live WebGL2 sessions we set the Mill Lane left radius to 15 m and applied it. We then set the first left offset target to 3.8 m at Ch 25.000 m, leaving the next at 3.0 m, and applied again with the fixed IFC hidden. The opening runs from Dale Road Ch 1181.200 to 1209.600 m. Both edges and the centre of the Mill Lane interface coincide with Dale Road in X, Y and Z. All 143 sampled left pavement points up to Ch 20.000 lie on the 15 m arc within 0.001 mm. Summing 1,072 surface triangles independently gave 518.864 m², matching the saved quantity. This is a consistency check on synthetic data.

Software WebGL2 was slow during model rebuilds. The first live attempt saved the revised radius but exceeded the 12-second browser click timeout on the next menu. With a longer wait, both edits saved. The local and live JSON files matched byte for byte, including all elements and Civil exchange records. Both 3D views opened with a 772 × 624 drawing buffer. The live phone-sized test reached revision 7, including two reloads. The plan images matched the local test with the reference both hidden and shown. These are emulated viewport and software rendering checks. Physical handset performance remains unverified.

## Curved approaches, construction strings and independent sections · 31 December 2026

[Designer walkthrough](HIGHWAY-CORRIDORS.md#create-or-adjust-kerb-returns) · [Native road checks](../packages/bim-pack-civil/__tests__/road-junctions.test.ts) · [String solid checks](../packages/bim-pack-civil/__tests__/string-return.test.ts)

- [x] Solve tangencies on curved native approaches using actual road offsets. Include contact stations in the road and mouth meshes. Preserve parent alignment editing and ordinary straight returns.
- [x] Author an independent kerb return with two named construction strings, selectable line and circular spans, signed offsets, travel directions, end levels and profile. Save an editable solid with its own stable ID and quantities.
- [x] Taper kerb width, upstand, depth and optional footway width independently on each return. Keep the two tie sections and check for impossible tapers and insufficient radius.
- [x] Create, edit, save and reopen the native and string cases on a disposable Mill Lane R08 model in Chromium with WebGL2.
- [x] Check the connected corridor bend on Proposed with the linked R08 reference in 3D. Select the independent solid and the Mill Lane road strip on Native. Check drawing, segment copy, undo, redo and persistence in both stages.
- [x] Verify the final integrated build on the Netlify test bed, including the saved geometry and reference files.

### Mill Lane control cases

On Native, choose **Left return** for the east corner. Use a compound 30 m entry and 40 m exit with one third of the turn on the first arc. The side approach enters its R170 m arc at Ch 33.521. The solver places the ties at Dale Road Ch 1238.569 and Mill Lane Ch 46.969. The turn is 94.532° and the length is 60.496 m. A +60 mm lift keeps the two levels at −0.345 and +0.767 m. A 30% entry and 30% exit taper give target section limits at local Ch 18.149 and 42.348. The trial target is 200 mm wide, 75 mm high and 400 mm deep with a 2,100 mm footway. The opposite return stays at R6.2 m. These stress-test dimensions are synthetic.

On Proposed, select **Right return** for the same physical corner. Native labels the corners looking towards Dale Road. Proposed labels them looking away. With the same radii, split, lift and kerb dimensions, the changing side width moves the ties to Ch 1238.165 and Ch 46.621. The turn is 94.415° and the length is 60.421 m. The target runs from Ch 18.126 to 42.295. The through road still needs a straight, constant-width opening. The side tangent must cross that edge before its first bend. Connected corridors transition the kerb alone.

The independent example in the walkthrough gives entry Ch 15.065, exit Ch 8.158 and 11.966 m of kerb. The midpoint level is +0.214 m. The 20% and 30% ramps meet the target section at Ch 2.393 and 8.376. Changing target depth from 335 to 340 mm retained the same object ID after a reload.

### Test scope

The 11 focused Civil, editor and script suites passed 106 tests. Coverage includes tangency, profile levels, connected seams, closed solids, taper limits, quantities, edit history and saving. The native script example completed with no unjoined roads or junction problems. The generated reference check covered 50 files.

Chromium used software WebGL2. The Proposed run included the R08 plan and linked 3D fragment. Two local saves from separate runs in Chromium 158 matched byte for byte. Loading the full linked scene was slow under software rendering. Hardware performance and independent downstream checks remain open. Copied lines and arcs are snapshots with linear grades between vertices. They neither follow later axis edits nor cut a road opening.

### C-135 regression

The [Orchard Street fixture](../packages/bim-first-party/src/seed/showcase-road-junction.ts) exposed an edge case in the original change. Its 12 ft lane converted to 3657.6000000000004 mm. The kerb origin was stored at 3657.600 mm. The junction refused to taper because the difference was non-zero. The contact check now allows a difference up to the precision of the stored strip origins (0.001 mm) plus floating-point roundoff. It still requires a kerb with known depth on each road.

The [12 ft regression](../packages/bim-pack-civil/__tests__/road-junctions.test.ts) and all 37 other junction tests passed. A separate run of the C-135 commands produced seven junction parts, no unjoined roads and no proof findings on either drawing. Both the imperial station 1+20 and metric station 0+036.576 appeared in the sheet output. The full [C-135 suite](../packages/bim-first-party/__tests__/showcase-road-junction-c135.test.ts) also passed all five cases on the complete Showcase model.

### Test bed and remaining checks

Both branches now include [the strip precision fix](https://github.com/CJAndrew84/mutinybim/commit/370eaeb8e428a626aabb601897edd4dac6dad0a7). The [corrected deployment](https://6b368fa02ea8347152697c80--mutinybim-highways.netlify.app/?stage=native) went live at 17:23 UTC on 31 December 2026. All 42 file comparisons passed again. The 12 model and reference files remain unchanged.

Both Civil branches first received [8f479cfc0](https://github.com/CJAndrew84/mutinybim/commit/8f479cfc02934c1573ecebd741c79ba55a87996f). Netlify published [initial build 6b368c7c](https://6b368c7cc4fe7d47edd272f0--mutinybim-highways.netlify.app/?stage=native) to the existing Highways test bed. The build produced 821 files with no warnings. All 12 R08 seed and reference files retained their original hashes. The site and deployment URLs each matched the build on 21 checks covering the application, Civil code, notices, models and references.

| Live exercise | Result |
| --- | --- |
| [Native roads](https://mutinybim-highways.netlify.app/?stage=native) | Applied the 30/40 m return and a separate 6/9 m string. Restored a valid taper with Undo. Reversed an approach to check refusal. Edited the string and reloaded. Selected the saved `civil.string_return` and Mill Lane strip `r08-mill-l1` individually in 3D. |
| [Proposed](https://mutinybim-highways.netlify.app/?stage=proposed) | Reopened the 400 mm section at Ch 46.621. The authored data matched the local WebGL2 run exactly. The maximum offset difference in the derived exchange data between Chromium 131 and 158 was below 0.000001 mm. |
| JSON workspace | Used **Files → Open JSON** in a fresh browser session to open an edited R08 Native model. Both returns remained editable. All 22 elements matched the input on saving again. |

The corrected build reproduced the Native 3D picks locally. The corrected site opened and saved the 22-element example unchanged and repeated the Proposed edit and reload. An earlier attempt to reload Proposed with the full reference and software WebGL2 timed out after 120 seconds during concurrent builds. A separate live run on the corrected site completed the save, reload and 3D inspection with the linked plan and fragment, without a lost context. The downloaded JSON matched the local Chromium 158 control byte for byte. It took about 107 seconds from the recorded download to confirming the restored tie and target section on this software renderer. That run establishes functional coverage only. Test interactive frame rates and reload time on hardware before wider use.

Type-aware lint passed separately on 46 changed production source files. ESLint and targeted TypeScript diagnostics passed on the 56 changed TypeScript files. The timed kernel vocabulary check passed in isolation and all 12 fast Station 9 checks passed via `node --import tsx benchmarks/station-9/run.mts --ci`. The normal launcher could not open its local pipe. The static host lacks the optional local policy endpoints. Their 404 responses did not prevent editing or 3D selection.

The full `npm run check:changed` gate remains open. The repository-wide compiler and type-aware lint processes were killed under memory pressure. The combined run skipped 2,484 related test files. A time-limited retry on the rounding fix stopped during source guards. The dependency check reported a stale third-party inventory. This change adds no dependencies. Full CI, contributor sign-off and upstream review are separate from this test deployment.

## Initial Kerb Return Alignment Designer · 31 December 2026

[Mill Lane walkthrough](HIGHWAY-CORRIDORS.md#create-or-adjust-kerb-returns) · [Road junction script](../packages/bim-script/examples/road-junction.ts) · [Tangent geometry tests](../packages/bim-pack-civil/__tests__/kerb-return-plan.test.ts) · [Editor tests](../packages/bim-editor/__tests__/civil-kerb-session.test.tsx)

- [x] Use one Civil calculation for single and compound returns. Solve the individual entry and exit tangent distances. Rebuild cuts, strips, quantities and the side-road tie with their parents.
- [x] Pick the through edge and approach in plan. Start new native junctions and corridor connections, or reopen the current pair. Keep the existing model revision and permissions checks.
- [x] Edit each side, hold the two tie levels, specify a signed parabolic midpoint lift and set a per-return kerb depth. Keep the parent widths and upstands.
- [x] Check both Mill Lane workflows in Chromium, including new connections on disposable copies, independent corner edits, draft and model history, local reload and JSON read-back.
- [x] Open the edited native model in software WebGL2 and select a strip on Mill Lane.
- [x] Redeploy to the existing Netlify test bed and verify the live workflows.

### Geometry and coverage

The entry share splits the total turn, measured from the through road. An entry radius of 6 m over 30° followed by an exit radius of 9 m over 60° gives a length of 4π m, a 7.500 m entry setback and an 8.598076 m exit setback. Mill Lane’s 3.4 m half width and the 5 m mainline half width put the native left tangencies at Ch 1210.900 and Ch 13.598076. The corridor left tangency is at Ch 1189.100 because that convention faces the opposite direction. Both Chromium workflows matched these chainages at the displayed precision.

For a +60 mm midpoint lift and 355 mm kerb depth, the saved native edit changed only the junction and left kerb strip. The parent axes and opposite corner stayed unchanged. The following levels are rounded to the nearest millimetre after calculation. Compare the same physical corner by switching sides when moving between workflows.

| Left return as labelled in the designer | Dale Road tie | Midpoint | Mill Lane tie |
| --- | ---: | ---: | ---: |
| Native, looking towards Dale Road (east corner) | −0.197 m | −0.106 m | −0.134 m |
| Proposed, looking away from Dale Road (west corner) | −0.045 m | −0.029 m | −0.134 m |

On Native, a 145 m exit radius ran past the straight approach and was refused. A separate exercise removed the existing connection from disposable copies of both Mill Lane stages, picked the parent edges and created new returns of 7.5 m and 7.2 m. No fixture changes are needed in the published models.

The direct R08 sweep exercised 70 combinations across Proposed, Existing, Studies, Coordination and Assemblies. It checked both sides, sections, levels, closed kerb solids and parent ties. Connected corridors export the compound return and profile through the existing IFC and LandXML paths. These tests do not establish downstream design-package interoperability or conformance to a road standard.

The first version used straight native approaches and perpendicular corridor connections. The extension above adds construction strings, curved tangencies and assembly transitions. Cross-checks in another road-design package remain open.

### Kerb designer deployment and checks

Both Civil branches received [implementation 3cff65e7d](https://github.com/CJAndrew84/mutinybim/commit/3cff65e7df534a530fea6e907d9f170001284950). The existing [test bed](https://mutinybim-highways.netlify.app/?stage=native) published [build 6b367f1d](https://6b367f1d5276a12fa291be43--mutinybim-highways.netlify.app/?stage=native) at 16:13 UTC on 31 December 2026. All 12 model and reference inputs retained their hashes. Of the 821 files in the local build, 21 were compared on each URL. All 42 comparisons matched.

On [Native](https://mutinybim-highways.netlify.app/?stage=native) and [Proposed](https://mutinybim-highways.netlify.app/?stage=proposed), the live tests dragged each radius, applied a compound return, used Undo and Redo, reloaded local edits and picked the connected edges again. Both saved JSON models matched the local results. Chromium 158 with software WebGL2 rendered the native edit and selected the Mill Lane strip `r08-mill-l1` without page or shader errors. Optional policy lookups still return HTTP 404 on the static host. Physical GPU testing remains open.

All 47 tests in nine focused suites passed, as did the five Showcase C-135 cases. Targeted compiler checks passed on all 52 changed TypeScript files. Type-aware lint passed separately on the 41 changed production source files, excluding generated output. The repository guards passed 177 tests with two skipped. All 12 active Station 9 cases passed using `node --import tsx benchmarks/station-9/run.mts --ci` after the default launcher could not open its local pipe. The licence check flagged generated files in the build directory and passed in a clean checkout with 910 packages. It still reported a stale third-party inventory.

The full `npm run check:changed` gate remains open. Repository-wide type checking and type-aware lint were killed under memory pressure. A single-threaded compiler retry also ended with exit 137. The combined run skipped 2,481 related test files and the example step. The road-junction example ran separately and applied 11 edits. Rerun the full checks in CI before proposing upstream integration.

## Parabolic vertical curves and horizontal transitions · verified on the test bed

- [x] [Coordinate with upstream on #311](https://github.com/permitzip/mutinybim/issues/311#issuecomment-8257494462) and bring in the two subsequent commits through `114990788`. The narrower issue and contribution scope are still open for discussion.
- [x] Use the same clothoids and symmetric parabolas for native path queries, Civil commands and road sections.
- [x] Make the curves editable from the Civil workspace and script kit, with validation and reversible edits.
- [x] Verify Mill Lane against independent station and level calculations, reopen the model and pick a strip in 3D.
- [x] Redeploy the verified bundle to the existing test bed and repeat the browser checks.

### Curve design and verification

[Mill Lane exercise and kerb-return guide](HIGHWAY-CORRIDORS.md#edit-a-native-alignment) · [Kernel change](https://github.com/CJAndrew84/mutinybim/commit/c8c363c1e6e7bfef7a5eb43d9d9ecf812304aef1) · [Script example](../packages/bim-script/examples/road-corridor.ts)

The kernel measures line, circular arc and clothoid segments. The native editor and corridor designer share the transition solver and parabola calculation. A transition length applies to each spiral. A vertical length covers the whole parabola. The design parameters persist in the path. Strip meshes sample the resulting geometry at joints, high and low points, profile boundaries and intermediate stations. The centreline sampling target is 5 mm. This is a display and meshing tolerance.

The native generator now reads the three original PVIs on each R08 road. Both vertical profiles matched the source corridor at 25 stations per curve. Dale Road retains its 90 m curve at Ch 1200 and Mill Lane starts with its original 6 m sag. Existing local copies with sampled heights retain their grade points. Use a fresh browser profile to compare the new example.

| Synthetic Mill Lane check | Result |
| --- | --- |
| Original | Radius 170 m, plan length 76.429398 m, Mill Lane PVI at Ch 8 m and −0.200 m. |
| 8 m transitions with the same radius | Tangent to spiral Ch 29.519323, spiral to circle Ch 37.519323, circle to spiral Ch 66.332875, spiral to tangent Ch 74.332875. Independent Fresnel series length 76.426135738 m. |
| 10 m sag, end levels held | BVC Ch 3, EVC Ch 13, K 1.923 m/%, low point at Ch 7.807573 and −0.135095 m. |
| Draft protection | Refused a 40 m transition, a 19 m vertical curve and a 0.5 m mismatch at the tie. |
| Exchange | Reopened editable LandXML geometry in metres and feet. IFC tests checked both signed curvature ramps, a parabolic segment and STEP references. Independent application round-trip and non-zero IFC station origins remain to be verified. |

Local Chromium checks applied the two changes in one revision. Only `r08-mill-axis` changed among 21 elements. Draft and model Undo/Redo, reload, JSON reopening and a quantity read-back all passed. Changing the left return to 7.2 m then updated only `r08-junction`. The left and right tangencies were Ch 1210.600 and 1190.400 on Dale Road, and Ch 12.200 and 11.200 on Mill Lane. Software WebGL2 picked `r08-mill-l1` on the curved approach. The test used synthetic data.

The native PI editor requires equal transition lengths around a remaining circular arc. At this earlier milestone, new native junctions used `civil.junction`. Existing junctions have independent left and right radii. Next steps include independent comparisons of cross-sections, quantity outputs and junction geometry, physical GPU testing and agreement on the upstream issue scope.

### Deployment and checks · 31 December 2026

The existing [Netlify test bed](https://mutinybim-highways.netlify.app/?stage=native) published [build 6b367328](https://6b36732861513dcfeae13dd3--mutinybim-highways.netlify.app/?stage=native) at 15:22 UTC from [Civil change 48862dd19](https://github.com/CJAndrew84/mutinybim/commit/48862dd19cf0bbfcd0edd2ad285a7674b7024ba1). All 20 selected files on both URLs matched the local bundle. The twelve source model and reference files are unchanged. The separate generated native example now contains the original parabolas.

The live two-dimensional workflow reproduced the alignment edit, refusal checks, history, local reload, JSON reopening and independent kerb-radius change. The first 3D attempt received an HTTP 503 for the orientation controls. That file subsequently matched the tested asset on both URLs. A fresh Chromium 158 session with software WebGL2 rendered the junction, selected `r08-mill-l1` and reported no page or shader errors. Its saved model matched the local result. Optional local policy lookups still return 404 on the static host.

Across ten Civil suites, 122 of 123 tests passed on the first run. The 2 km grading case took 8.63 s under concurrent load and passed its unchanged 8 s limit on rerun. The editor (8 tests), script kit (12), IFC export (3) and Showcase C-123 (4) passed, including sheet overlap checks in metric and imperial units. The road-corridor example applied ten edits. Targeted TypeScript diagnostics and lint passed for the 42 implementation files.

The combined `npm run check:changed` run did not pass. The source guard timing test passed on rerun and all 12 active Station 9 checks passed using `node --import tsx benchmarks/station-9/run.mts --ci`. The licence check passed in an isolated checkout with the authority dependencies installed and the copied-code record refreshed. Its generated third-party inventory still differed from the tracked file. Repository-wide type checking and type-aware lint were killed under memory pressure. Rerun the combined check and the wider test suite in CI before proposing integration.

The Civil changes follow the generic path commit in a separate commit. Contribution sign-off, review and any upstream PR remain with the contributor. Hardware rendering, an interactive Showcase and MCP session, and checks against an independent road-design package remain open.

## Native horizontal and vertical editing · earlier test bed milestone

- [x] Integrate the three upstream changes since `258df0c29` through `4233ad098` and regenerate the add-on reference. The histories of the Civil fork and upstream stay connected.
- [x] Edit the original native alignment through one guarded Civil command. Keep the strip groups, profiles and junctions connected.
- [x] Share one draft across the plan, grade table, profile and Civil ribbon. Verify against known Mill Lane geometry and reopen the applied model.
- [x] Exercise the script API, test native 3D selection, deploy to the existing test bed and compare its assets with the tested bundle.

### Mill Lane test results

Follow the [native alignment exercise](HIGHWAY-CORRIDORS.md#edit-a-native-alignment). The native model stores a local path and piecewise straight grades. It uses synthetic data throughout.

| Check | Result |
| --- | --- |
| Initial geometry | Recovered three PIs including X 0 m, Y 52 m, radius 170 m. Original plan length 76.429398242 m. |
| Combined plan and profile edit | Radius 180 m, tangent start Ch 32.433951814 m, final Ch 76.420895938 m, terminal elevation 1.900 m relative to datum, outgoing grade from point 26 of +3.086169902%. The last grade point followed the new end. |
| Independent calculation | With deflection `atan2(5.28, 24)`, subtract twice the tangent distance `R × tan(deflection / 2)` from the PI leg lengths and add `R × deflection`. The result agreed with the saved path. |
| Scope | The saved JSON changed only `r08-mill-axis`. The other 20 records, all 26 preceding grade points, both road groups and the Dale Road junction at Ch 1200 were preserved. |
| Safety and recovery | A 10,000 m radius and a 0.5 m level mismatch blocked Apply. Verified cancelled navigation, draft and applied Undo/Redo, reload, backup import and quantities from the edited path. |
| 3D | After applying the change, picking the curved Mill Lane arm in Chromium 158 with software WebGL2 opened Properties for `civil.road_strip` / `r08-mill-l1`. |

### Test bed verification · 31 December 2026

At 14:52 UTC the existing [Netlify test bed](https://mutinybim-highways.netlify.app/?stage=native) received [build 6b366c14](https://6b366c14ece909b17441aa29--mutinybim-highways.netlify.app/?stage=native) from [Civil commit 5c3ac24dc](https://github.com/CJAndrew84/mutinybim/commit/5c3ac24dc6d68100522186a49f437bcf49e97213). All 20 selected files matched the local build on both URLs, including the entry script and all 13 model and reference files. The original training files were unchanged.

- Repeated the combined edit, recovery and 3D selection locally and on the test bed. Both saved models agreed. Software WebGL2 retained its context with no page or shader errors. The static host still returns 404 for optional local policy lookups.
- Passed 85 tests in seven Civil pack and editor suites, six road script checks and the road corridor example. ESLint and TypeScript diagnostics passed on the 19 changed TypeScript files. The standalone documentation check confirmed all 50 generated files were current.
- The wider `check:changed` run timed out during documentation checks after 177 guard tests passed and two were skipped. Full repository checks, interactive Showcase and MCP verification, hardware rendering and independent engineering review remain open.

### Upstream coordination

This work supports the [Civil and site roadmap, #311](https://github.com/permitzip/mutinybim/issues/311). It builds on existing native road, grading and junction work [recorded in the discussion](https://github.com/permitzip/mutinybim/issues/311#issuecomment-8175643965). Discuss native alignment editing on the parent issue and agree a separate linked issue before submitting a focused PR. The junction work in [#3596](https://github.com/permitzip/mutinybim/pull/3596) is already merged. The parent roadmap remains open. No issue assignment or upstream submission is implied.

## Native road editing · earlier test bed milestone

- [x] Integrate the 18 upstream commits between `603fc260a` and `9cd93bc96`, preserving both histories. The one conflict in the add-on reference was resolved by regenerating it. The merge includes the upstream Civil site example and sheet pile wall calculation. A second merge brings in the subsequent tools-only preflight change at `258df0c29`.
- [x] Edit native strips and junctions directly. Preserve strip and alignment identities and reject incompatible or stale changes.
- [x] Generate and reopen an isolated [Mill Lane native road exercise](HIGHWAY-CORRIDORS.md#edit-an-existing-native-road) using the pack commands. Check the 240 m and 76.429398 m axes, 170 m bend, strip materials, reports and three network stretches. The junction parts total 91.331153 m².
- [x] Verify draft, Apply, local storage, Undo, Redo and editable JSON in Chromium.
- [x] Test Proposed with its reference context and the new stage in 3D, then redeploy only to the existing Netlify test bed.

### Editing scope

The saved strips remain native elements. The editor previews the same road or junction command sent on Apply. The existing alignment, strip IDs, uses, order and materials stay in place. A stale revision or a change that would break a connected junction blocks Apply. Width, crossfall, vertical step, depth, chainage limits, names and independent return radii are editable. At this milestone the strip editor kept the axis fixed. The separate alignment controls are documented above.

All 67 tests in the four focused suites passed, including a regression check for preserving an unspecified junction depth after the approach paving changes. The suites are `civil-road-network.test.tsx`, `native-road-edit.test.ts`, `roads.test.ts` and `road-junctions.test.ts`. Changed-file ESLint and TypeScript diagnostics passed. These checks do not establish engineering accuracy for a construction design.

### Mill Lane verification on the local build and test bed

Two isolated Chromium profiles repeated the edit sequence locally and on the deployed example. Changing Dale Road’s first left lane from 5 to 5.2 m updated the preview to 1,248 m² and 592.8 m³ at 475 mm depth. At Ch 1140 m the displayed outer level was 0.403 m. Cancel preserved the draft. After Apply the saved lane rise was −130 mm. Both axes, all 21 element identities and the assigned materials were preserved. Undo, Redo and reload restored the expected widths. With the left return changed to 7.2 m and the right held at 6.2 m, the through tangencies were 1210.600 and 1190.400 m.

In the native stage, selecting the widened lane in the applied 3D view highlighted it and opened Properties for `civil.road_strip` / `r08-dale-l1`. Proposed loaded its plan and linked mesh. On Chromium 158 with software WebGL2, wheel zoom and orbit worked. Picking Mill Lane opened the properties for `civil.corridor` / `r08-mill`. This is a rendering check, with no hardware performance claim.

### Deployment and checks · 31 December 2026

[Native roads](https://mutinybim-highways.netlify.app/?stage=native) · [Proposed in 3D](https://mutinybim-highways.netlify.app/?view=3d) · [Deployment snapshot](https://6b366523042088207dfa36bc--mutinybim-highways.netlify.app/) · [Source at c20123e00](https://github.com/CJAndrew84/mutinybim/commit/c20123e0090bd436a8ea19dfb93f3c1a4a1107e1)

Netlify published the test build at 14:22 UTC. It is the same self-hostable build described in the [guide](HIGHWAY-CORRIDORS.md#build-a-browser-local-editor). The synthetic example saves in the current browser. It has no engineering approval. No upstream submission has been made.

| Check | Evidence |
| --- | --- |
| Static build | Zero build warnings. The staged output contained 821 files. All 12 original seed and reference files retained their hashes. The new native example has its own storage slot. |
| HTTPS checks | SHA-256 matched all 40 comparisons across the main and deployment URLs. Each set covers the page, entry, CSS, Civil workflow, three licence and notice files and 13 model and reference files. The new native seed hash is `d36f44e5ed61d3c14b2bc9321c18b53b5b9c7a80df02d09636f259d901885a17`. |
| Native edit | A zero width blocked Apply. After the lane edit the adjacent kerb and footway started 5.200 m and 5.350 m from the axis. The opposite lane stayed 5.000 m. The saved junction edit changed only the junction record. Save JSON and Open JSON preserved the edited lane and both radii in a new workspace. |
| Existing workflow | On both builds, moving Proposed from Ch 1200 to 1201 changed the mainline split from 120 + 120 m to 121 + 119 m. Undo restored both arms to 1200. Redo and reload restored 1201. In a separate local two-tab check, a stale write failed, recovery opened as a separate workspace and the first tab retained its saved road. The optional development policy endpoint returned 404 on the static host, which used the browser-local fallback. |
| Local IFC export | web-ifc reopened the 1,085,210-byte Proposed IFC4X3_ADD2 with two roads, nine alignments, two positioning relationships and pavement meshes of 4,704 and 8,648 triangles. This tests Proposed only. Independent native strip export and desktop round trips remain open. |
| Repository | 42 guard suites passed with 177 tests passed and two skipped. ESLint and targeted TypeScript checks passed for the 19 changed TS and TSX files. The combined `check:changed` timed out during documentation verification after 270 seconds. The separate `npm run docs:check` passed for all 50 generated files and the script examples. Full repository type checking and CI remain unverified. |

The earlier static deployment remains available for comparison at [6b365d9b](https://6b365d9b6f3c40e5791385de--mutinybim-highways.netlify.app/). The following checkpoints record earlier builds. The latest results are at the top of this page.

### Next native road work

- Verify selection and rendering on a physical GPU and on narrow screens. Exercise mixed native and corridor networks with more junctions.
- Validate the native IFC products and quantities against independent software. Check sloping and variable designs before broadening the editor to strip topology changes.
- Retain the optional generator for self-hosters. The current practice model uses constant lane widths and the original parabolic vertical curves, plus illustrative footways. Keep Proposed as the corridor and context comparison.

## Earlier road consolidation · verified on the test bed

The Civil pack owns alignment, section and junction geometry. The editor and script kit read the same applied road network. Native strips and versioned corridors retain their own editing commands and identities. No conversion or duplicate road geometry is required.

- [x] Share the station, heading and offset calculations. Check tangents, arcs, transitions and non-zero chainage.
- [x] Share the tangent return calculation. Check unequal kerb radii in both directions, mainline changes and the side-road tie.
- [x] Include both representations in one network. Check mixed crossings, overlapping IDs, stale links, navigation and read scope.
- [x] Test Proposed, IFC export, local recovery, Undo and Redo.
- [x] Refresh the existing Netlify test bed and compare it with the verified build.

### Deployment verification · 31 December 2026

The [Netlify test bed](https://mutinybim-highways.netlify.app/) published [build 6b365d9b6f3c40e5791385de](https://6b365d9b6f3c40e5791385de--mutinybim-highways.netlify.app/) at 13:50 UTC from the verified static output. The site stays a browser-local test bed for an upstream contribution. It does not require a Netlify account to self-host the same build. The previous [test build](https://6b2ea7a5c974774bdf986cb1--mutinybim-highways.netlify.app/) is kept for comparison.

- All 38 file comparisons matched SHA-256, covering 19 files on each URL. Checks covered the page, app entry, stylesheet, Civil workflow, three licence and notice files and all 12 synthetic seed and reference files. The deployed seed is unchanged. The app entry hash is `463972f815ddc2b8b2a0aa432f280e75633fe8f1bc7c9a0332cf756582a49d75`.
- Live Chromium in an isolated profile reproduced the 1200 → 1201 m edit, asymmetric returns, Undo, Redo and reload. The displayed network and downloaded applied records agreed. The mainline split changed from 120 + 120 m to 121 + 119 m. The test profile used the 2D fallback.
- The application code is at `87174b08b` with regenerated script documentation at `13d9718d1`. Subsequent roadmap updates do not change the static files. Publish only the output of the seeded static builder, as described in the [self-hosting guide](HIGHWAY-CORRIDORS.md#build-a-browser-local-editor).
- At the earlier deployment, there were 13 later upstream commits through `3594de5e1` after the tested base `603fc260a`. They include new Showcase material and reference updates. Confirm the contribution against current main and regenerate docs after integrating. No maintainer review, DCO or upstream submission is claimed.

### Static test build · `13d9718d1`

- The build completed with no warnings after lowering the bundler memory target. All 12 supplied seed files retained their hashes. The build includes five stages and the three pairs of reference plans and fragments. Only Proposed was used for the interactive junction checks.
- In Chromium, selecting Dale Road from the junction opened Ch 1200.000 m. The Mill Lane arm opened the junction controls. On a fresh Proposed model, moving the connection and changing one return wrote both roads in revision 2. Undo restored Ch 1200 m and R 6.2 m in revision 3. Redo restored Ch 1201 m and R 7.2 m in revision 4. The saved mainline openings and side-road radii were checked in each JSON file.
- The four mixed-network regression cases passed, including a colliding native id, a colliding prefixed id, refusal of incomplete read scope, duplicate claims and opposite arms. Native quantities remain separate. Crossings are a plan review aid and cannot establish clearance or design compliance.
- The two-tab conflict test preserved the first applied name, blocked the stale tab from exporting IFC and recovered its JSON under a separate workspace. An independent web-ifc read of the fresh Proposed export found IFC4X3_ADD2, two roads, nine alignments, two positioning relationships and pavement meshes of 4,704 and 8,648 triangles. EPSG:27700, the OSGB36 and Newlyn datums, E 425000, N 370000, H 100 m and scale 0.001 were retained.
- Verification used a disposable desktop Chromium profile with WebGL disabled. Optional policy endpoints returned 404 and the local fallback ran. This does not establish GPU performance, formal IFC compliance or surveyed geometry.
- `npm run docs` refreshed the generated Civil script reference. A 320-second `check:changed` run against `f92c312d2` ran 42 guard suites. Of 178 tests, 175 passed and two were skipped. The terminology scan took 2.72 seconds against its 2-second limit under load. The command timed out during the documentation recheck. A combined Jest run was killed with exit 137. The isolated rerun of all four terminology tests passed. These scoped results leave the repository-wide gate open.
- All ten checks from `road-junction-kit.test.ts` and `showcase-road-junction-c135.test.ts` passed using Node’s test runner with tsx and Jest assertions after the combined run exceeded memory. These covered kit lookup, the example, invalid inputs, the skew native junction and imperial and metric sheet proofs. This was a programmatic Showcase check. Interactive Showcase and MCP checks remain open.

### Network checkpoint · `87174b08b`

- The script kit and the Civil explorer use the same applied network. Both see native road strips, corridor axes, resolved junctions, open ends and stretches. The graph uses the full centreline for stationing and the trimmed corridor surface for crossing checks. It does not combine quantity schedules or infer a connection from a plan crossing.
- Select a stretch to inspect its midpoint or select the junction on either arm. At this earlier checkpoint the explorer could only inspect native strips. The current editor opens them through **Edit road**. Existing Civil edits use the normal draft and Apply workflow. The [guide](HIGHWAY-CORRIDORS.md#inspect-the-applied-road-network) covers the controls and the additional script read scope.
- The graph checks a saved opening and tie against a fresh connection. Stale and overlapping junctions are omitted with a reason. A junction on the opposite side can share the same mainline station. Native sheet calculations continue to read their declared native dependencies.
- The new editor tests passed for guarded navigation and a native strip group sharing an id with a Civil corridor. The original two editor suites passed nine tests. A browser run on the proposed model found two roads, one junction and three stretches. After a 1 m move and 7.2 m left return, the saved JSON and the reopened network both reflected Ch 1201 m.
- All 21 changed TypeScript files passed targeted compiler diagnostics under the package configuration and ESLint. This was a scoped check. The whole repository has a separate verification gate.

### Geometry checkpoint · `726a65646`

- Native strip and corridor paths now use the same line and circular arc sampling, tangent turns, mitres, section orientation and offsets. Both add the start chainage to a local distance. Civil retains its analytic transitions, profile curves and template rules.
- The same tangent construction gives both workflows the opening and tangent distances. Native radii face into the junction. Civil radii face away. Native roads retain skew support. A Civil connection still needs a perpendicular side road and a straight, constant-width mainline through its opening.
- On the proposed R08 seed the native plan coordinates matched all 245 Dale Road and 202 Mill Lane section centres within 0.001 mm. The 170 m radius and 76.429398 m Mill Lane end chainage were preserved. This compares implementations on synthetic data.
- Re-solving the junction preserved its Ch 1190.400–1209.600 m opening and 5 m pavement setback. Moving to Ch 1201 m and increasing the left radius from 6.2 to 7.2 m gave Ch 1190.400–1210.600 m and side tangencies at 12.2 and 11.2 m. The original plan areas were 1,978.500 and 466.512 m².
- Focused tests passed across ten alignment and road suites (112 checks), a final five-test station rerun including the CAD fixture, and three junction suites (42 checks). These runs overlap. Regression files include `shared-road-stations.test.ts`, `connected-junction.test.ts`, `junction-seams.test.ts`, `road-junctions.test.ts` and `roads.test.ts`.

## Tracking progress

| Phase | Status | Implemented and checked | Next acceptance check |
| --- | --- | --- | --- |
| 0 · Upstream | In progress | Combined the Civil feature at `7190ae702` with upstream through `114990788`. Resolved the duplicate IFC Axis context. The first browser run exposed an invalid sheet lookup on workflow tabs. The tab now uses its own sheet flag. The integrated static build opened Mill Lane with no build warnings. | Complete the whole-repository checks and interactive MCP/Showcase verification. Review the shared road boundary with maintainers. |
| 1 · Workspace | In progress | Local status tracks IndexedDB and drafts. A failed write leaves a JSON recovery route. Thirteen storage tests passed against a real model host and simulated transactions. Chromium confirmed saving after Apply, reloading, trapping a stale tab and reopening its recovery JSON separately without overwriting the first tab. | Repeat quota handling on a device, test offline startup and check mobile drawers. Check narrow layouts, physical GPU rendering and mobile picking. |
| 2 · Alignment | In progress | Native PI, radius, clothoid, PVI, parabola and chainage edits use the existing axis. Local-distance chainage accumulation keeps end snaps and sections consistent. CAD validation checks declared stations, lengths and gradients. 43 tests passed across six suites. | Compare transition curves and exact vertical curves with an independent design package. Check unequal entry and exit requirements before broadening the PI editor. |
| 3 · Corridors | In progress | Shared cross-section frames and offsets verified on Mill Lane. Native road editing uses existing strips and live section previews. | Independently check assemblies, superelevation, material area and quantities. |
| 4 · Junctions | In progress | Shared tangent calculations, asymmetric returns, tie propagation, stale edits and browser Undo/Redo tested. The designer creates and edits linked single and compound returns with individual profiles and kerb depths. | Test larger connected families and compare against an independent design package. Review whether to extend Civil beyond perpendicular connections. |
| 5 · Infrastructure | Pending review | Existing study tools are included. | Inspect networks, clearances, lighting, signals and component placement. |
| 6 · Exchange | In progress | The IFC road writer and native alignment export share the existing model-axis context. Independent web-ifc read-back confirmed the 60 m fixture and both Mill Lane meshes. The exported grid now retains EPSG:27700, OSGB36 and Newlyn for the synthetic site. | Check warning details, survey control and desktop CAD round trips. |

## Earlier verification · before the network changes

- The 20 regression suites below passed across targeted runs. The final IFC and document tab suites were rerun after adding checks for named grids and sheet indicators. Targeted ESLint passed.
- The first independent read of a browser IFC found both road meshes and all nine alignments. It also exposed a generic CRS label despite a named source grid. The writer now carries the declared name and datums for a metre grid with unit scale. It warns when a named grid is incompatible with the conversion.
- A bounded `check:changed` run passed the 42 guard suites (176 tests passed, two skipped) and timed out during documentation verification. Documentation generation completed separately. The package type-check was terminated (exit 137). A single-threaded retry scoped to changed TypeScript files timed out without a verdict. Software WebGL reported shader errors. GPU-enabled 3D, Showcase and local MCP verification remain outstanding.
- At this earlier checkpoint the Netlify test bed still served its prior build. Upstream review and the contributor’s own DCO sign-off remain open.

### Tested source · `d04068924`

The commit was fetched from the fork and matched the local source tree. Tests used a local build with the existing test bed’s synthetic seeds. The proposed model’s SHA-256 was `57145a9b63e8acc6255610cc1d51e0a6d14d251d13fdd2c14d2ac1210afce704`.

| Browser check | Outcome |
| --- | --- |
| Chromium, desktop, WebGL disabled | Opened Dale Road with Properties and the local indicator. The optional local policy service returned 404 and the host used its browser fallback. |
| Two tabs, two applied names | The first survived a reload. The stale tab reported a failed write and disallowed IFC export. The recovery JSON opened with the second name in a new workspace. The first name remained in the original workspace. |
| Download and reopen IFC4X3_ADD2 | web-ifc found two roads, nine alignments, two positioning relationships and two pavement meshes with 4,704 and 8,648 triangles. The conversion matched the source E 425000, N 370000 and H 100 m with scale 0.001. |
| Limits | No surveyed ground truth, desktop host acceptance or formal IFC certificate. Review export warnings and input bounds separately. No GPU or offline performance result. |

## January 2027

- **1–8 January** · Keep the verified seeds, review replies on #311 and check for upstream changes since `114990788`. Complete the full type check in a clean checkout and repeat the Mill Lane edit, recovery and 3D checks on a physical GPU.
- **9–15 January** · Repeat storage recovery on devices and verify interactive Showcase and MCP. Review larger road networks and cross-package editing limits.
- **16–22 January** · Separate patches by dependency, record exact evidence and confirm contribution rights and DCO.
- **23–31 January** · Review a first contribution with the author. Submit only with approval and track maintainer feedback.

Keep this page updated alongside changes. Record what actually ran, the data used, remaining limitations and the next acceptance check. Update the status only when the evidence supports it.

## Repeat the Mill Lane checks

### Native road and junction

1. Open [Native roads](https://mutinybim-highways.netlify.app/?stage=native) in a fresh browser profile. Follow [Edit an existing native road](HIGHWAY-CORRIDORS.md#edit-an-existing-native-road).
2. Before Apply, try a zero lane width, then restore 5.2 m. Attempt to switch to the junction and cancel. Confirm the draft is still present. After Apply, use Undo and Redo and reload.
3. Open **3D** and pick the widened left lane. Properties should identify `civil.road_strip` / `r08-dale-l1`. Return to Civil, edit the left radius and apply. Open a saved JSON in a new workspace and check both return radii.

### Proposed recovery and IFC

Use a disposable browser profile with no access to real projects. Build from the repository root with `node --import tsx scripts/build-civil-static.ts /path/to/seed-folder` and serve `dist/civil-static` as a site root on loopback. The seed folder must contain the synthetic model, stages, reference manifest, plans and fragments. Without a seed the builder opens an empty project.

1. Open Proposed in two tabs before editing. Confirm the Civil tab, Dale Road, Properties and the local model indicator. Open Files and confirm the synthetic-data warning.
2. Export the original IFC. Reopen it in an independent reader. Check both roads, nine alignments, two positioning links and two non-empty pavement meshes. Inspect the declared projection, conversion scale and origin against the source site. Linked context is excluded.
3. In tab A rename Dale Road and press Enter. Check **Draft**, apply, wait for **Saved locally**, reload and check the name. Download **Save JSON** and inspect its revision.
4. In tab B apply a different name without refreshing. Expect **Save failed** and disabled IFC export. Download the recovery JSON. It should contain tab B’s applied name. Tab A must retain its name after a reload.
5. Open the recovery JSON with **Files → Open JSON** in tab A. Confirm the recovered name in a separate workspace. A recovery file only contains the applied model. It does not recover text still being edited or the branch history.

### Repeat the network and history checks

1. In a new profile expand **Civil → Road network**. Select the Dale Road junction, check **Chainage (m)** equals 1200 and select the Mill Lane junction.
2. Set **Mainline Ch. (m)** to 1201 and **Left radius (m)** to 7.2. Keep **Right radius (m)** at 6.2. The applied network should still say 1200 until **Apply**.
3. Check the refreshed stretches split at 1201. The saved opening in mm should be 1190400–1210600 and the new Mill Lane start should be 1000 mm east. Undo the applied change and check 1190400–1209600. Redo and reload. Check the station is still 1201.
4. With a draft open, select another applied stretch. Cancel and confirm that the unsaved draft survives. Inspect a native strip with the same group id in the editor fixture. Editing its inspection chainage must leave the corridor draft intact.

### Regression suites

- **Native editing** · Run `npm test -- --runInBand --runTestsByPath packages/bim-editor/__tests__/civil-road-network.test.tsx packages/bim-pack-civil/__tests__/native-road-edit.test.ts packages/bim-pack-civil/__tests__/roads.test.ts packages/bim-pack-civil/__tests__/road-junctions.test.ts`.

Run Jest with `--runInBand --runTestsByPath` against the relevant tests below. Paths are relative to each package’s `__tests__` directory.

- **bim-editor** · `civil-road-network.test.tsx`, `civil-local-store.test.ts`, `edit-access.test.ts`, `document-tabs-ui.test.tsx`, `civil-native-panels.test.tsx`, `civil-workspace.test.tsx`, `civil-native-tools.test.tsx`.
- **bim-pack-civil** · `mixed-road-network.test.ts`, `shared-road-stations.test.ts`, `junction-seams.test.ts`, `road-junctions.test.ts`, `roads.test.ts`, `alignment-design.test.ts`, `civil-exchange.test.ts`, `horizontal-design.test.ts`, `vertical-design.test.ts`, `corridor-geometry.test.ts`, `project-landxml.test.ts`, `connected-junction.test.ts`, `c5v-pack.test.ts`.
- **bim-ifc** · `road-alignment-export.test.ts`, `civil-corridor-export.test.ts`, `civil-road-export.test.ts`, `alignment-kinds.test.ts`, `alignment-boundaries.test.ts`, `site-safety-zones-ifc.test.ts`.

## Design options and scenarios · 1 January 2027

Both Civil branches were reviewed at `78e891828881462e0755280089ecb9b1872bbada`.
The native stack already has branch/saved-version isolation, exact-plan option
evidence, catalog and selection adapters, ordered variants, visual branch
comparison, and a thermal option comparison/scripting API. See
[Natively reviewing options](NATIVE-DESIGN-OPTIONS.md) and
[ordered variants](ORDERED-SAVED-VARIANTS.md). Do not introduce a separate
authoritative model/history store.

The standalone Civil test bed adds **Options** to the model toolbar, using
native branch histories. Save Main, use the Branch picker to fork from that
revision, save named option versions, select a frozen Main version and enter
an option-set name for each selected saved option. Compare individual options,
preview a conservative combination, save its selection in browser-local storage,
or export a decision record. Main is not modified. A native merge review remains
necessary to make a preferred branch part of Main.

| Phase | Status / delivered | Remaining gates |
| --- | --- | --- |
| 1 Core | Shared kernel preview with pinned base/branch checks, distinct option sets, bounded changes, overlap refusal and native landing validation in memory only. | Hosted permissions, persistent project-wide catalog and revision/merge policy. |
| 2 Manager | Local Civil test-bed dialog; native branch switching and named versions; retained local selections. | Shared editor host integration, primary/archive option metadata, collaboration, concurrent catalog edits. |
| 3 Dependencies | Option isolation uses normal Civil commands. Mill Lane R08 left junction radius 6.2 → 7.2 m regenerated Dale Road and Mill Lane on the option alone. | Verify dependent systems across combined scenarios including live drainage, external target strings and multi-pack regeneration; no cross-discipline coordination guarantee. |
| 4 Visualisation | Same-origin side-by-side corridor envelopes and overlay; existing native branch comparison available for 3D. | Dedicated simultaneous full-geometry 3D views and linked IFC comparisons. |
| 5 Scenarios | Select one saved alternative per named set; combined detached preview for nonoverlapping record edits; refuse connection/settings changes or overlapping records. | Conflict-aware full combinations, multi-scenario appraisal and host persistence. |
| 6 Appraisal | Measured corridor length, pavement plan area/volume, geometry findings, drainage currency and record counts. AlignFinder Geometry and Estimate JSON import for concept candidate evidence. | Ground/earthworks, hydraulics, clashes, standard compliance, full model quantities, independently sourced cost/carbon rates; no invented values. |
| 7 Deliverables | Exact pinned options and detached preview use the existing IFC writer; review JSON exports exact selected pins. | Option-specific sheet/schedule publishing, independent IFC round trips and controlled delivery. |
| 8 CDE | Review JSON explicitly marked preview only, rationale retained separately from model approval. | MutinyCDE authenticated integration, workflow, programme linkage and immutable approvals. |

AlignFinder v0.11.3.7 current public application was inspected. Its bounded
heading-aware A* route search, exclusion/weighting, terrain provenance,
mandatory nodes, crossing optimisation, geometry checks, earthworks and
catalogue estimate workspaces inform the next phases. Geometry JSON uses
longitude/latitude and concept formation elevation in an approximate local
projection. Do not silently convert it to the site's engineering CRS or treat
it as survey data. Estimate JSON is partial direct cost and material carbon,
not a verified project estimate. Imported evidence is kept in the dialog and
never modifies the live model. Route generation and validated CRS transfer are
subsequent integration gates.

### Mill Lane R08 focused evidence

Disposable synthetic Proposed seed, revision 1, with two corridor records.
Main and untouched branch retained radius 6.2 m, while option revision 2 used
7.2 m. A separate drainage study branch added an independent concept catchment
record. The combined preview contained both changes while Main remained
unchanged. No storm hydraulic assessment was present, so no hydraulic claim.

| Metric | Main | Road option / combined |
| --- | ---: | ---: |
| Alignment length (m) | 316.429 | 316.429 |
| Corridor plan area (m²) | 2445.012 | 2447.885 |
| Pavement volume (m³) | 1161.381 | 1162.745 |

Four IFC4.3 serializations (Main, edited road, untouched control, combined)
were generated and parsed without dangling STEP references or exporter
warnings. Branch identity changes the IFC bytes, so byte differences alone
are not evidence of geometry changes. Compare measured corridor geometry and
independent reader evidence separately. This is synthetic concept data, not
a production engineering or programme approval.

The first focused Jest run passed 17 tests in four suites (scenario kernel,
AlignFinder geometry import, corridor dependencies, IFC cache isolation).
Full package typecheck was terminated by the environment (exit 137).
Hosted multi-user authorization, full script discovery, Showcase and local MCP
round-trip, and physical GPU 3D remain required before full feature release.

Reproduce with `node --import tsx scripts/check-mill-lane-scenario.ts /path/to/model.json /path/to/disposable-output`.
The IFC point-list/triangulated-face-set entity signatures matched exactly for
Main and unchanged control and differed for the radius edit; the edited and
combined scenario mesh signatures matched. This comparison excludes IFC
metadata; it is not a desktop application acceptance test.

### AlignFinder native concept route study — follow-up (1 January 2027)

Native route optioneering now uses the Civil pack's actual terrain records in the local
model frame (mm), rather than inferring an engineering CRS from geographical data.
The AlignFinder-inspired port uses a bounded 16-heading A* search, terrain and
turn penalties, weighted constraint rectangles, hard exclusions expanded for road
width, mandatory nodes, and diversity penalties for alternative searches. It screens
terrain coverage on the centreline and width, then fits native circular geometry
and a grade-limited terminal profile with the Civil corridor engine. It refuses
unfitted geometry, missing terrain, infeasible endpoint grade or missed mandatory
nodes. A chosen fitted candidate is committed through the normal corridor command
on a new branch from the selected saved Main revision; Main is untouched.

| Follow-up priority | Delivered | Outstanding |
| --- | --- | --- |
| Native route search | Three weight profiles, constraints, mandatory nodes, model TIN and route plan | Full AlignFinder parity: strategic national datasets, crossing optimisation, advanced vertical fitting, GIS and CRS transfer |
| Native geometry | Native alignment/profile/corridor saved in an isolated version | Detailed assemblies, junction tie-ins, structures and drainage redesign |
| Application-wide manager | Shared kernel scenario preview and pack read, Civil static manager plus existing native branch tools | Hosted shared manager integration across discipline workspaces, Showcase and live MCP discovery |
| Synchronized 3D | Up to four native corridor surface meshes with common camera/scale and elevation | Full federated discipline geometry, IFC context, GPU acceptance |
| Appraisal | Sampled formation cut/fill, utility clearance screen, configured criteria coverage, explicit pavement cost and carbon rate/source | Complete earthworks, full clashes, hydraulic/regulatory appraisal, independent quantities and programme costs |
| Preferred options and CDE | Local preferred selection/rationale, versioned WIP review JSON, native IFC delivery | Authenticated CDE ingestion, programme links, durable approval and publishing authority |

R08 synthetic Proposed revision 1, -95/-50 to 95/-50 m, masked rectangle
(-15,-55) to (15,-45) m, 5 m grid, 5 m radius, 6% gradient, 6 m width,
350 mm formation depth. Three fitted routes: Balanced 194.636 m, cut 347.235
m³/fill 209.555 m³; Terrain priority 196.912 m, cut 287.623 m³/fill 186.897 m³;
Constraint avoidance 198.751 m, cut 332.157 m³/fill 218.703 m³. Formation-only
sampled volumes exclude batters, structures, overlap union and shrink/swell.
The first search refused all three fits with insufficient footprint coverage;
the corrected width-aware search found feasible concept routes. One native
corridor was committed on a disposable option branch; the model's Main
canonical snapshot was unchanged, and base/option IFC STEP read-back had no
dangling references and no writer warnings. The IFC route product name and mesh
signature were verified. This is not a surveyed alignment or engineering release.

Reproduce: `node --import tsx scripts/check-mill-lane-route.ts /path/to/model.json`.
The pack read is `civil.route_options` and kit wrapper is `civil.routeOptions`.
No new MCP tool is introduced. WIP deliverables must be uploaded into the
authenticated MutinyCDE project; its existing API requires same-origin
authenticated requests, which the public single-user test bed cannot provide.

### Release gate follow-up — constrained profiles and controlled transfer (1 January 2027)

| Gate | Implemented and checked in this iteration | Still outstanding |
| --- | --- | --- |
| AlignFinder parity | Native PVI optimisation with terrain departure, terminal levels, grade limits, vertical parabolas and bounded over/under crossing selection; independent three-control local geometry transfer of actual AlignFinder Geometry JSON; launch full existing AlignFinder workspace for strategic research | Native national GIS/AGS/catalogue/strategic multi-section engines, full terminal bearing/transition optimisation, geodetic CRS transformations and complete source parity; external workspace is not a native port |
| Detailed design | Native corridor creation, frozen versions, exact registered scenario preview; crossing clearances audited at sampled sections | Automated junction tie-in, drainage hydraulic redesign, dimensioned bridges/culverts and detailed assemblies |
| Hosted scenarios | Generic authenticated-reader exact-head adapter uses existing registered-version and branch-list protocol; missing or wrong readers refused in local R08 protocol test | Hosted UI and historical full-state readers, deployed multi-user/revocation acceptance and durable scenario catalogues |
| 3D comparison | Existing native model solid registry, common origin/camera and bounded displayed/total solids count | Linked IFC federation in snapshot panels, physical GPU and interactive acceptance |
| Appraisal | Grade/clearance screening, formation cut/fill, user-sourced cut/fill and carbon rates and indicative workdays alongside pavement subtotals | Detailed batters/overlap/haulage, all discipline clashes, regulatory and hydraulic verification and critical-path programme |
| CDE | Review schema v3 includes unverified project/activity references, exact saved pins, WIP appraisal and rationale | Authentication and server-side validation/ingestion in MutinyCDE, durable approval and programme-object links. Static test bed must not mint credentials or approve designs. |

R08 synthetic proposed seed revision 1, the previous 5 m search grid, radius and
width, with 15 m PVI spacing, 8 m vertical curves and 8 m departure envelope.
Balanced 194.636 m / cut 89.596 m³ / fill 41.478 m³; terrain priority 196.912 m /
cut 83.567 m³ / fill 37.392 m³; constraint avoidance 198.751 m / cut 88.336 m³ /
fill 41.461 m³. Synthetic utility footprint at level zero, 250 mm required clearance:
all three selected under with 368.641 to 370 mm sampled clearance. These are
screening assumptions, not utility verification or a designed structure.
Synthetic geographic transfer measured 55.000 m, independent check 0.312 mm;
corrupted third control and strategic source refused. Native model solid registry
count changed 72 to 73; linked IFC fragments are not counted. Main canonical
snapshot unchanged, one native branch corridor added, both IFC4.3 writes parsed
with zero dangling STEP references and writer warnings, geometry signatures
different. The authorized exact-head protocol reader preview succeeded and
missing/wrong readers were refused. Local Chromium was unavailable (wrapper
without executable), so browser/GPU acceptance remains open. The package-level
guard/test run has no passing result yet. Reproduce:
`node --import tsx scripts/check-mill-lane-route.ts /path/to/synthetic-model.json`.

The detached preview now explicitly evaluates schema features supported by its
installed reader; it does not override a server's write permissions or commit.

### AlignFinder source consolidation — 1 January 2027

The existing owner's deployed AlignFinder 0.11.3.7 source is now packaged
inside Civil. See [consolidation architecture and source provenance](ALIGNFINDER-CONSOLIDATION.md).
The original routing and ten engineering/appraisal modules are canonical
shared code; native model terrain uses shared weighted search and native
parametric corridor fitting. The complete specialist UI and browser worker
are built from the same source, with a controlled direct candidate handoff
rather than a link to the standalone website.

| Scope | Status |
| --- | --- |
| Shared engine and original three weighted variants | Implemented; R08 local terrain regression |
| Full specialist UI, national/strategic routing, ground/AGS and cost/catalogue | Packaged with original modules; external provider and interactive acceptance outstanding |
| Coordinate-validated local concept promotion to native options | Implemented; exact native model and independent IFC checks; not a full geographic-to-parametric conversion |
| Source governance | One shared engine in both Civil branches; original standalone deployment untouched |
| Enterprise scenario/CDE and engineering verification | Previous outstanding gates remain open |

The original source is preserved without private provider datasets or tokens.
The R08 run is reproducible with
`node --import tsx scripts/check-mill-lane-route.ts /path/to/synthetic-model.json`.

R08 shared-source result: specialist solver and actual browser-worker scripts
produced identical serialized results for all three feasible concept options
(194.587, 213.128, 218.334 m). The native width-aware and parametric fitter
produced Balanced 194.636 m (89.596 m³ cut / 41.478 m³ fill),
Environment-led 201.264 m (89.797 / 43.286 m³) and Geometry-led 194.552 m
(87.846 / 41.543 m³). All three fitted. Synthetic utility clearance checks
passed (368.595–370 mm against 250 mm screening demand); the independent
transfer check was 0.312 mm. These are synthetic/formation-only assumptions.

### AlignFinder benchmark study library — 1 January 2027

Civil's Options dialog exposes the original AlignFinder Chesterfield–Staveley
bypass and illustrative Birmingham–Leeds HS2 benchmark as named geographic
studies. Their exact endpoints, mandatory nodes, terminal tie-in settings,
local/high-speed presets, grid and scale settings are shared by the Civil
launcher and the original specialist workbench. Existing provider defaults
remain unchanged, with no automatic fetch or run. They do not overwrite
Mill Lane R08 or imply a surveyed model. HS2 remains strategic screening
with section refinement; a rail result (including a refined local section)
cannot be silently promoted into a native road corridor. Export rail
concept evidence for review until native railway transfer is supported.

`node scripts/check-alignfinder-benchmarks.mjs` checks the source benchmark
coordinates, browser launch and the shared solver on explicitly synthetic
flat terrain. Live provider datasets and official route verification
remain outside this test.

Synthetic flat-terrain QA produced three Chesterfield–Staveley candidates
(5,280 / 5,166 / 5,240 m, zero unfitted bends, both terminal tie-ins retained).
The strategic HS2 study returned three screening candidates (151,877 /
151,988 / 153,812 m; one, one and three unfitted bends respectively).
All passed the synthetic grade screen; the unresolved strategic bends are
explicitly retained rather than reported as engineering-compliant. These
are regression fixtures, not actual proposed routes or terrain results.

### Design Options discoverability — 1 January 2027

The Civil workspace now supplies a labelled **Design options** primary action
in the project bar, outside the mobile overflow menu. The classic presentation
also renders the primary action alongside the open documents. Other project
actions retain their existing overflow behavior; model edit and persistence
locks are unchanged. Exit focus mode if intentionally hiding workspace chrome.

### Design Options opening regression — 1 January 2027

Fixed a missing typed benchmark-request input on the Route Options component.
Opening the dialog previously threw a ReferenceError, unmounting the editor.
The actual Design Options dialog now has an isolated error boundary and retry
control so a future panel error does not blank the model workspace. A new
component integration regression clicks the real dialog, both named studies,
closes and reopens the dialog, checks the Main snapshot remains unchanged, and
tests isolation and retry after a deliberate panel fault.

### Native geographic route options — 1 January 2027

The primary Civil Design Options workflow no longer embeds the AlignFinder application.
It now hosts a native React study selector, geographic results, plan and Three.js
terrain comparison, candidate visibility, touch-sized camera controls, evidence
export and direct scenario evidence / checked local-road transfer. The original
shared optioneering engine still runs in a same-origin background worker; the
specialist legacy UI is available only as a separate link.

Both original benchmark extents have reproducible, date-labelled geographic
snapshots: AWS Open Data Terrarium elevation tiles (tile identifiers in each
snapshot) and ESA WorldCover 2021 v200 N51W003 (CC BY 4.0). Local cells sample
native land cover; the strategic grid uses sampled overview pixels and a 25%
classification threshold. Development is weighted by default and can be excluded
explicitly; exclusion may block terminal approaches. No synthetic fallback.
Sources are approximate and not surveyed engineering control. No mapped
individual buildings, crossings, protected areas, flood risk, geotechnical data
or definitive environmental/standards compliance are implied.

| Benchmark | Real grid | Candidate lengths | Qualification |
| --- | --- | --- | --- |
| Chesterfield–Staveley | 19,965 cells; elevations 45.43–201.02 m | 5.549 / 5.471 / 5.494 km | All three grade screens feasible; no unfitted horizontal bends; check remaining vertical findings and independent controls before any native road transfer. |
| HS2 Birmingham–Leeds | 47,498 cells; elevations 4–632 m | 162.402 / 159.365 / 164.200 km | Illustrative strategic corridor only; environment-led candidate has two unfitted bends. No official alignment or railway feasibility assertion. |

Remaining native consolidation: editable geographic extent and live GIS provider
configuration; mapped crossings/national constraints and full AGS, structure,
cost/carbon, catalogue and strategic section refinement controls; geodetic CRS
and surveyed datum; native rail corridor promotion and mainstream 3D viewer
integration. Mobile hardware/WebGL, touch performance and full model/IFC
regeneration require separate end-to-end verification. The geographically
referenced studies must not be inserted into Mill Lane's unrelated local CRS.

Live browser QA exposed unavailable WebGL: the geographic comparison now includes
a bounded CPU-projected 3D terrain mesh, with working orbit/elevation/zoom and route
visibility rather than a blank canvas. The browser's Chesterfield output also
reported one unresolved vertical finding for each alternative: none can be
promoted without further refinement. No device-specific mobile certification.

### Open geographic options in native Civil — 1 January 2027

"Add comparison evidence" is evidence-only. "Open selected options in Civil
workspace" now creates a separate locally stored concept project with native
approximate existing DEM terrain, original geographic evidence and one isolated
saved native alignment branch per selected candidate. Main remains terrain-only.
The active workspace is not modified. Native centreline plan and vertical
profile use the original solver stations (coincident points deduplicated; long
routes split at native command limits with continuous chainage). Strategic
rail and unresolved road options remain editable concept alignments, not
engineered corridor solids or approved railway geometry. Geography uses the
study's approximate local projection, not surveyed OSGB or engineering datum.
Native scenario plans and metrics now report native centreline lengths separately
from corridor lengths. Main 3D shows terrain, not yet concept centreline solids.

Real-data test `node --import tsx scripts/check-geographic-workspace.ts` created
and reopened all six branches: Chesterfield 2/1/1 native alignment parts,
HS2 9/9/5 parts; native terrain was present in each option.


### Native concept comparison view — 1 January 2027

Opening multiple geographic options creates an additional all-alternatives
comparison branch, opening directly in the native 3D workspace, while Main
retains terrain only and each saved individual branch remains isolated. The
combined branch is not offered as a scenario choice. The native viewer draws
coloured view-only alignment traces directly from branch plan/profile geometry;
on WebGL failure the native model-derived software projection displays the
terrain and coloured alternatives with rotate, tilt and zoom controls. No
physical corridor quantities, clash bodies or IFC solids are fabricated.
The comparison is a snapshot of the selected concepts, not an automatic merge
of subsequent edits to the independent branches.

### Live geographic corridor federation and context — 1 January 2027

- Geographic transfer now creates native editable `civil.save_corridor` records
  in mutually exclusive option branches. The comparison branch is a read-only
  marker; the viewer reads current branch heads on edit/record notifications
  and renders their actual mesh bodies. The comparison is not an IFC export or
  an editable/mergeable alternative. Individual branches retain their own
  editable cross sections, plan, profile and IFC facility classification.
- Concept road assumption: 12 m formation, 450 mm depth and 2.5% crossfall.
  Strategic rail assumption: 15 m double-track formation, 600 mm depth and
  illustrative track-bed/cess cross section. Rail facility exports as
  `IfcRailway`, not `IfcRoad`. This is a formation only: no physical rails,
  sleepers, cant, turnouts, bridge/tunnel design or verified endpoints. Original
  AlignFinder evidence is retained; the native loft resamples at approximately
  10 m road / 50 m rail, splits at native part limits, and retains endpoints.
  Remaining geometric and environmental issues are not approved or silently
  resolved. Corridor parts are independently editable; shared junction
  continuity after arbitrary edits is not yet enforced.
- Native 3D heatmap defaults to real ESA WorldCover and Terrarium snapshot data.
  Toggle/inspect open land, agriculture, woodland, built-up, water, environmental,
  residential, industrial, commercial, roads, rail and utilities. Detailed
  categories are explicitly "not mapped" until mapped vector evidence exists;
  no classification of buildings or buried utilities is inferred from imagery.
  "Load mapped context" calls the existing bounded AlignFinder Overture reader;
  "Import GIS GeoJSON" accepts WGS84 classified feature collections (including
  utility and national environmental constraints). Overlapping category masks
  and source provenance are retained locally. The heatmap and approximate
  centreline exposure are display/screening tools; imported masks do not yet
  reroute the generated alternatives automatically.
- Real-data command test `node --import tsx scripts/check-geographic-workspace.ts`:
  Chesterfield 2 corridor parts per option (6 native meshes), HS2 13 parts per
  option (39 native meshes). All branch heads reopened, facilities classified,
  endpoints preserved, +1 m profile edit reflected immediately in comparison,
  sibling revision unchanged, and no duplicated corridors in the comparison.
  Classification test verifies overlapping utility/industrial categories using
  explicit synthetic test features, separate from actual WorldCover. Complete
  mapped-vector availability, physical mobile GPU/touch performance, geodetic
  accuracy and production construction/structure/track release gates remain open.

### Native environmental optioneering inputs — 1 January 2027

AlignFinder's original workflow was traced from `app.js`, `land.js`, the
shared route engine and crossing model: acquire context before searching,
rasterize overlapping constraints, apply penalties/exclusions, solve, assess
crossings and review a longitudinal section. The Civil dialog now follows
that order without embedding the standalone app.

- Local roads default to Overture vector mapping + cached WorldCover; long
  strategic rail studies default to the coarser cached raster. A GIS import
  can supplement either. Failed vector acquisition is not silently replaced
  with synthetic context; explicitly select the raster workflow instead.
- Each of the 13 context classes has a relative routing multiplier (1–100)
  and hard exclusion. The strongest overlapping penalty wins. The effective
  shared engine grid is used by horizontal routing and geometric safety
  checks; excluded controls are refused. This is grid screening, not a
  statutory constraint clearance or engineering CRS.
- Plan displays the mapped grid, exclusions, existing mapped infrastructure
  lines and candidate crossings. Comparative tables report category exposure
  (overlap allowed), weighted distance, grade, cut/fill width proxies and the
  shared ground/formation profile. Local mapped road/rail/water features feed
  the original crossing edge penalty and vertical interface assessment.
- Mapped masks and generation rule settings are carried to the new native
  project; the 3D comparison distinguishes generation exclusions from later
  review-only context. Original crossing findings are retained in concept
  evidence; later branch edits are not silently re-optimised. Creating a new
  study is required to generate alternatives with altered context.
- Strategic vector downloads and exact HS2 crossing assessment are not
  represented as verified; refine the strategic corridor locally. Building
  clearance buffers, complete utility/ground coverage, detailed bridges,
  tunnels, land take and costs remain separate release gates. The map is
  a classified data view, not a satellite or licensed basemap.

### Geographic street context and workflow isolation
- Native geographic option preparation and live comparison offer an explicit **Street map (OSM)** view, with fit, pan, zoom, independently adjustable classification opacity, and georeferenced option centrelines. Tiles are fetched directly by the viewer on demand, only for the displayed viewport, with attribution. The cached classified plan and 3D remain available without street tiles.
- The raster background is visual evidence only; the weighted vector / WorldCover constraint grid continues to drive the search. No building completeness, surveyed accuracy, utility coverage, or offline rights are implied.
- The concept review overlay is confined to the 3D document, and is removed when the Civil workflow is active. The live comparison branch is read-only; choose an individual option for design amendments.
- Remaining: device/browser activation verification and licensed production-grade basemap provision; independent survey/constraint coverage and engineering validation.

### Upstream integration and OSM building review, 1 January 2027

The integration target is permitzip/mutinybim at `2f99c8fa`. The merge retains Civil
documents and draft state alongside upstream PDF drag-and-drop, scan references,
branch reconciliation and branch selection. The upstream release remains independently
available on the fork's main branch.

### Regional OSM import and route review

**Design options** defaults to the regional OpenStreetMap extract with the
existing terrain and WorldCover data. Use **Import OSM / GIS** before generation
to add one or more local files. The same features supply screening weights,
exclusions and exposure metrics. The local bypass also uses mapped transport
and water crossing geometry. HS2 screening is strategic at 500 m resolution.
OSM raster tiles remain optional visual context only.

- Open either example and select **Load existing environment** to inspect
  the layers before generation. Tagged buildings, land use, water, environmental
  features, roads, rail and mapped utilities contribute to the heatmap.
- Select **Generate geographic options**, then transfer the selected routes
  into Civil. Imported footprints follow the study into browser storage.
  **Context layers & evidence** also accepts additional review files in Civil.
  Review changes do not rewrite design geometry, IFC or original route scores.
- In **Building sources**, use **Follow option**, chainage, radius and
  **View section** to inspect the selected alignment. **Street map (OSM)**
  also lets you pan to **View section at centre**. The requested area uses
  the published OSM extracts. No live Overpass service is required for these.
- **Load nearby buildings** requests the chosen point and radius from
  Overpass. Select 250 m to 3 km. Live queries stop at 12,000 source objects,
  24 MiB or a 36 second timeout. Failed requests retain the previous layer.
  Keep existing buildings is enabled by default. Repeated OSM IDs merge.
  A further live request or building-only file is temporary review context.
- Supported input includes OSM XML, JSON, Overpass geometry, clipped OSM
  PBF snapshots (raw or zlib), WGS84 GeoJSON and gzip-compressed text.
  Use complete ways and relation members. The file limit is 64 MiB, also
  enforced on expansion. A batch can include 24 files totalling 128 MiB
  with at most 150,000 distinct features. Use smaller extracts on phones.
  Country files, change files, history and unsupported codecs are excluded.
- The regional bypass data contains 14,907 buildings and 9,544 context
  features. The rail screening grid counts 2,628,392 buildings. The 125
  indexed rail files cover 204,104 distinct building features along the axis
  and default options. **View section** requests nearby files as needed.
  The loaded 3D layer has a 75,000-building limit. Drawing budgets of 90,000
  triangles on WebGL and 24,000 on software keep local inspection practical.
  Use a smaller radius for a denser area. The controls distinguish loaded
  buildings from those currently drawn.
- Heights use OSM tags, 3 m per recorded level or an assumed 6 m. Supported
  rectangular footprints with explicit roof shape and rise can show gabled,
  hipped and pyramidal roofs. Building bases follow displayed ground. The
  geometry is illustrative. Missing data offers no assurance of clearance.

See [OSM coverage and sources](../packages/bim-editor/demo/civil-static/geographic-data/OSM-COVERAGE.md)
and the [mobile regression](../scripts/check-osm-civil-mobile.py). Remaining
checks include physical handset performance, independently verified heights,
asset records and survey control. Additional areas can require a live request
or a separate local extract.
