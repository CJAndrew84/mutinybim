# Alignment Finder v0.9.8 — Element length and curve coordination

Two configurable, default-on concept engineering rules are added under Engineering geometry. These are user-defined design preferences, not a verified DMRB/Network Rail/HS2 rule pack.

- A circular arc must be at least as long as its adjacent clothoid transition. A straight between two curves must be at least the longer of their adjoining transitions. The horizontal fitter increases the minimum radius where necessary and uses shared tangent allocation; failed fits remain unresolved.
- Vertical grade tangents use the effective transition length at the minimum design radius as their reference. Vertical curves must meet both this reference and the configured minimum vertical curve length and K-value. Polynomial node connectors are checked as whole elements, not represented as circular arcs or individual spirals.
- Locked existing road/rail tie-ins and fixed section interfaces are audited as explicit short-element exceptions. All other short elements remain reported; no exclusions, curvature, gradient or fixed levels are relaxed.
- The vertical parabola fitter can relocate a free PVI toward a nearby horizontal curve midpoint within the existing fit tolerance and grade limits, and can extend a vertical curve to better match the horizontal chainage range, subject to tangent space and fixed controls. Full overlap is preferred, partial overlap and close non-overlapping boundaries are penalised. An isolated vertical curve on a straight is allowed. Crossing-profile optimisation includes the coordination penalty when comparing feasible combinations; crossing plateau positions remain driven by mapped assets.
- Final geometry audit, element schedule, exceptions and coordination review are available in the engineering geometry panel and geometry JSON/GeoJSON exports. Option ranking includes short-element count and coordination score before cost, after the existing geometry/interface/footprint/quantity criteria. Coordination is a preference, not a pass/fail safety check.

## Testing
26 automated build-source suites (25 static suites) including the new element/coordination test. Controlled Chesterfield–Staveley fixture preserves A/N1/N2/B; all three candidates show zero unfitted bends, zero short new elements and two fixed-interface exception records each (horizontal and vertical representations of the same short tie-in). Separate crest test extends a 160 m minimum curve to 300 m to match the horizontal curve.

## Limitations
Actual live geographical data, browser rendering and production dependency build not retested. Vertical short tangents are audited and influence ranking; the vertical fitter is bounded, not a globally constrained optimizer. Crossing plateaux may be shorter than reference and are explicitly reported, not silently exempted. The schedule uses sampled chainage for horizontal elements; transition lengths are analytic and may differ slightly from chord lengths. No verified sight-distance, cant/superelevation, drainage, surveyed infrastructure or standards assurance. Strategic geometry remains indicative.

---

# v0.9.4 — horizontal geometry recovery

The grid search is a corridor finder, not a guaranteed curve design. The previous fitter unnecessarily restricted each curve to 49% of each neighbouring tangent, and tried only one radius. The new fitter considers multiple radii, uses the configured minimum transition and jerk limit at each radius, and allocates actual shared tangent lengths across adjacent corners by dynamic programming. Curves are sampled at up to 5 m spacing (or one eighth of grid spacing, whichever is smaller). Wider simplification tolerances are tried only when the original fit has unresolved corners; shortcuts must remain exclusion-safe and not increase the maximum mapped cost class on the replaced path. One additional turn-penalised local route search is attempted if necessary; it is retained only if it reduces unfitted bends. Fixed terminal straights, mandatory nodes, vertical tie-ins and data acquisition remain intact.

Incomplete horizontal candidates are dashed in 2D/3D, with red issue markers on the selected candidate. The full parametric Cesium mesh is withheld for such candidates; a dashed screening route is still available. The initial selection prefers an available candidate without horizontal/vertical issues, then a horizontally fitted candidate where possible. The report and exports retain the geometry issues. No design-speed/radius/transition input is silently relaxed; the actual transition may be shorter at a larger radius if the configured minimum and jerk criteria are met.

Tests: all 21 static JavaScript suites plus the build-only WorldCover proxy suite. New regressions cover asymmetric tangent lengths, adjacent curve separation, minimum radius, curvature-rate requirement, a physically short dogleg and hard exclusions. The prior single blocked curve test now accepts a safe larger-radius alternative; a separate hard-exclusion test requires rejection when all attempted curves are blocked. The exact Chesterfield–Staveley benchmark produces three candidates with zero unfitted horizontal bends on controlled flat terrain. Cesium controller mock verifies withholding incomplete meshes and adding issue markers. Live terrain/data and WebGL rendering were not exercised; the actual screenshot's chainage and rejection reason cannot be recovered from the image alone. This is bounded heuristic fitting, not a global alignment optimiser or formal standards assurance; feasible curves can still be missed.

---

# Alignment Finder v0.9.3 — vertical terminal tie-ins and 3D registration

## Use
Select Chesterfield–Staveley and leave **Lock terminal tie-in straights** selected. Generate new route options; the former route is not recalculated automatically. The terminal plan geometry stays fixed. At A, the first node, the last node and B, design heights equal the interpolated analytical terrain heights. The intervening terminal profiles are straight grades between these controls, not ground-draped polylines. Vertical transitions are fitted inside the new alignment; unresolved gradient and curve constraints are reported. The geometry report includes terminal levels, grades, and maximum sampled ground departures. A departure over 1 m is flagged for review (a diagnostic threshold, not a standard).

Local tie-in studies request higher terrain tile zoom (up to 12, subject to the existing 100-tile limit), and the fixed terminal legs are sampled at 10 m or less. This does not increase native DEM accuracy or replace surveyed road/track profiles. The routing grid resolution remains unchanged. A single intermediate node leaves no separate new-route interior in which to fit transitions, so the profile is explicitly flagged.

