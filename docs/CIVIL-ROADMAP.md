# Civil contribution roadmap

31 December 2026 · Integration branch · [Highways guide](HIGHWAY-CORRIDORS.md)

The development target is native MutinyBIM. The static build is a browser-local test bed. Mill Lane R08 is synthetic training data. No engineering approval is implied.

## Native road consolidation · in progress

The Civil pack owns alignment, section and junction geometry. The editor and script kit should read the same applied road network. Native strips and versioned corridors retain their own editing commands and identities. No conversion or duplicate road geometry is required.

- [x] Share the station, heading and offset calculations. Check tangents, arcs, transitions and non-zero chainage.
- [x] Share the tangent return calculation. Check unequal kerb radii in both directions, mainline changes and the side-road tie.
- [x] Include both representations in one network. Check mixed crossings, overlapping IDs, stale links, navigation and read scope.
- [ ] Test with the proposed Mill Lane R08 model, verify export and local recovery, then refresh the existing Netlify test bed.

### Network checkpoint

- The script kit and the Civil explorer use the same applied network. Both see native road strips, corridor axes, resolved junctions, open ends and stretches. The graph uses the full centreline for stationing and the trimmed corridor surface for crossing checks. It does not combine quantity schedules or infer a connection from a plan crossing.
- Select a stretch to inspect its midpoint or select the junction on either arm. Native strips are read-only in the explorer. Existing Civil edits use the normal draft and Apply workflow. The [guide](HIGHWAY-CORRIDORS.md#inspect-the-applied-road-network) covers the controls and the additional script read scope.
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
| 0 · Upstream | In progress | Combined the Civil feature at `7190ae702` with upstream through `603fc260a`. Resolved the duplicate IFC Axis context. The first browser run exposed an invalid sheet lookup on workflow tabs. The tab now uses its own sheet flag. The integrated static build opened Mill Lane with no build warnings. | Finish the full changed-file check, type-check and live MCP/Showcase verification. Reconcile overlapping road commands with maintainers. |
| 1 · Workspace | In progress | Local status tracks IndexedDB and drafts. A failed write leaves a JSON recovery route. Thirteen storage tests passed against a real model host and simulated transactions. Chromium confirmed saving after Apply, reloading, trapping a stale tab and reopening its recovery JSON separately without overwriting the first tab. | Repeat quota handling on a device, test offline startup and check mobile drawers. Inspect narrow layouts and GPU 3D. |
| 2 · Alignment | In progress | Local-distance chainage accumulation keeps end snaps and sections consistent. CAD validation checks declared stations, lengths and gradients. 43 tests passed across six suites. | Compare independent reference geometry for transition curves and vertical profiles. |
| 3 · Corridors | In progress | Shared cross-section frames and offsets verified on Mill Lane. | Independently check assemblies, superelevation, material area and quantities. |
| 4 · Junctions | In progress | Shared tangent calculations, asymmetric returns, tie propagation and stale edits tested. | Check the browser, undo and mixed native/corridor topology. |
| 5 · Infrastructure | Pending review | Existing study tools are included. | Inspect networks, clearances, lighting, signals and component placement. |
| 6 · Exchange | In progress | The IFC road writer and native alignment export share the existing model-axis context. Independent web-ifc read-back confirmed the 60 m fixture and both Mill Lane meshes. The exported grid now retains EPSG:27700, OSGB36 and Newlyn for the synthetic site. | Check warning details, survey control and desktop CAD round trips. |

## Verification checkpoint · 31 December 2026

- The 20 regression suites below passed across targeted runs. The final IFC and document tab suites were rerun after adding checks for named grids and sheet indicators. Targeted ESLint passed.
- The first independent read of a browser IFC found both road meshes and all nine alignments. It also exposed a generic CRS label despite a named source grid. The writer now carries the declared name and datums for a metre grid with unit scale. It warns when a named grid is incompatible with the conversion.
- A bounded `check:changed` run passed the 42 guard suites (176 tests passed, two skipped) and timed out during documentation verification. Documentation generation completed separately. The package type-check was terminated (exit 137). A single-threaded retry scoped to changed TypeScript files timed out without a verdict. Software WebGL reported shader errors. GPU-enabled 3D, Showcase and local MCP verification remain outstanding.
- The fork is a development checkpoint. The Netlify deployment remains on its prior build. The upstream contribution is pending review and DCO sign-off.

### Tested source · `d04068924`

The commit was fetched from the fork and matched the local source tree. Tests used a local build with the existing test bed’s synthetic seeds. The proposed model’s SHA-256 was `57145a9b63e8acc6255610cc1d51e0a6d14d251d13fdd2c14d2ac1210afce704`.

| Browser check | Outcome |
| --- | --- |
| Chromium, desktop, WebGL disabled | Opened Dale Road with Properties and the local indicator. The optional local policy service returned 404 and the host used its browser fallback. |
| Two tabs, two applied names | The first survived a reload. The stale tab reported a failed write and disallowed IFC export. The recovery JSON opened with the second name in a new workspace. The first name remained in the original workspace. |
| Download and reopen IFC4X3_ADD2 | web-ifc found two roads, nine alignments, two positioning relationships and two pavement meshes with 4,704 and 8,648 triangles. The conversion matched the source E 425000, N 370000 and H 100 m with scale 0.001. |
| Limits | No surveyed ground truth, desktop host acceptance or formal IFC certificate. Review export warnings and input bounds separately. No GPU or offline performance result. |

## January 2027

- **1–8 January** · Pin the upstream and seed revisions. Build in a clean checkout and repeat local checks.
- **9–15 January** · Verify Civil workspace, storage recovery, Showcase, MCP and device coverage. Review native road integration.
- **16–22 January** · Separate patches by dependency, record exact evidence and confirm contribution rights and DCO.
- **23–31 January** · Review a first contribution with the author. Submit only with approval and track maintainer feedback.

Keep this page updated alongside changes. Record what actually ran, the data used, remaining limitations and the next acceptance check. Update the status only when the evidence supports it.

## Repeat the Mill Lane checks

Use a disposable browser profile with no access to real projects. Build from the repository root with `node --import tsx scripts/build-civil-static.ts /path/to/seed-folder` and serve `dist/civil-static` as a site root on loopback. The seed folder must contain the synthetic model, stages, reference manifest, plans and fragments. Without a seed the builder opens an empty project.

1. Open Proposed in two tabs before editing. Confirm the Civil tab, Dale Road, Properties and the local model indicator. Open Files and confirm the synthetic-data warning.
2. Export the original IFC. Reopen it in an independent reader. Check both roads, nine alignments, two positioning links and two non-empty pavement meshes. Inspect the declared projection, conversion scale and origin against the source site. Linked context is excluded.
3. In tab A rename Dale Road and press Enter. Check **Draft**, apply, wait for **Saved locally**, reload and check the name. Download **Save JSON** and inspect its revision.
4. In tab B apply a different name without refreshing. Expect **Save failed** and disabled IFC export. Download the recovery JSON. It should contain tab B’s applied name. Tab A must retain its name after a reload.
5. Open the recovery JSON with **Files → Open JSON** in tab A. Confirm the recovered name in a separate workspace. A recovery file only contains the applied model. It does not recover text still being edited or the branch history.

### Regression suites

Run Jest with `--runInBand --runTestsByPath` against the relevant tests below. Paths are relative to each package’s `__tests__` directory.

- **bim-editor** · `civil-local-store.test.ts`, `edit-access.test.ts`, `document-tabs-ui.test.tsx`, `civil-native-panels.test.tsx`, `civil-workspace.test.tsx`, `civil-native-tools.test.tsx`.
- **bim-pack-civil** · `alignment-design.test.ts`, `civil-exchange.test.ts`, `horizontal-design.test.ts`, `vertical-design.test.ts`, `corridor-geometry.test.ts`, `project-landxml.test.ts`, `connected-junction.test.ts`, `c5v-pack.test.ts`.
- **bim-ifc** · `road-alignment-export.test.ts`, `civil-corridor-export.test.ts`, `civil-road-export.test.ts`, `alignment-kinds.test.ts`, `alignment-boundaries.test.ts`, `site-safety-zones-ifc.test.ts`.
