# AlignFinder consolidation — 1 January 2027

Chris Andrew requested consolidation of his existing AlignFinder app into
MutinyBIM Civil. The first-party source was obtained from his deployed
https://alignfinder.netlify.app/ (asset build query version 0.11.3.7), rather
than inferred from screenshots or recreated. No separate source repository
was verified. This is the authorized owner's contribution, not a claim that
the standalone app is independently open-source or has a separately verified
license. The original application attribution and README are preserved.

## Architecture

- `packages/bim-pack-civil/src/alignfinder-shared/` is the single source for
  the existing routing, engineering geometry, crossing/vertical crossing,
  interface, corridor, integrated design, asset rules, ground intelligence,
  scheme cost and product catalogue modules. The native Civil route process
  uses the original grid/search/variants with exact native terrain coverage,
  constraint weighting, finite work and width-aware edge hooks. Native corridor
  geometry, vertical controls and durable scenario commits remain kernel-owned.
- The original specialist interface and its geographic data, national/strategic
  refinements, GIS extraction, mapping, AGS, cost/carbon, catalogue and optional
  Cesium tools are packaged under `/alignfinder/`. The build copies the same
  canonical engine modules beside its original browser worker; there is no
  separate engine copy to maintain. The UI runs in a same-origin iframe opened
  from Design Options, not an external app link.
- Explicit candidate handoff sends only selected local concept evidence to
  the owning frame, restricted by origin, window, schema and size. No token,
  uploaded investigation data or user catalogue is sent. The parent
  still requires independently checked coordinate controls, elevation datum,
  full model coverage, grade screening and explicit native branch creation.
  Strategic envelopes are deliberately refused. No automatic model edit.
- External mapping/data providers remain subject to their respective terms,
  credentials, availability and CORS. CDN fallback for DuckDB and GeoTIFF is
  retained. No private site data or provider credentials have been copied.
  Original standalone deployment is unchanged. A future standalone build can
  use the same canonical modules from this repository.

This is not detailed engineering certification: geographic geometry remains
approximate, native transfer is sampled rather than preservation of every
specialist parametric element, and live provider/GPU and multi-user acceptance
remain separate release gates.

## Source provenance

SHA-256 of deployed first-party files before the integration edits:

```text
f6d6bf00a396813fe51b1ad18d9acf9d7e60630e8ee2bcd674e65fae98d130a0  README.md
2752c1237d7ea2c4806e4d33c0ae97c5ec5147445691a4a0c04561ef4fd1dd82  ags-ui.js
2f166e18e3917b86604dc8b31e5e37db6c09cac1b3a4338d529ef0735bb148cc  ags.js
92c2e90bc03226f0e373c506dd64bc7723927b83e8b9371243716478b5f21deb  app.js
4b5e0fe68e3a409aa46a08d4f69b1b7b845edfad051057efc9f28f8936aabea6  asset-rules.js
083f30c770696aa04d643ef0d1aa3c29da478338fb47c209a5f413712145f122  asset-ui.js
930a052d1bbc63024632b446d068d8708b3c3b6ba8319ddcf0c2d0c11da7e11b  catalogue-ui.js
b198f763f376e07e9962cbf6f7c1670fa49b3b2be9bb5701961a520c047eeb77  cesium-view.js
9545be02fb814962bf18cbeda9a3ddef24dca59e9d46b39d3ec5ce75d648a9cc  cloud.js
5048c5066566ac40dc0012d6dbdc1ed4bb21e03fdb221e806cfac912d9de5a35  corridor-ui.js
fd61e78853864ba1699896f4d3209f578904bb8b0b67be6fa9c987d9d0805a7c  corridor.js
13b9b2033b7395e13413b7f4c41f3bc8da640b70267b83e7b82ca42dea2f2f9d  crossing-ui.js
6fad1f2f654936eade8e3e409a92444423037b0ed79e36b3b6a57f4193d4bc7a  crossings.js
6f562237bd888e355b25e433c3ad4b30afbaf28e5c741f5b3952b9d081dfb964  engine.js
6b0f1e989925c160e794e097090742f9c871221a4a2fb5997fc4882bb4617a73  extract.js
658711a28660ee4cc17711f9fe2febf21f2b0aca59da6da40173996e331e68f3  geometry.js
012d4c99f165d8bfd0d8879090cf9a00e62c10cf826d325bc3f14fb01a39bf64  ground-intelligence.js
90b4bf7906c82fdd7387e6c0e20fff0e67c333447d871a3fde7e9637ce590404  ground-ui.js
f742e92d1f17d77fe7b1b915219fbf84c32370136a14158899bfbc5f739e3714  index.html
b51c0c015ed370229b5587de3770cf1d9d9cc871b53e3a96f8400c928607b905  integrated.js
be9a1e8f996b981de41b5f221ef7f36c8125b2d218cf79639a0cd2c44c7b1bd2  interface-model.js
3db4cf901d04df1c37b3bbe8a28b2cdbbcf1656e2d2c3fb3828a9adac07bf600  land.js
c78a86eb89aec3d3defe7170e71cd54e7a63bc95a05e1962840958f2ee839193  national.js
2c1b724ea78c003f2ddffe48ea25187715f47df72669df2882e1138ba18179a9  product-catalogue.js
7eb3cdd460c7485ca75e4ac0e2c88cf4862f6687cf9e6df5ed6549a6b2d58b8a  range-reader.js
937eb37009ad0f7d69752288126a63e4082d7190d5966960e959bd0eaeae9833  runtime.js
87f6a5ae3e8e37a95aeec5c7375f45d0f5d30c1983a42975708dc4f6a43aca0c  scheme-cost-ui.js
c0d8ab69ed17ec5515df47f4c046e839d45ff552f59dc2eb073fbcc96755e60f  scheme-cost.js
3bf4c3bea629801447ac267d578543d2a86de45064aff9fae26c64ff96b2cd3d  strategic.js
e9744d2ca0cefe134d362d27534bfba32ab5ae7e752df13a2a21bb108069a652  style.css
b921572fd98a8fca7d40494a8039a5d1b7f36bf4d3aac34d9bce1aaa19c2a558  vertical-crossings.js
2bba39c7aaef90012271f127acec5dd503521ab2a0ff1b37b5ff864c27b18672  worker.js
0ae98dbd9c6452c325debba6d508471d69c5df056597c5882046512a97924021  workflow.js
ed3ecb0cbbafce7b6c5d6a00311282633983eb40215d1e89b70c9e9b4d17d4ae  worldcover.js
```

The shared engine adds optional native screening and visit-limit hooks. The
workbench app adds the explicit candidate bridge while preserving its JSON
export. The other original files are unchanged.

## Imported benchmark library

The original two test scenarios are now directly visible in Civil's Options
dialog. The canonical `alignfinder-shared/benchmarks.js` data is shared by
the launcher and browser workbench; the source preset values and nodes were
extracted from the original `app.js`. Named links load into the embedded
workbench and do not create or change a native project. Geographic test
results require data generation; no historical saved calculated results
were present in the deployed source. HS2 is the source app's illustrative
Birmingham–Leeds study, not the official route. Railway concepts cannot be
converted to native road geometry, even after local refinement.

## Native geographic UI follow-up

The primary user journey is now native Civil Design Options, with the two
geographic benchmark snapshots and a worker over the original shared solver.
No iframe is used. The specialist AlignFinder tools remain a separate link while
the remaining detailed GIS, assessment, catalogue and strategic refinement
controls are ported. Geographic results are concept evidence, not automatic
native engineering elements; local road transfer requires independent controls.
The snapshots were generated by `scripts/fetch-civil-benchmark-terrain.py` and
`scripts/sample-civil-benchmark-worldcover.py` from AWS elevation tiles and
[ESA WorldCover 2021 v200](https://esa-worldcover.org/en) (CC BY 4.0), using tile
N51W003. Full geographic source attribution is recorded in each JSON. The
real-data test is `node --import tsx scripts/check-native-geographic-options.ts`.