## Cesium
Use **3D terrain and display settings → Visually register terminal tie-ins to Cesium terrain (display only)** (enabled by default). With a valid ion token and loaded Cesium World Terrain, sample the terrain at the four controls. Interpolate the difference between Cesium heights and analytical ground along the route and apply the same display offset to the centreline, component strips, and side slopes. This matches the four controls visually and retains analytical cut/fill differences; it is an approximate visual registration, not an engineering vertical datum transformation, and can change apparent grades between controls. Intermediate terrain may still differ. No display offsets are included in engineering quantities, profiles or exports. Disable the option for unmodified design heights. On failure, retain raw heights and report the error. Synthetic studies and ellipsoid-only views are not registered.

## Verification
New controlled tests cover sloping terminal profiles, the 35 m connection, exact four ground levels, preserved grades and vertical curve windows, infeasible grades, and one-node handling. A simulated Cesium API test checks that the same display offsets affect centreline and mesh, and leave analytical data unchanged. Actual Cesium ion terrain sampling, live datasets and WebGL rendering were not exercised here. A road/rail surface survey and a verified common vertical datum remain necessary for engineering design; this is concept-stage only. No constraint exclusions are relaxed.

---

# Alignment Finder v0.9.2 — Terminal tie-ins

- The former 200 m **per-leg** minimum is removed. Consecutive coordinates must be distinct (1 cm minimum); the overall study range remains 200 m–500 km, with local mode limited to 80 km.
- Optional **Lock terminal tie-in straights** preserves the first A–N1 and last N–B legs as exact straight segments. Use at least two intermediate nodes for two independently directed approaches. A single intermediate node locks both adjoining legs and can leave an unresolved bend.
- Short legs and same-cell nodes remain exact coordinates; all intersected grid cells must be allowed. This is not an adaptive subgrid or surveyed obstacle clearance check.
- The engine tries one-sided curvature-continuous connectors and alternative interior tangent extensions (up to two attempts per terminal-adjacent leg) to improve joins without changing the fixed terminal segments. It prefers fewer geometry defects among these local trials, not a global optimum. Unfitted joins remain reported.
- The Chesterfield–Staveley benchmark now loads A 53.253361,-1.416107; N1 53.255185,-1.415991; N2 53.270902,-1.353920; B 53.271173,-1.353641, with the local highway preset, 2 km margin and requested 50 m grid. Approximate terminal lengths 203.0 and 35.4 m; bearings 2.18 and 31.63 degrees clockwise from approximate north. Lock enabled for this benchmark; optional elsewhere. Section refinement uses existing parent boundary controls instead.
- Geometry reports and JSON/GeoJSON include fixed tie-in lengths and bearings. Existing highway or railway centreline, elevation, grade and connection layout are not independently verified or automatically snapped. Exclusions remain enforced, including on tie-ins. Vertical tie-ins remain terrain-derived; detailed junction/turnout design is not included.
- Tests: all 19 build-source Node test suites pass, including the four-point fixture at 50 m on flat synthetic, unblocked terrain (three candidates, unresolved horizontal bends [0,2,0]), exact same-cell nodes, fixed straights, one-sided connector checks, and blocked tie-in rejection. Live data, mobile/browser UI, and Cesium rendering are not reverified. No changes to cloud providers or 3D corridor rendering.

Deploy the static ZIP by extracting and uploading its contents to Netlify. The build source ZIP is for a Git-connected Netlify build; npm dependencies were not installed or rebuilt here.

---

# v0.9.1 — Cesium 3D formation mesh

- The 3D view defaults to design formation elevations, not terrain-clamped routes. Enabling the corridor locks the centreline into formation mode. Turn the corridor off to switch to ground-clamped comparison.
- The mesh preserves every original horizontal/vertical profile station and the existing assessment stations. Each cross-section band is triangulated between consecutive stations; no long perimeter polygon is used. Road/rail components and bridge opportunity surfaces use the formation Z. Side slopes use independently calculated daylight heights where terrain is available. Tunnel opportunities remain dashed 3D lines; no tunnel bore is modelled.
- Mesh batches are limited to 300 station intervals. Old primitives are removed during refresh. The corridor is enabled by default in the 3D view.
- Quantities, alignment geometry, acquisition, exclusions and engineering assumptions are unchanged. Strategic studies remain line-only; refine a section for a full cross-section mesh.
- Analytic heights are displayed as ellipsoid heights without a vertical datum transformation. Cesium terrain and study terrain may differ. No crossfall/cant, structure design or engineering assurance is implied.
- Tests: 16 existing build-source regression suites plus exact 3D mesh geometry and mocked Cesium viewer lifecycle tests. Live WebGL rendering and Cesium ion are not verified by these tests.

---

# Alignment Finder v0.8 — Engineering geometry

Deploy this static package as for v0.7. The Git build variant hosts the dependencies via its existing npm build. Existing Overture, WorldCover, terrain, cache keys, Netlify rewrite and Cesium paths are retained.

## Engineering geometry (local / refined sections)

Enabled by default. Editable illustrative road/rail presets populate design speed, lateral acceleration, compensation (assumed crossfall or cant/gauge ratio), geometric jerk, minimum transition length, crest/sag K values and minimum vertical curve length. Effective radius is max(user radius, v²/(a + g e)); minimum transition is max(user length, v³/(R j)). These are simple physical screens, not standards rule packs, sight distance, cant design, vehicle dynamics or assurance.

The engine attempts constraint-aware simplification of the grid path and symmetric clothoid–circular–clothoid fitting. The curvature law is integrated numerically and sampled at up to 10 m spacing (or smaller for fine grids); each chord is checked against blocked cells. Unfitted bends remain visible and flagged. A curve may still change exposure to non-excluded cost classes; the route cost proxy is recomputed. Sampled checks and approximate local projection do not constitute surveyed clearance or exact engineering stationing.

Vertical geometry starts from the existing grade-limited profile, simplifies it using the configured tolerance, and fits symmetric parabolas at PVIs where there is sufficient length. K = L / absolute grade difference in percentage points. Vertical curve endpoints and intermediate samples are included in the profile and quantity proxies. Unfitted vertical changes and infeasible endpoint grades remain explicitly flagged. The tolerance applies to simplification, not a bound on final earthwork depth. No automated joint optimisation of horizontal and vertical geometry, sight distance, structural feasibility or standard compliance.

