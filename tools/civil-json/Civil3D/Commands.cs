// SPDX-License-Identifier: Apache-2.0
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Runtime;
using Autodesk.Civil.ApplicationServices;
using Autodesk.Civil.DatabaseServices;
using Autodesk.Civil.Settings;
using Application = Autodesk.AutoCAD.ApplicationServices.Core.Application;

[assembly: CommandClass(typeof(Mutiny.CivilJson.Civil3D.Commands))]

namespace Mutiny.CivilJson.Civil3D;

public static class Commands
{
    [CommandMethod("MUTINYJSONIN", CommandFlags.Modal)]
    public static void Import() => Execute((doc, civil) =>
    {
        List<Axis>? axes = Desktop.Open();
        if (axes == null) return;
        using (var tr = doc.Database.TransactionManager.StartTransaction())
        {
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (ObjectId id in civil.GetAlignmentIds())
            {
                var road = (Alignment)tr.GetObject(id, OpenMode.ForRead);
                names.Add(road.Name);
                ids.Add(Identity.Read(tr, road, 6)?[0] ?? Identity.NativeId(road));
            }

            foreach (var axis in axes)
                if (!names.Add(axis.Name) || !ids.Add(axis.Id))
                    throw new InvalidDataException($"An alignment with the name or source ID of '{axis.Name}' exists. Use a fresh drawing.");

            foreach (var axis in axes)
            {
                doc.Editor.WriteMessage($"\nCreating {axis.Name} with {axis.Profiles.Count} profile(s)...");
                NativeWriter.Create(tr, civil, axis);
            }
            tr.Commit();
        }
        doc.Editor.WriteMessage($"\nImported {axes.Count} alignment(s) and {axes.Sum(a => a.Profiles.Count)} profile(s).");
    });

    [CommandMethod("MUTINYJSONOUT", CommandFlags.Modal | CommandFlags.UsePickSet)]
    public static void Export() => Execute((doc, civil) =>
    {
        var selection = doc.Editor.GetSelection(
            new PromptSelectionOptions { MessageForAdding = "\nSelect Civil 3D alignments to export with their design profiles: " },
            new SelectionFilter(new[] { new TypedValue((int)DxfCode.Start, "AECC_ALIGNMENT") }));
        if (selection.Status != PromptStatus.OK) return;

        var axes = new List<Axis>();
        using (var tr = doc.Database.TransactionManager.StartTransaction())
        {
            foreach (ObjectId id in selection.Value.GetObjectIds())
            {
                var road = (Alignment)tr.GetObject(id, OpenMode.ForRead);
                doc.Editor.WriteMessage($"\nReading {road.Name}...");
                axes.Add(NativeReader.Read(tr, road, Path.GetFileName(doc.Name),
                    message => doc.Editor.WriteMessage("\n" + message)));
            }
            tr.Commit();
        }
        if (Desktop.Save(axes))
            doc.Editor.WriteMessage($"\nExported {axes.Count} alignment(s) and {axes.Sum(a => a.Profiles.Count)} design profile(s).");
    });

    private static void Execute(Action<Document, CivilDocument> action)
    {
        Document doc = Application.DocumentManager.MdiActiveDocument;
        if (doc == null) return;
        try
        {
            CivilDocument civil = CivilDocument.GetCivilDocument(doc.Database);
            var zone = civil.Settings.DrawingSettings.UnitZoneSettings;
            if (zone.DrawingUnits != DrawingUnitType.Meters || doc.Database.Insunits != UnitsValue.Meters)
                throw new InvalidOperationException("Civil drawing units and AutoCAD insertion units must both be metres. No conversion has been made.");
            doc.Editor.WriteMessage($"\nDrawing grid '{zone.CoordinateSystemCode}'. Check the horizontal and vertical datums. Coordinates use WCS metres.");
            action(doc, civil);
        }
        catch (System.Exception error)
        {
            doc.Editor.WriteMessage($"\nCivil JSON command stopped. {error.Message}");
        }
    }
}
