// SPDX-License-Identifier: Apache-2.0
using System;
using System.Globalization;
using System.IO;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;
using Autodesk.Civil;
using Autodesk.Civil.ApplicationServices;
using Autodesk.Civil.DatabaseServices;
using Autodesk.Civil.Settings;
using Profile = Autodesk.Civil.DatabaseServices.Profile;

namespace Mutiny.CivilJson.Civil3D;

internal static class NativeWriter
{
    private static Point3d Plan(Point p) => new(p.X, p.Y, 0);
    private static Point2d Vertical(Point p) => new(p.X, p.Y);

    internal static void Create(Transaction tr, CivilDocument civil, Axis axis)
    {
        var layers = civil.Settings.DrawingSettings.ObjectLayerSettings;
        var plan = civil.Settings.GetSettings<SettingsCmdCreateAlignmentEntities>().StyleSettings;

        var id = Alignment.Create(civil, axis.Name, ObjectId.Null,
            layers.GetObjectLayerSetting(SettingsObjectLayerType.Alignment).LayerId,
            plan.AlignmentStyleId.Value, plan.AlignmentLabelSetId.Value);
        var road = (Alignment)tr.GetObject(id, OpenMode.ForWrite);
        foreach (var segment in axis.Entities) Append(road.Entities, segment);

        road.ReferencePointStation += axis.StartStation - road.StartingStation;
        Check(road.StartingStation, axis.StartStation, "start station");
        Check(road.EndingStation, axis.EndStation, "end station");
        foreach (var segment in axis.Entities)
        {
            CheckPlan(road, segment.StartStation, segment.StartPoint);
            CheckPlan(road, (segment.StartStation + segment.EndStation) / 2, segment.MidPoint!);
        }
        CheckPlan(road, road.EndingStation, axis.Entities[^1].EndPoint);
        var info = axis.CustomData;
        Identity.Attach(tr, road, axis.Id, axis.SourceModel, info.SourceId, info.CRS, info.VerticalDatum,
            info.GridScale.ToString("R", CultureInfo.InvariantCulture));

        if (axis.Profiles.Count == 0) return;
        var vertical = civil.Settings.GetSettings<SettingsCmdCreateProfileLayout>().StyleSettings;
        foreach (var profile in axis.Profiles)
        {
            var profileId = Profile.CreateByLayout(profile.Name, id,
                layers.GetObjectLayerSetting(SettingsObjectLayerType.Profile).LayerId,
                vertical.ProfileStyleId.Value, vertical.ProfileLabelSetId.Value);
            var native = (Profile)tr.GetObject(profileId, OpenMode.ForWrite);
            foreach (var segment in profile.Entities)
            {
                var a = Vertical(segment.StartPoint);
                var b = Vertical(segment.EndPoint);
                switch (segment.EntityType)
                {
                    case "Tangent":
                        native.Entities.AddFixedTangent(a, b);
                        break;
                    case "ParabolaSymmetric":
                        native.Entities.AddFixedSymmetricParabolaByThreePoints(a, Vertical(segment.MidPoint!), b);
                        break;
                    default: throw new InvalidDataException($"Unsupported profile entity {segment.EntityType}.");
                }
            }
            foreach (var segment in profile.Entities)
            {
                CheckLevel(native, segment.StartPoint);
                var a = segment.StartPoint;
                var b = segment.EndPoint;
                CheckLevel(native, segment.EntityType == "Tangent"
                    ? new Point((a.X + b.X) / 2, (a.Y + b.Y) / 2)
                    : segment.MidPoint!);
            }
            CheckLevel(native, profile.Entities[^1].EndPoint);
            Identity.Attach(tr, native, profile.Id);
        }
    }

    private static void Append(AlignmentEntityCollection parts, Segment s)
    {
        var a = Plan(s.StartPoint);
        var b = Plan(s.EndPoint);
        bool first = parts.Count == 0;
        switch (s.EntityType)
        {
            case "Tangent":
                if (first) parts.AddFixedLine(a, b);
                else parts.AddFixedLine(parts.LastEntity, a, b);
                break;
            case "Arc":
                if (first)
                {
                    if (s.SweepAngle > Math.PI) throw new InvalidDataException("Split an initial major arc before import.");
                    parts.AddFixedCurve(a, b, s.Radius, s.Clockwise);
                }
                else parts.AddFixedCurve(parts.LastEntity, a, Plan(s.MidPoint!), b);
                break;
            case "Spiral":
                if (first || s.PI == null)
                    throw new InvalidDataException("A clothoid needs a preceding entity and an intersection of its tangents.");
                var pi = Plan(s.PI);
                if (s.RadiusStart > 0 && s.RadiusEnd > 0)
                    parts.AddFixedSpiral(parts.LastEntity, a, pi, s.RadiusStart, s.RadiusEnd, s.Length, s.Clockwise, SpiralType.Clothoid);
                else
                    parts.AddFixedSpiral(parts.LastEntity, a, pi, Math.Max(s.RadiusStart, s.RadiusEnd), s.Length,
                        s.RadiusStart == 0 ? SpiralCurveType.InCurve : SpiralCurveType.OutCurve, s.Clockwise, SpiralType.Clothoid);
                break;
            default: throw new InvalidDataException($"Unsupported plan entity {s.EntityType}.");
        }
    }

    // Verify geometry on the civil objects before the command's one transaction can commit.
    private static void CheckPlan(Alignment road, double station, Point expected)
    {
        double x = 0, y = 0;
        road.PointLocation(station, 0, ref x, ref y);
        Check(x, expected.X, $"easting at {station:F3}");
        Check(y, expected.Y, $"northing at {station:F3}");
    }

    private static void CheckLevel(Profile profile, Point expected) =>
        Check(profile.ElevationAt(expected.X), expected.Y, $"{profile.Name} level at {expected.X:F3}");

    private static void Check(double actual, double expected, string field)
    {
        if (!double.IsFinite(actual) || Math.Abs(actual - expected) > .001)
            throw new InvalidDataException($"Civil 3D {field} differs from JSON. Expected {expected:F4}, read {actual:F4}.");
    }
}