The selected option has a chainage-based geometry report, failure reasons and Geometry JSON export. GeoJSON exports carry engineering assumptions and check status. The JSON contains sampled positions and geometry parameters, not a CAD-ready alignment or LandXML. Strategic screening intentionally retains the coarse v0.7 model; refine individual sections to use v0.8 geometry. Section joins are not automatically reconciled.

## Verification

Run `node test-geometry.js` for geometry tests; the prior `test*.js` suites also run independently. The mobile-sized Chromium test used controlled terrain and raster data, with external libraries blocked; live cloud data, actual Cesium rendering and npm build remain unverified in this environment.

## Earlier documentation

# Alignment Finder v0.7.0 — strategic infrastructure optioneering

## Deployment and usage
Extract the static ZIP and upload its contents to the same Netlify site. Preserve the same origin to retain compatible v0.6.10 data caches. The static ZIP retains the WorldCover same-origin rewrite and existing local vector/raster workflow. CesiumJS 1.147 is loaded lazily from its official CDN only when selecting 3D. No API key is needed for alignment calculation.

Choose **Birmingham–Leeds** to load illustrative endpoints and the high-speed railway preset. This is a new route study, not a reproduction of the official HS2 alignment. Automatic scale selects strategic screening over 80 km, up to an experimental maximum of 500 km. Choose strategic grid (250–2,000 m requested; grid coarsens if needed to stay below 60,000 cells), search margin and sample-share exclusion threshold. Acknowledge the screening limitations, then generate. The local provider selected in the data source menu is used for refinement; strategic mode always uses WorldCover and terrain unless synthetic demo is explicitly selected. For city-centre endpoints only, optionally allow built-up approaches within a user-defined terminal radius; other exclusions remain in force. A route can still be infeasible.

Strategic screening selects bounded native GeoTIFF overviews (typically 74–148 m nominal north/south resolution for a 500–750 m grid), reads per-tile raster strips, aggregates classified pixel shares, computes weighted cost factors, and excludes cells where a selected class meets the specified threshold. It uses the v0.6.10 validated range reader / same-origin Netlify path and retains its 64 MiB raster transfer budget. Limits: 12 tiles, 12 million source pixels, 1 million pixels per window, 100 elevation tiles; larger or incomplete studies stop explicitly. A missing/invalid sampled class stops the study. The overview can omit small features; pixel share is not exact land area, and this is not development clearance. Optional national polygons and manual exclusion zones are applied; no automatic flood risk or designated habitat data. Strategic terrain zoom can reduce to 5 as necessary. Cost, geometry, earthworks, and distance are coarse indicative proxies. No bridges/tunnels, alignment standards or formal vertical design.

Select a corridor in the comparison panel. Choose a 10/15/25 km section length target and section, set the corridor half-width (1–10 km), select the local data provider, then click **Refine selected section**. This reuses the detailed solver and constrains the search around the selected strategic path, with common endpoint coordinates for adjacent sections. Local provider limits still apply; use smaller sections if necessary. Return to strategic options to select another section. A reviewed indicator means a section generated candidates, not that it passed design checks. Refined section results are not stitched or persistently saved; export each section separately. Adjacent section tangents, gradients and formation levels are not reconciled. The default detailed 50 m study can be changed to 25/100 m etc.; the existing grid cell cap can coarsen the actual resolution. The original Chesterfield–Staveley benchmark remains available.

## Cesium
The optional viewer displays all candidates and a study grid draped on the globe; select an option to highlight it. Fly to selected route, or toggle the concept formation height. Without an ion token, the globe is an ellipsoid (no ground relief). Add your own restricted ion token in the viewer to stream Cesium World Terrain, subject to your account and data terms. It is kept in the input/JS memory, not stored in the cache or exported. The analytical terrain remains AWS Terrarium; Cesium is display only. Concept formation heights are treated as ellipsoidal for illustration, without vertical datum transformation. No 3D buildings or structure modelling yet. If the viewer cannot load, 2D remains usable. The Git build packages Cesium locally; static ZIP uses the official CDN. No public Overpass requests are made.

## Verification
Eleven Node test suites (ten inherited and new strategic tests) passed. The new test uses controlled data over illustrative Birmingham–Leeds endpoints (~148 km straight-line), 47,498 cells at 500 m, three candidates, exclusion checks, adjacent section endpoints, refinement envelope, terminal relaxation, and simulated overview selection/aggregation. A 390px Chromium test with inline scripts and controlled terrain/overview verifies strategic generation, section refinement (demo), restore, 3D loader failure fallback, local demo and no horizontal overflow or uncaught JS errors. Local HTTP navigation is blocked by the environment; the browser used the main-thread solver fallback. The live Cesium renderer, ion terrain, live WorldCover overviews, actual Netlify deployment, and npm production build have NOT been verified. External DNS failed for the official WorldCover host. The user confirmed v0.6.10 live local operation; v0.7 strategic live operation still requires verification. Existing v0.6.10 retrieval implementation is unchanged.

References: https://esa-worldcover.org/en/data-access ; https://geotiffjs.github.io/geotiff.js/ ; https://cesium.com/learn/cesiumjs-learn/cesiumjs-quickstart/ ; https://cesium.com/learn/cesiumjs-learn/cesiumjs-terrain/ .

---

# v0.6.10 — same-origin WorldCover transport

The supplied diagnostic confirms Overture vector constraints completed (77 MiB of 256 MiB and 10,752 transport geometries). The first WorldCover range request failed before terrain. The direct ESA URL matches the published public distribution. The underlying network cause is not proven. No Overture cache keys or geometry code were changed; keep endpoints, grid, clearance, and selected land-cover source unchanged to reuse existing data if the release/cache is still available.

