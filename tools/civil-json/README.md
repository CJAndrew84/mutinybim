# MutinyBIM Civil JSON for Windows

Use these two in-product add-ins to move alignment geometry and design profiles in either direction. Civil 3D and OpenRoads can also exchange the same JSON directly. Neither command uses an intermediate CAD drawing, XML conversion or model server.

| Windows x64 host | Load | Read JSON into the active model | Write selected geometry to JSON |
| --- | --- | --- | --- |
| [Civil 3D 2026](Civil3D/README.md) | `NETLOAD` → `Mutiny.Civil3D.dll` | `MUTINYJSONIN` | `MUTINYJSONOUT` |
| [OpenRoads Designer 2026](OpenRoads/README.md) | Add the add-in folder to `MS_ADDINPATH`, restart and run `MDL LOAD MutinyOpenRoads` | `MUTINYJSON IMPORT` | `MUTINYJSON EXPORT` |

Keep each host's Newtonsoft.Json dependency in its own folder. Use approved local add-in locations and your organisation's normal assembly trust policies. No administrator installer or background service is required. Run the host checks in a disposable file before using a live project.

## Mill Lane round trip

1. Open the [coordination study](https://mutinybim-highways.netlify.app/?stage=coordination). In **Exchange**, choose **Alignment JSON** and export. Alternatively use **Save JSON** to include everything in the project. The desktop commands extract just the horizontal and vertical alignment records. A small [Mill Lane test file](Check/MillLane.json) is provided.
2. In the desktop application, start a metric civil model using the same grid. Check the CRS, origin, scale and vertical datum before importing. All horizontal coordinates and profile levels are already in shared metres. Editing the metadata does not transform the coordinates.
3. Load the add-in and use its import command. Choose the JSON file, tick the required alignment names and confirm the grid. The commands create new geometry. Existing names are refused. Check the through alignment and side-road tie using the table below.
4. Make a small native edit, such as raising the whole Dale Road profile by 0.125 m. Save and reopen the host model. Use the export command. Select the intended geometry, check the frame and write a new alignment JSON array. In OpenRoads, select the civil element before exporting. An empty selection exports all eligible final plan alignments.
5. In MutinyBIM select Dale Road, then **Exchange → Browse alignment JSON**. Choose the alignment and profile. Use **Review as revision** for an undoable draft retaining the selected road's identity, template, widening, banking, assets and junction links. Inspect the profile, affected side roads and checks before **Apply**. Select **Review as new road** for an independent design using the current template. For an empty Profiles array the browser requires two local levels in metres to define the initial grade.
6. Export again and compare the stations and levels in a clean model. Archive the editable project JSON separately. An alignment array cannot restore the rest of a project.

| Check | Expected in the unedited synthetic study |
| --- | --- |
| Grid | EPSG 27700, Newlyn vertical datum, scale 1, E 425000 m, N 370000 m, shared origin level 100 m |
| Dale Road | Continuous chainage 1080.000 to 1320.000 m |
| Mill Lane | Chainage 0 at Dale Road 1200.000 m, length 76.429 m, right-hand R170 m curve |
| Junction | Level 100.000 m on the sag curve. The PVI is lower at 99.9325 m. Both centrelines should reach 100.125 m after the example edit in MutinyBIM. |

## Contract and limits

- Input accepts the Alignment JSON array, the version 1.0.0 civil view, or a full project containing that view. Project IDs and revisions must agree. A desktop reader consumes the derived geometry. Only MutinyBIM can regenerate it from native project elements.
- Output is an alignment array. Each road has an Id, Name, StartStation, Entities, Profiles and CustomData. Horizontal X/Y are grid east/north. Profile X/Y are chainage/level. Bearings run clockwise from north in radians. Sweep is a magnitude. Zero radius at either end of a clothoid denotes a straight tangent. Grades are ratios. Keep source IDs distinct.
- The exchange supports tangents, circular arcs, single-hand clothoids, grade tangents and symmetric parabolic vertical curves. Profiles must cover the full alignment. Check the host-specific limits in the guides above. Files are limited to 32 MB and 500 alignments, each with up to 499 plan elements and 50 profiles. The receiving corridor must also satisfy MutinyBIM's [geometry and sampling limits](../../docs/HIGHWAY-CORRIDORS.md#scope-and-limits).
- The desktop commands transfer editable alignment geometry. They do not translate station equations, project templates, road corridors, terrain, drainage, utilities, roadside assets, civil rule relationships or vendor annotations. A returned profile can drive those existing relationships inside MutinyBIM. Check imported geometry even when an ID matches. OpenRoads derives IDs from the source DGN and element. Civil 3D stores imported IDs in the drawing.
- Civil 3D was compiled against Autodesk's 2026.2 reference packages. The OpenRoads compatibility build used Bentley Cif 10.10.01.03 and MicroStation 10.16.00.80 references and binds the documented 2026 editing methods at runtime. Rebuild against the installed OpenRoads 2026 libraries for deployment. In-application acceptance remains outstanding for both hosts.

## Build and verify

Run the following commands from the repository root with the .NET 8 SDK and the normal MutinyBIM dependencies installed. For the OpenRoads build use the Windows directory containing the product's Cif and Assemblies subdirectories.

```powershell
dotnet build tools/civil-json/Civil3D -c Release
dotnet build tools/civil-json/OpenRoads -c Release "-p:OrdRoot=C:\Program Files\Bentley\OpenRoads Designer 2026.00\OpenRoadsDesigner"
dotnet build tools/civil-json/Check -c Release
dotnet tools/civil-json/Check/bin/Release/net8.0/Check.dll
node --import tsx tools/civil-json/Check/roundtrip.mts
```

The last two checks are independent of desktop applications. The first covers Mill Lane, a clothoid, horizontal-only geometry and invalid inputs. The second passes two rotated designs with opposite curve hands through the .NET reader and writer and back through the civil pack, comparing every sampled section point. To validate a host export, append its file path to the Check.dll invocation. An optional second path writes a new normalised array. The test utility refuses existing output paths.
