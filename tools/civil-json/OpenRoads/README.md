# OpenRoads Designer 2026

Build `MutinyOpenRoads.csproj` in Release mode on Windows x64 with a recent .NET SDK and the .NET Framework 4.8 targeting pack. The `OrdRoot` property points at the product directory containing `Cif` and `Assemblies`. The project resolves Bentley references there. Keep those assemblies in their original installation.

```powershell
dotnet build MutinyOpenRoads.csproj -c Release "-p:OrdRoot=C:\Program Files\Bentley\OpenRoads Designer 2026.00\OpenRoadsDesigner"
```

Add the folder containing `MutinyOpenRoads.dll` and `Newtonsoft.Json.dll` to the workspace's `MS_ADDINPATH`. Restart OpenRoads, open a disposable metric 2D civil plan, and key in `MDL LOAD MutinyOpenRoads`.

## Exchange

- `MUTINYJSON IMPORT` reads the alignment records in a MutinyBIM project or a separate alignment JSON file. Select roads in the review dialog. The default feature path is `Alignment\Geom_Baseline`. Append a workspace feature path to override it, for example `MUTINYJSON IMPORT Alignment\MyBaseline`. The same definition names the plan and profiles. The first profile becomes active. Existing alignment names stop the import before persistence.
- `MUTINYJSON EXPORT` reads the selected final civil alignments. Without a selection it reads all final, non-interval alignments in the active plan. Select individual alignments to isolate unsupported features. Export includes the design profiles, with the active profile first. A road with no profile remains horizontal only. Grid metadata requires operator confirmation. No reprojection or automatic datum conversion is performed.
- The exchange handles plan lines, circular arcs and clothoids, grade tangents and symmetric parabolas. Station equations, partial profiles, unsupported curve types and broken chains require separate treatment. This transfers the civil geometry. It does not recreate dependency rules, corridor templates, referenced assets or drainage objects.

## Host acceptance check

Use a fresh copy of the model. Import the Mill Lane coordination example. Verify Dale Road runs from 1080 to 1320 and Mill Lane starts on it at 1200 at level 100 m. Edit a profile in OpenRoads, save, reopen the DGN, export and review the changed JSON in MutinyBIM. Repeat with a tangent–clothoid–arc transition. Confirm that a duplicate import leaves existing geometry unchanged.

The build check used older Bentley reference assemblies. Host writes bind to the 2026 SDK signatures at runtime. Loading and persisting geometry require verification in the installed product. See Bentley's [alignment creation](https://docs.bentley.com/LiveContent/web/OpenRoads%20Designer%20SDK-v2026/Help/en/topics/SDKConcepts/AlignmentFromCoord.html) and [vertical curve](https://docs.bentley.com/LiveContent/web/OpenRoads%20Designer%20SDK-v2026/Help/en/topics/2935877/GUID-02E51368-36FE-469F-8B23-DFF284262671.html) examples.