- Static Netlify Drop: `_redirects` maps a fixed path to the public ESA WorldCover 2021 map bucket. Browser attempts direct access first, then the same-origin rewrite on retryable transport errors. It accepts only a validated HTTP 206 response and never consumes a full-file HTTP 200 response. Netlify's edge forwarding of Range and Content-Range has not been live verified. Explicit 401/403/404/429 responses do not cause fallback.
- Git-backed build: a dedicated Netlify Function handles the same route with an allowlisted WorldCover filename, bounded single byte ranges (max 4 MiB), explicit upstream status/range validation, no arbitrary host or full-file fetching, no credentials, and no caching of range responses. It is subject to Netlify usage limits. Deploy via a connected Git repository or Netlify CLI; uploading a source ZIP as static files does not deploy functions. The static package does not contain the function.
- The reader stays with the successful transport for the remainder of the tile. Transfer budget includes attempted ranges; the raster and vector limits are unchanged. Diagnostic reports include both failures if neither works. Direct and same-origin access are public data distribution routes, not attempts to circumvent provider bans. An explicit provider restriction stops retrieval.
- Existing alternatives: uncheck ESA WorldCover to request Overture's vector land_cover instead (additional transfer and a different cache key), or import the official native tile directly under WorldCover connection / local GeoTIFF. Neither silently drops required constraints. Test terrain only independently before generating.
- Controlled tests validate range fallback, denial behavior, sticky transport, and server-side proxy validation (build package). External DNS, live Netlify, actual provider retrieval, and full route generation remain unverified. No dependency binaries bundled in the static ZIP.

Official data: https://esa-worldcover.org/en/data-access . Netlify rewrites: https://docs.netlify.com/manage/routing/redirects/rewrites-proxies/ . Netlify functions: https://docs.netlify.com/build/functions/configuration/ .

# v0.6.9 — isolate raster and terrain failures

The screenshot only says “Request failed”; the provider is not established. GeoTIFF.js 2.1.3 may hide underlying block errors, so the WorldCover reader now uses its documented custom client API with single HTTP ranges, 64 MiB total raster request allowance, 4 MiB per request, streaming response validation, sequential network requests, and stage/URL/range-specific error messages. Overture partition caching and all exclusion settings are retained. A local original ESA WorldCover 2021 v200 Map GeoTIFF import is available; select all required official tiles using the generated links, then use Test WorldCover only. Test terrain only checks elevations separately. Neither test runs routing. A failed study shows recent diagnostics beneath Generate and still refuses incomplete or synthetic data. No public Overpass, proxy or new paid service. Cloud access and actual browser library execution remain unverified; controlled tests are not live tests. The local file path requires the original native 3-degree tiles and user device storage. No automatic substitution is performed.

# v0.6.8 — indexed retrieval and resumable study data

- Hyparquet 1.34.3 receives nested bbox predicates with `usePageIndex` and `useOffsetIndex` enabled. Files without usable page indexes may still require whole selected column chunks.
- Independent reader has a user-selectable cumulative per-run transfer allowance (80 / 256 / 512 MiB, default 256). This is not a RAM allocation. The existing 16 MiB HTTP range, 80 MiB individual assembled range, 32 MiB individual geometry and 55 MiB output limits remain.
- Completed feature partitions are checkpointed for the exact release, extent and selected layer set. Retrying resumes from the last completed partition; incomplete partitions are not treated as complete. IndexedDB storage is best effort, with in-session recovery if unavailable. Clear data cache removes checkpoints.
- No automatic partial-data routing or synthetic fallback. Explicit raster-only screening remains available.
- Real provider execution not verified in the development environment.

# v0.6.8 — clip large land-use geometries locally

The v0.6.6 independent reader could reach land-use data but refused individual geometries larger than 2 MiB before clipping. v0.6.8 retains the 80 MiB study transfer limit and row-count limits, filters irrelevant classifications before geometry conversion, and moves geometry larger than 256 KiB into a temporary local DuckDB buffer. `read_blob` reads the buffer as WKB or UTF-8 GeoJSON; the existing exact `ST_MakeValid` / `ST_Intersection` operation clips it to the study envelope before GeoJSON output. Files are released even if clipping fails. No relevant polygon is silently discarded, and no bounding-box approximation is substituted. A 32 MiB individual input safety limit and the existing study output limit remain; very complex geometries can still require desktop/server-side processing. The temporary buffer path uses documented DuckDB WASM registration and SQL read_blob; live WASM and Overture are not verified here. Tests exercise both payload formats, local registration, cleanup, filtering and the original routing engine with mocks.

# v0.6.6 — independent reader geometry decoding fix

The v0.6.5 independent reader can reach an AWS feature partition but rejects decoded GeoJSON as non-WKB. Hyparquet 1.34.3 documents that its GeoParquet detection decodes geometry into GeoJSON regardless of `utf8:false`. This release requests `geoparquet:false` and supports both WKB bytes and decoded GeoJSON, including polygons with holes and multipolygons. Both formats go through the same local DuckDB validity repair and clipping. Invalid geometry fails the study; no synthetic or incomplete fallback. Existing byte/row limits remain. A runtime GeoJSON SQL smoke test and mixed-format regression tests are included. Cache namespace and browser asset versions are updated.

Deploy the static ZIP as before, confirm v0.6.6, then generate with Overture + WorldCover. The full live cloud retrieval has not been verified in this environment; npm DNS is unavailable. Unit tests use controlled data and mocked DuckDB query responses. See https://github.com/hyparam/hyparquet/blob/v1.34.3/README.md#binary-columns .

# v0.6.5 — Local catalogue metadata

The Overture release index is downloaded using bounded streaming Fetch (32 MiB maximum), validated as Parquet and registered locally in DuckDB. Feature partitions remain range-only. Failed-to-open-file transport errors now trigger the independent reader where the range probe succeeds. No Overpass calls or new proxy. The Load/check study data action also checks terrain. The existing raster-only screening mode remains explicit and requires acknowledgement. Live cloud access was not available during development.

