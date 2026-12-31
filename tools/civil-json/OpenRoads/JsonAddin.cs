// SPDX-License-Identifier: Apache-2.0
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using Bentley.CifNET.GeometryModel.SDK;
using Bentley.CifNET.SDK.Edit;
using Bentley.DgnPlatformNET;
using Bentley.MstnPlatformNET;
using DgnElement = Bentley.DgnPlatformNET.Elements.Element;
using Alignment = Bentley.CifNET.GeometryModel.SDK.Alignment;

namespace Mutiny.CivilJson.OpenRoads;

[AddInAttribute(MdlTaskID = "MutinyOpenRoads")]
public sealed class JsonAddin : AddIn
{
    private JsonAddin(IntPtr handle) : base(handle) { }
    protected override int Run(string[] args) => 0;

    public static void Import(string arguments) => Guard(() =>
    {
        var axes = Desktop.Open();
        if (axes == null) return;
        var model = ActivePlan();
        if (model.IsReadOnly) throw new InvalidOperationException("Select a writable civil plan.");
        string feature = string.IsNullOrWhiteSpace(arguments) ? @"Alignment\Geom_Baseline" : arguments.Trim().Trim('"');
        // Resolve all geometry before opening an edit. Avoid a partial batch on unsupported inputs.
        var plans = axes.Select(axis => new {
            Axis = axis, Geometry = CivilGeometry.PlanGeometry(axis),
            Profiles = axis.Profiles.Select(p => new {
                p.Name, Geometry = CivilGeometry.VerticalGeometry(p, axis.StartStation)
            }).ToArray()
        }).ToArray();
        WithConnection(con =>
        {
            var sdk = new NativeWriter(con);
            var existing = new HashSet<string>(sdk.Model.Alignments.Select(a => a.Name), StringComparer.OrdinalIgnoreCase);
            foreach (var axis in axes)
                if (!existing.Add(axis.Name)) throw new InvalidOperationException("Alignment already exists in this model: " + axis.Name);
            con.StartTransientMode();
            foreach (var p in plans)
            {
                var alignment = sdk.AddRoad(p.Axis, p.Geometry, feature);
                for (int i = 0; i < p.Profiles.Length; i++)
                    sdk.AddProfile(alignment, p.Profiles[i].Name, p.Profiles[i].Geometry, feature, i == 0);
            }
            con.PersistTransients();
        });
        MessageBox.Show($"Created {axes.Count} alignment(s) and {axes.Sum(a => a.Profiles.Count)} profile(s).", Title);
    });

    public static void Export(string arguments) => Guard(() =>
    {
        var model = ActivePlan();
        var selection = SelectedIds(model);
        var axes = new List<Axis>();
        WithConnection(con =>
        {
            var geometry = con.GetActiveGeometricModel() ?? throw new InvalidOperationException("The current plan has no civil geometry.");
            foreach (var road in geometry.Alignments)
            {
                if (!road.IsFinalElement || road.IsIntervalAlignment) continue;
                var id = road.Element?.ElementId.ToString();
                if (id == null || (selection.Count > 0 && !selection.Contains(id))) continue;
                axes.Add(ReadAxis(road, model, id));
            }
        });
        if (selection.Count > 0 && axes.Count != selection.Count)
            throw new InvalidDataException("Select only final civil alignments in the active plan. Interval alignments cannot be exported.");
        if (axes.Count == 0) throw new InvalidDataException("No final alignments found.");
        Desktop.Save(axes);
    });

    private static Axis ReadAxis(Alignment road, DgnModel model, string id)
    {
        if (road.Stationing?.StationEquations?.Any() == true)
            throw new InvalidDataException(road.Name + " uses station equations. Export continuous alignments only.");
        double station = road.Stationing?.GetStationRegionFromDistanceAlong(0).Station ?? 0;
        string source = Path.GetFileName(model.GetDgnFile().GetFileName());
        string sourceId = model.GetModelId() + "/" + id;
        var axis = new Axis {
            Id = Contract.StableId("ORD", source, sourceId), Name = road.Name,
            SourceModel = source, StartStation = station, FeatureDefinition = road.FeatureDefinition?.Name ?? "",
            CustomData = new GridInfo { SourceId = sourceId },
            Entities = CivilGeometry.ReadPlan(road.LinearGeometry).ToList()
        };
        var active = road.ActiveProfile;
        foreach (var p in road.Profiles.OrderByDescending(p => active != null && active.Name == p.Name))
        {
            if (p.ProfileGeometry == null) throw new InvalidDataException("Missing profile geometry on " + road.Name);
            axis.Profiles.Add(new VerticalProfile {
                Name = p.Name, Id = Contract.StableId(axis.Id, p.Element?.ElementId.ToString() ?? p.Name),
                Entities = CivilGeometry.ReadProfile(p.ProfileGeometry, station).ToList()
            });
        }
        return axis;
    }

    private static HashSet<string> SelectedIds(DgnModel model)
    {
        var ids = new HashSet<string>();
        uint count = SelectionSetManager.NumSelected();
        for (uint i = 0; i < count; ++i)
        {
            DgnElement element = null!;
            DgnModelRef owner = null!;
            SelectionSetManager.GetElement(i, ref element, ref owner);
            if (owner == null || element == null || owner.IsDgnAttachment || !model.GetModelId().Equals(owner.GetDgnModel().GetModelId()))
                throw new InvalidOperationException("Select alignments from the active model only.");
            ids.Add(element.ElementId.ToString());
        }
        return ids;
    }

    private static DgnModel ActivePlan()
    {
        var model = Session.Instance.GetActiveDgnModel() ?? throw new InvalidOperationException("First open a civil plan.");
        var info = model.GetModelInfo();
        if (model.Is3d || !(info.UorPerMeter > 0) || Math.Abs(info.UorPerMaster / info.UorPerMeter - 1) > 1e-9)
            throw new InvalidOperationException("Use a 2D plan with master units set to metres.");
        return model;
    }

    private static void WithConnection(Action<ConsensusConnectionEdit> action)
    {
        using var con = ConsensusConnectionEdit.GetActive() ?? throw new InvalidOperationException("Open an OpenRoads model.");
        try { action(con); }
        finally { con.Close(); }
    }

    private const string Title = "MutinyBIM Civil JSON";
    private static void Guard(Action action)
    {
        try { action(); }
        catch (Exception error) { MessageBox.Show(error.GetBaseException().Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error); }
    }
}
