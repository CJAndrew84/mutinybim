# Civil 3D JSON commands

These commands run in Autodesk Civil 3D 2026 on Windows x64. The project targets .NET 8 and the 2026.2 reference assemblies. The receiving objects are native Civil 3D alignments and layout profiles.

## Build and load

From this directory with the .NET 8 SDK installed, run `dotnet build -c Release`. The build uses Autodesk's [Civil3D.NET](https://www.nuget.org/packages/Civil3D.NET/13.8.1516) and [AutoCAD.NET](https://www.nuget.org/packages/AutoCAD.NET/25.1.0) reference assemblies from NuGet. To compile against a local installation instead, run

```powershell
dotnet build -c Release "-p:Civil3DRoot=C:\Program Files\Autodesk\AutoCAD 2026"
```

Keep the output DLL and its Newtonsoft.Json dependency together in a trusted local add-in directory. Use `NETLOAD` inside Civil 3D to load `Mutiny.Civil3D.dll` from the output under `bin/Release/net8.0-windows`. Civil 3D provides the Autodesk assemblies.

## Import and export

- Set Civil drawing units and AutoCAD insertion units to metres. Use a drawing with the correct horizontal grid and vertical datum. Verify the grid shown in the dialog. Coordinates are WCS grid metres, unaffected by the current UCS. No projection or vertical transformation is performed.
- Run `MUTINYJSONIN`. Select MutinyBIM's alignment array, civil exchange JSON or project JSON. Choose the axes and confirm their coordinate frame. A project contributes only its alignment and profile records. The import uses the drawing's alignment and profile creation settings, including styles, labels and layers. Each alignment is created outside a site.
- The importer checks names and source IDs before making changes. It reads back stations, plan coordinates and profile levels at the design controls and midpoints. A discrepancy above 1 mm in a checked value or any API error aborts the entire drawing transaction. Import creates new objects and never overwrites existing alignments.
- Run `MUTINYJSONOUT`. Select one or more alignment objects, press Enter, verify the grid and save an alignment JSON file. Open the result with **Exchange → Browse alignment JSON** in MutinyBIM. All full-length layout profiles are read from the current drawing geometry. Other profile types are reported and skipped. An alignment without a layout profile exports with an empty profile list.
- The drawing preserves imported alignment and profile IDs, source identifiers and grid information in extension dictionaries. Native objects derive their IDs from the drawing fingerprint and object handle. Copying imported objects can duplicate identifiers. Export rejects duplicate IDs in the same selection.

## Geometry limits

Tangents, circular arcs, clothoids and symmetric parabolic vertical curves are supported. For import, start with a tangent or an arc of at most 180°. A clothoid needs a preceding entity and a defined tangent intersection. Compound groups export as individual subentities in chainage order. Imported entities use fixed geometry. Civil 3D design constraints, station equations, partial design profiles, surface profiles, sample lines, corridor assemblies, networks and assets are outside this transfer. Unsupported geometry stops the command.

## Host acceptance check

Use a disposable metric drawing to import the [Mill Lane study](https://mutinybim-highways.netlify.app/?stage=coordination). Confirm Dale Road runs from 1080 to 1320 m and Mill Lane begins at its station 1200, at E 425000, N 370000, level 100.000 m. Repeating the import should leave the drawing unchanged. Edit one alignment or profile, save and reopen the drawing, export both alignments, then verify the new geometry and source IDs in the JSON. Reimport in a clean drawing and compare the endpoints, arc hand and profile levels. Check spiral transitions separately using a design with clothoids.