# v0.6.3 — Official storage failover and direct land-cover raster

- Default WorldCover mode no longer downloads Overture `land_cover` (a vectorized WorldCover-derived layer). Building footprints, developed land use, water and transportation remain required Overture inputs. Uncheck WorldCover to select Overture vector land cover instead; no automatic partial or synthetic data fallback.
- Overture STAC file index provides official AWS and Azure asset links. Each matching partition is read independently; a network failure can retry its corresponding Azure file only. Explicit authorization failures and SQL/schema failures stop. Both cloud hosts are official distribution sources. All selected partitions must succeed before a vector study is cached.
- Set `reliableHeadRequests:false` to prefer DuckDB's range GET probe. `allowFullHTTPReads:true` is retained for DuckDB's GET-probe compatibility; this means preflight 206 checks do not absolutely guarantee that DuckDB will never perform a full-file request. No proxy, API key, or public Overpass connection.
- The diagnostic button now exercises one matching partition from every selected Overture layer (not every partition and not WorldCover/terrain). Load / check study data tests full spatial constraints, then Generate also loads terrain. Source report includes selected land-cover source and storage hosts used.
- Existing cache is invalidated and distinct land-cover selections use different cache keys.

## Verification for this patch

Run `node test.js`, `node test-extract.js`, `node test-cloud.js`, `node test-runtime.js`, `node test-transport.js`. All passed on the development container. The new test simulates the exact XMLHttpRequest failure, verifies Azure mirror selection, failure on both mirrors, stop on authorization/schema errors, cache separation, raster selection, all-layer sample checks, and refusal to return a partial vector dataset. JS syntax was checked. Actual DuckDB-WASM SQL, Azure CORS, AWS byte-range retrieval, STAC schema and WorldCover were not exercised live: DNS is unavailable in the development container. No live deployment or mobile UI test was performed for this patch. Do not treat this release as live-verified.

References: https://docs.overturemaps.org/getting-data/cloud-sources/ ; https://docs.overturemaps.org/blog/2026/02/11/stac/ ; https://docs.overturemaps.org/blog/2024/05/16/land-cover/ ; https://www.duckdb.org/docs/2.0/clients/wasm/troubleshoot

---

# v0.6.2 compatibility patch

See [release and verification notes](README-v062.md).

# Deployment options (runtime recovery retained from v0.6.1)

The reported v0.6 failure occurs while importing the JavaScript module, before Overture's Parquet data is queried. The package version is published; the exact cause of the CDN fetch error is not established. This patch tries alternative package delivery routes and includes a separate runtime smoke test. The older 1.30.0 runtime is a last-resort compatibility candidate; each version uses its own matching WASM and worker. No public Overpass endpoint or proxy is used.

## Manual deployment (the small Netlify ZIP)
Extract and upload the folder as before. Select **Test DuckDB + Overture catalogue** to run SQL, CRS/WKB and live catalogue checks; then **Load / check study data** to verify cloud data. The log identifies the failing stage. CDN access remains required for this small archive. This archive does NOT contain the WASM binaries.

## Build deployment (the separate Build-Source ZIP)
Use a Git-backed Netlify project with the supplied `netlify.toml`, or extract on a computer with Node 22 and internet access, run `npm install` and `npm run build`, then upload the generated `dist` folder. The build packages the pinned DuckDB JS, single-threaded WASM, worker and GeoTIFF decoder under `dist/vendor/`, prioritised by the app. It also includes Leaflet locally. The build fails if mandatory engine files are absent. Netlify manual deploys do not normally run the build. The build requires access to npm. Remote spatial extension, Overture, WorldCover, terrain and interactive map data still require network access. No API keys are added.

## Previous release testing and limitations
Run `node test.js`, `node test-extract.js`, `node test-cloud.js`, `node test-runtime.js`. Runtime selection uses mock start functions in tests, not actual DuckDB. This environment could not download packages from npm, so the build and live cloud calls remain unverified. A successful runtime test is not proof of cloud data coverage. The original concept-design caveats in README.md remain in force.
# Alignment Finder v0.6 — Cloud spatial data edition

Concept-stage new highway and railway alignment optioneering. Existing roads/tracks are constraints, not a routing network. No public Overpass or OSM editing API requests, proxy, API key, backend or local database.

## Quick start

1. Extract the ZIP and upload the folder containing `index.html` to https://app.netlify.com/drop . No build is necessary. Refresh your existing site and check the v0.6.3 header.
2. Choose **Overture Maps + real terrain** (default). WorldCover is selected by default as the land-cover source instead of the equivalent Overture vector land-cover dataset. Set endpoints, margin, grid and clearance. The original Chesterfield–Staveley example is retained.
3. Click **Load / check study data** to retrieve and rasterise vector/raster constraints without calculating a route; or click **Generate route options** directly. The diagnostic panel reports progress, layer counts, release and failures.
4. After a successful data load, adjust route radius, gradient or cost weights and generate again. The last Overture geometry and WorldCover mask are cached per provider in IndexedDB, with session-memory fallback; terrain is cached in session by grid extent. Extent/formation clearance changes can require new data, and Overture checks the current release before using cache. Clear data cache explicitly to remove cached study data. Local files and cache stay on the device; spatial query extents are communicated to public data endpoints via file selection/range requests.
5. If WorldCover is unavailable or exceeds its size limit, explicitly deselect it to run with Overture only; the study report records that decision. There is no automatic synthetic/partial-data fallback. A failed study retains and labels previous results. Download extent and diagnostics to investigate issues. If an endpoint lies in a built-up exclusion, move it or explicitly change exclusion assumptions.

## Data architecture

