# Highway drainage in Civil

[Mill Lane Proposed](https://mutinybim-highways.netlify.app/?stage=proposed) · [Civil workspace](HIGHWAY-CORRIDORS.md) · [Civil roadmap](CIVIL-ROADMAP.md)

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

**Export review model and schedules** acts on the displayed option. Its drainage IFC includes component geometry, connectivity, utility envelopes and review properties. The workspace IFC button separately exports the persisted whole model. The CSVs list nodes, pipes, service segments and flagged pairs. **Job JSON** carries the proposed geometry, inputs, assumptions and results. Use Civil **Save JSON** for an editable round trip.

The SWMM files contain a free-outfall case and an optional trial control case. Run them in EPA SWMM to assess time-dependent behaviour. The trial uses a virtual constant-area store, 1 m active depth and 0.3 m freeboard with an idealised discharge curve. It takes 125% of the block storm excess, rounded up to a whole cubic metre with a 1 m³ minimum. The export does not place or verify a real attenuation system.

Before construction, confirm survey and utility data, missing cover, outfall level, consent and tailwater, storm durations and climate allowances, surface flow paths, gully interception and bypass, surcharge, backwater, flooding, treatment, exceedance, access, trench support, products, clearances and details. Generic geometry, trial storage and quantities are for engineering review only.

[Script example](../packages/bim-script/examples/civil-highway-drainage.ts) · [Script kit](reference/script-kit/civil.md) · [Command regression tests](../packages/bim-pack-civil/__tests__/storm-design.test.ts)
