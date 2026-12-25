// SPDX-License-Identifier: Apache-2.0
using System;
using System.Globalization;
using System.IO;
using System.Linq;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;
using Autodesk.Civil;
using Autodesk.Civil.DatabaseServices;
using Profile = Autodesk.Civil.DatabaseServices.Profile;

namespace Mutiny.CivilJson.Civil3D;

internal static class NativeReader
{
    private static Point XY(Point2d point) => new(point.X, point.Y);

    internal static Axis Read(Transaction tr, Alignment road, string fileName, Action<string> report)
    {
        if (road.StationEquations.Count != 0)
            throw new InvalidDataException($"{road.Name} uses station equations. Export requires continuous chainage.");
        var source = Identity.Read(tr, road, 6);
        var axis = new Axis
        {
            Name = road.Name, Id = source?[0] ?? Identity.NativeId(road), SourceModel = source?[1] ?? fileName,
            StartStation = road.StartingStation, EndStation = road.EndingStation, Length = road.Length,
            CustomData = new GridInfo
            {
                SourceId = source?[2] ?? road.Handle.ToString(), CRS = source?[3] ?? "", VerticalDatum = source?[4] ?? "",
                GridScale = source == null ? 1 : double.Parse(source[5], CultureInfo.InvariantCulture)
            }
        };

        // Database order can differ from chainage after Civil 3D edits. Fail on detached pieces.
        var entities = road.Entities;
        for (int i = 0; i < entities.Count; i++)
        {
            var entity = entities.GetEntityByOrder(i);
            for (int j = 0; j < entity.SubEntityCount; j++)
                axis.Entities.Add(Horizontal(road, entity[j]));
        }

        foreach (ObjectId id in road.GetProfileIds())
        {
            var native = (Profile)tr.GetObject(id, OpenMode.ForRead);
            if (native.ProfileType != ProfileType.FG)
            {
                report($"Excluding {native.Name} ({native.ProfileType}). Only design profiles are exported.");
                continue;
            }
            var profile = new VerticalProfile
            {
                Name = native.Name, Id = Identity.Read(tr, native, 1)?[0] ?? Identity.NativeId(native), AlignmentId = axis.Id,
                StartStation = native.StartingStation, EndStation = native.EndingStation
            };
            foreach (var part in native.Entities.Cast<ProfileEntity>().OrderBy(value => value.StartStation))
            {
                var item = new Segment
                {
                    StartPoint = new Point(part.StartStation, part.StartElevation),
                    EndPoint = new Point(part.EndStation, part.EndElevation)
                };
                if (part is ProfileTangent) item.EntityType = "Tangent";
                else if (part is ProfileParabolaSymmetric curve)
                {
                    item.EntityType = "ParabolaSymmetric";
                    item.PVI = new Point(curve.PVIStation, curve.PVIElevation);
                    item.MidPoint = new Point(curve.PVIStation, native.ElevationAt(curve.PVIStation));
                }
                else throw new InvalidDataException($"Unsupported {part.EntityType} on profile '{native.Name}'.");
                profile.Entities.Add(item);
            }
            axis.Profiles.Add(profile);
        }
        if (axis.Profiles.Count == 0)
            report($"Exporting '{road.Name}' as a horizontal alignment only.");
        return axis;
    }

    private static double Radius(double radius) =>
        double.IsPositiveInfinity(radius) || radius == double.MaxValue ? 0 : Math.Abs(radius);

    private static Segment Horizontal(Alignment road, AlignmentSubEntity part)
    {
        double x = 0, y = 0;
        road.PointLocation((part.StartStation + part.EndStation) / 2, 0, ref x, ref y);
        var item = new Segment
        {
            StartPoint = XY(part.StartPoint), EndPoint = XY(part.EndPoint), MidPoint = new Point(x, y),
            Length = part.Length, StartStation = part.StartStation, EndStation = part.EndStation
        };
        switch (part)
        {
            case AlignmentSubEntityLine:
                item.EntityType = "Tangent";
                break;
            case AlignmentSubEntityArc arc:
                item.EntityType = "Arc";
                item.Radius = arc.Radius;
                item.CenterPoint = XY(arc.CenterPoint);
                item.Clockwise = arc.Clockwise;
                item.SweepAngle = part.Length / arc.Radius;
                break;
            case AlignmentSubEntitySpiral spiral when spiral.SpiralDefinition == SpiralType.Clothoid:
                item.EntityType = "Spiral";
                item.RadiusStart = Radius(spiral.RadiusIn);
                item.RadiusEnd = Radius(spiral.RadiusOut);
                item.Clockwise = spiral.Direction == SpiralDirectionType.DirectionRight;
                item.SpiralDirection = item.Clockwise ? "cw" : "ccw";
                item.SpiralDefinition = "Clothoid";
                break;
            default:
                throw new InvalidDataException($"Unsupported plan geometry on '{road.Name}' at {part.StartStation:F3} m.");
        }
        return item;
    }
}