- Overture: fetch the published STAC root, discover its current release, query `collections.parquet` for overlapping files of types building, land_use, water, segment, plus land_cover only when WorldCover is not selected. Query only those Parquet files using bounding-box overlap and geometry clipping. Map Overture subtypes/classes into the existing constraint engine. Each selected file is queried independently. A transient network failure triggers a retry on the official Azure copy listed in the STAC index; permission and schema errors stop instead. All selected files are queried or the study fails. Empty layers are reported; an empty layer is not proof of absence. Require byte-range HTTP 206 probes before accessing each file. Limit 100 candidate files, 150,000 geometry records, and approximately 55 MiB of geometry strings; smaller extents are recommended on phones. The actual DuckDB-WASM module (npm 2.0.1-r.1) and spatial/httpfs extensions load on demand via CDN/extension servers, not bundled binaries. Its browser worker handles SQL. Full-HTTP fallback is enabled for DuckDB filesystem compatibility, so the byte-range probes are guards, not an absolute bandwidth guarantee.
- ESA WorldCover 2021 v200: use GeoTIFF.js 2.1.3 via CDN, read native raster windows from public AWS COGs; up to 12 million source pixels per study. Built-up pixels trigger conservative rectangular formation-width/clearance buffers, unioned with vector constraints. Woodland, agricultural/open and water/wetland classes add independent grid masks. No-data cells are counted; if any study cell has no valid sampled classification, the app stops when WorldCover is the chosen land-cover source. 2021 data is historical. WorldCover masks retain overlaps and never override an existing hard exclusion.
- AWS Terrain Tiles: existing Terrarium elevations; normal OSM map tiles are for interactive display only. Neither raster basemap tiles nor OSM editing API are used for land analysis.
- National overlays: optional WGS84 polygon/multipolygon GeoJSON import for protected areas or flood risk; select the class and enter source/publisher/date/licence. Flood risk currently uses the water/wetland multiplier and exclusion setting. No automatic national API integration or completeness check. Obtain data from authoritative sources, e.g. Natural England / Environment Agency. Optional import uses the user-selected file; it does not claim national coverage.
- Regional mode: existing prepared OSM GeoJSON support. Offline here refers to vector input; real terrain and the interactive basemap still need connectivity (unless the terrain is already cached in the current session). Demo remains synthetic and selectable.

## Official sources and licensing

- https://docs.overturemaps.org/getting-data/cloud-sources/ and https://stac.overturemaps.org/catalog.json
- https://github.com/OvertureMaps/workshop/blob/main/sandbox.html (browser implementation reference)
- https://docs.overturemaps.org/attribution/ — © OpenStreetMap contributors, Overture Maps Foundation (ODbL); retain appropriate attribution and database licence obligations if redistributing derived data.
- https://esa-worldcover.org/en/data-access — ESA WorldCover 2021 v200, CC BY 4.0; https://doi.org/10.5281/zenodo.7254221
- https://registry.opendata.aws/terrain-tiles/ — AWS Terrain Tiles, provider-specific attribution and terms.
- https://operations.osmfoundation.org/policies/tiles/ — OSM standard basemap policy; no analytical extraction, bulk download or prefetch.
- https://naturalengland-defra.opendata.arcgis.com/ and https://environment.data.gov.uk/defra/04532375-a198-476e-985e-0579a0a11b47 — national datasets, check individual licences.

## Offline vector data alternative

1. Extract this ZIP and deploy the directory containing `index.html` to Netlify Drop (no API key or build required). If using a local machine, `python -m http.server 8000` also works. No data is uploaded by the local file input.
2. Set start/end coordinates, grid, margin and clearance. Select regional OSM mode, then click **Study extent & diagnostics**. This downloads `alignment-study-diagnostics.json` in WGS84 west,south,east,north order, including the padded study grid. It can be enlarged manually to cover several future studies.
3. Download the matching `.osm.pbf` and region `.geojson` boundary from Geofabrik. For the default Chesterfield–Staveley area, start with https://download.geofabrik.de/europe/united-kingdom/england/derbyshire/ . The complete padded extent must be inside the actual extract region; if it crosses into another county, use a larger region instead.
4. On a desktop, install Osmium Tool (Ubuntu/WSL: `sudo apt install osmium-tool`; other OS: https://osmcode.org/osmium-tool/ ) and Python Shapely (`python -m pip install shapely`). Run the included utility from the extracted folder (adjust paths if needed):

```
python prepare_osm.py --pbf derbyshire-latest.osm.pbf --boundary derbyshire.geojson --extent alignment-study-diagnostics.json --source "Geofabrik Derbyshire" --output study.geojson
```

Optional `--snapshot YYYY-MM-DD` records the actual provider snapshot date. Without it the data date is shown as unspecified, not falsely inferred from the preparation date. The boundary and PBF must be from the same provider/region. The script exports the entire local region first, then selects complete geometries intersecting the padded study extent (including polygons enclosing it). This requires local disk and memory; choose a regional extract rather than a whole-planet file. Invalid intersecting geometry fails preparation. Osmium geometry warnings cause failure by default; inspect them before explicitly choosing `--allow-incomplete`, which marks the output with a warning. No download or remote request is made by the utility.

5. Either transfer `study.geojson` to your phone and select it under **Import local prepared extract**, or put the prepared file in the app folder at `data/study.geojson` and redeploy. The hosted file is then read from the same Netlify site. It may be publicly accessible on a public site. Keep appropriate attribution and license terms. The browser accepts up to 80 MiB / 350,000 features; smaller files are better on mobile. The host must support the file size; local upload avoids hosting limits.
6. **Load / check study data**, then **Generate route options**. An extract can be reused for any study whose entire padded extent falls inside its declared coverage. Changing route geometry or weights does not redownload OSM. Reload to refresh a changed hosted file. For a new geography, prepare another extract. Coverage validation confirms declared extent only, not completeness or date of actual mapping.


## Engineering limitations

16-direction heading-aware A* with terrain and land-class costs, sampled hard exclusions and three objective profiles. Circular fillets are attempted at a target radius, not a full transition-curve design. Unfitted curves are flagged. Grade-limited formation profile is not vertical curve design. Earthworks and costs are rough proxies. Optional national polygons are user-supplied, not coverage-verified; no comprehensive environmental designation dataset or flood model, utility data, land acquisition, geology, structure design, junctions/stations, or verified engineering standards. Grid coarsening may overexclude; unclassified is not verified clear. OSM coverage depends on contributors and source freshness. Extract coverage check is not a completeness audit. Regional polygons may be incomplete at provider boundaries. Buildings, polygons with holes, and line constraints are retained. Optional residential street frontage is an inference; half formation width and clearance are applied to built-up constraints. GeoJSON, KML and CSV export concept geometry only; not CAD-ready design.


## Verification and limitations of this build

Run `node test.js`, `node test-extract.js`, `node test-cloud.js` (Node 22 tested). All passed. New tests use mocked DuckDB query results and range probes plus controlled native raster arrays; these do not execute the real DuckDB SQL or contact cloud providers. A Chromium mobile viewport test with embedded app scripts, mocked vector data, raster masks and terrain PNGs generated three candidate alignments, confirmed mode switches, failure labels and no horizontal overflow. It used the main-thread routing fallback; real web workers, external Leaflet and the map were not tested in that browser session. DNS/external access blocked live data/library downloads here, and local browser navigation was blocked, so the actual WASM runtime, extension loading, Overture catalogue/Parquet SQL, CORS/range support and WorldCover retrieval still require a deployed browser test. The user must not treat this prototype as verified engineering design software. No data snapshot is bundled. No Netlify deployment was performed.

## v0.6.4 — independent range reader and raster screening

A successful Fetch byte-range probe followed by a DuckDB XMLHttpRequest failure now triggers an independent asynchronous Fetch/Hyparquet decoder on the same official public object. It checks each 206 Content-Range response and exact body length, reads candidate row groups/selected columns, filters feature bounding boxes, then uses DuckDB for local WKB clipping only. Unknown row-group statistics are not used to skip rows. ZSTD support comes from hyparquet-compressors. The independent path caps study downloads at 80 MiB, individual requests at 16 MiB, and candidate rows for memory safety. It does not proxy requests or retry explicit access denials. Direct DuckDB full-file fallback is disabled in its filesystem configuration (this does not guarantee every internal HTTP path behaves identically). If neither official copy works, full mode stops rather than discarding constraints.

Choose **WorldCover + terrain — screening only** for an independent, explicitly reduced study without Overture or DuckDB. Accept the missing constraint warning first. This mode uses real 2021 raster land cover and real terrain, not synthetic data; it cannot verify individual buildings, transport crossings or designated sites (except explicitly imported national polygons). Results and exports carry screening-only provenance. No automatic downgrade occurs. Regional extracts remain an alternative.

Test using `node test-range.js` alongside the existing tests. These tests use controlled data and simulated network responses; the actual remote Parquet decoder, CDN modules, cloud endpoints and deployed browser were not verified in the restricted development environment. The drag-and-drop release uses external CDN assets; the build release bundles the libraries during npm build.

## v0.8.1 — mandatory nodes and strategic horizontal geometry

Add up to 12 ordered mandatory nodes in Study setup by typing coordinates or clicking the map. Drag, reorder or remove them. All candidates are routed through each node exactly in order, on a single grid expanded to include them. The 200 m minimum between consecutive points and the 500 km cumulative direct-leg limit remain; auto mode uses the cumulative leg distance. Nodes cannot override hard exclusions. Each leg is fitted independently, so a tangent discontinuity at a mandatory point is explicitly reported rather than hidden. The global profile is computed over the joined horizontal path; continuous through-curves and section boundary reconciliation are future work. Refined sections retain internal mandatory nodes, and returning restores the parent list. The strategic screen now attempts the same physical horizontal curve fitter as local engineering mode, with broader simplification tolerances; it does not perform vertical curve checks or certify feasibility. The 2D map draws actual fitted samples, not decorative curves.

Cesium defaults to an interactive OpenStreetMap basemap (attribution and tile terms apply), with independent cost-grid visibility and opacity. An optional ion token enables terrain and aerial imagery. No ion service is used without a supplied token; the default globe has no relief. The 3D basemap is never used for analytical data acquisition. Real imagery, terrain and live cloud execution were not verified in this environment.

See [REM-inspired roadmap](REM-roadmap.md) for research and next steps. Run `node test-waypoints.js` for ordered point and strategic horizontal geometry regressions.

## v0.8.2 — continuous concept geometry

- Mandatory nodes: where terminal straight lengths and constraints allow, pairs of quintic polynomial connectors meet at the exact node with common tangent and zero curvature. These are **not clothoids**; analytic derivatives are sampled for curvature and curvature-rate screening with a small conservative margin, not certified continuous-domain bounds. Ordinary non-node bends retain spiral–circle–spiral fitting. Failed joins remain visibly unfitted; do not treat them as acceptable engineering geometry. This is local fitting, not global continuous nonlinear optimization.
- Section refinement: all sections use the original strategic projection, fixed common position, heading (sampled from parent route), concept formation level, and zero curvature/zero grade at interfaces. Straight approach anchors (up to 2.5 km) constrain search, and the vertical profile preserves boundary tangent stubs (up to 500 m). These are concept design choices; short, steep, excluded or tightly curved approaches may be infeasible. Interior curve fits and terrain uncertainty are still checked/flagged. No automatic relaxation of exclusions.
- Save a selected candidate for each section in the session, return to strategic options, and export assembled GeoJSON when all sections of the selected option/section length are saved. The assembly audits position, level, sampled tangent, sampled grade and unresolved per-section geometry, and retains continuous chainage internally. Missing sections cannot be exported; disconnected sections are rejected. An exported option with issues remains explicitly incomplete. Saved sections are not persisted after reload. A shared CRS/datum is conceptual, not survey-quality.
- Overture, WorldCover, terrain, Cesium and the v0.8.1 provider architecture are unchanged. Browser/live tests not performed for this release. Run `node test-continuity.js` for the new controlled fixtures; see `REM-roadmap.md` for the parallel railway workstream and sources.

## v0.9 — Parametric corridor assessment

See [v0.9 release and methodology](README-v09.md) for the new highway/rail templates, cross-section explorer, structure opportunity screening and exports.

## v0.9.5
See [README-v095.md](README-v095.md) for the infrastructure crossing and access-policy release.

## v0.9.6 — Crossing-driven vertical geometry
See [README-v096.md](README-v096.md) for the new optimisation workflow, tests and engineering limitations.


## v0.9.7 — Integrated engineering optioneering

See [release documentation](README-v097.md) for iterative crossing/corridor search, coordinated bridge groups, ranking, costs and tests.

## v0.9.9
See [README-v099.md](README-v099.md) for bounded vertical profile search, longitudinal section inspection and independent Cesium infrastructure display.

## v0.10.0
Rule-based highway and rail asset concepts, editable validated rule packs, asset schedules and 3D display; workflow redesign with Setup, Options, Engineering and Export. See [README-v010.md](README-v010.md) for usage, assumptions and tests.


# Alignment Finder v0.10.1 — Preview-led UI refinement

This release changes presentation and navigation only. All v0.10 routing, geometry, crossing, corridor and asset-rule engines are retained.

- Compact dark masthead and four equally sized workflow tabs; version visible on phones.
- Setup begins with infrastructure type, benchmark shortcuts and four collapsed setting groups. Summaries show coordinates, data source and geometry assumptions. Expand any group to edit the original settings.
- Route candidates are three compact selectable cards; selected engineering and cost proxies are shown below. Map, view switching, provenance, progressive refinement and route selection remain. Where Leaflet is unavailable, a labelled schematic shows actual computed routes (not a geographical basemap).
- Engineering has a four-topic segmented navigation, selected-option dropdown and horizontal/vertical curve counts. A readable elevation overview follows the same sampled stations; expand drawing restores the full technical profile with crossing, tie-in and structure bands. Detailed assessment, quantities and optimisation history are expandable.
- Asset assessments use readable cards, and export actions are grouped by deliverable. No change to rule evaluation or ranking.

Verification: all 28 inherited automated regression suites passed. Controlled Chromium workflow (390×844 phone and 1365×900 desktop), light and dark themes, candidate generation, profile expansion, asset configuration, export enablement and stale-state handling tested with mocked terrain and vector fixture. Leaflet/CDN and actual Cesium rendering were not verified; production dependency build not run. The schematic has no live basemap.

## v0.11 — Digital product catalogue
See [README-v011.md](README-v011.md) for editable assembly catalogue, quantity/cost/material carbon workflow, limitations and testing. Catalogue estimates are partial direct cost and material-carbon proxies, not market pricing or EPDs.

## v0.11.1 — Scheme cost intelligence
See [release notes](README-v0111.md) for scenario cost build-up, reference projects, historical rate evidence, authorised rate import and scope limitations.

## v0.11.2
See [geospatial and geophysical cost intelligence](README-v0112.md) for BGS/EA evidence and configurable incremental cost scenarios.


# v0.11.2.1 — Local pedestrian connectivity and water-crossing priority

Patch to v0.11.2; no changes to BGS, ground-evidence acquisition or terminal controls.

- Local road footway, cycleway, path, bridleway, steps and pedestrian classes no longer create mandatory mainline vertical clearance plateaux. Agricultural tracks and non-local modes retain existing policies.
- Screen an at-grade crossing at or within ±150 m of each mapped intersection, using a perpendicular crossing and two indicative paths to approximate anchors along the mapped path tangent. The nominal screens are 3% mainline longitudinal grade, 5% approach grade, 2 m mainline ground departure, 3 m path ground departure, available grid and exclusion/water cells, and separation from mapped water, railway and junction interfaces. These are concept assumptions, not accessibility or safety standards. No actual rights-of-way diversion, crossing type approval, visibility or demand assessment is implied. Failed path concepts are unresolved, not automatically grade-separated.
- Water crossings continue to allow only new-route-over alternatives (except minor culvert opportunities). If the joint profile cannot be fitted, the engine tries a water-only constrained profile before accepting an unresolved result. The other interfaces are reassessed; there is no guarantee a bridge profile can be found. Water clearance failures are separately prioritised in option ranking, after horizontal/vertical geometry checks. The main Cesium corridor mesh is withheld and route dashed if water clearance remains unresolved; valid individual concept assets can remain visible.
- Pedestrian connection concepts are visible as width-based surfaces in Cesium and exported via the crossing GeoJSON. A configurable £50,000 per-interface scheme allowance is synthetic, not a Spon's rate; avoid overlap with walking/cycling scope. No footpath bridge automatically priced under the local policy.
- Regression suite: 32 automated suites passed, including flat-terrain river plus footpaths, blocked paths, rail conflict recovery, water-priority ranking, prior integrated geometry tests. No live Chesterfield–Staveley, WebGL or production dependency-build validation. Ground, flood clearance, navigation, path geometry, accessibility and crossing safety require verification. A 50 m grid may miss local features.

## v0.11.3 — AGS and geological longitudinal section
See [release notes](README-v0113.md). Import BGS AGS4/ZIP, inspect logs and projected section, review earthworks and bridge ground evidence; no automatic geotechnical cost inference.


## v0.11.3.1
Water crossing partial recovery and full-span audit; automatic nearby BGS AGS batch export during analysis. See README-v01131.md.


# v0.11.3.2 — Ground-bounded crossing profile recovery

See README-v01132.md for the ground departure safeguard and regression results.

## v0.11.3.3
See [independent finish vertical control](README-v01133.md).

### v0.11.3.4
Graded water crossings and gentle descending finish approach preference. See [release notes](README-v01134.md).


### v0.11.3.5
Performance, bounded vertical search, worker progress and stop/retain completed options. See README-v01135.md.

### v0.11.3.6
See [Vertical continuity recovery](README-v01136.md).

See [v0.11.3.7 release notes](README-v01137.md).
