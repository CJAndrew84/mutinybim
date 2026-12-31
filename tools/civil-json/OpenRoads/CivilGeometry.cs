// SPDX-License-Identifier: Apache-2.0
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bentley.CifNET.LinearGeometry;
using DPoint3d = Bentley.GeometryNET.DPoint3d;

namespace Mutiny.CivilJson.OpenRoads;

// Civil SDK geometry uses metres. Profile X is distance along the horizontal
// element, whereas the exchange file uses absolute chainage.
internal static class CivilGeometry
{
    private const double Tolerance = .001;
    private static Point Grid(DPoint3d p) => new(p.X, p.Y);
    private static DPoint3d Plan(Point p) => new(p.X, p.Y, 0);
    private static bool Close(double a, double b) => Math.Abs(a - b) <= Tolerance;
    private static bool At(DPoint3d a, DPoint3d b) => Close(a.X, b.X) && Close(a.Y, b.Y);

    public static LinearElement PlanGeometry(Axis axis)
    {
        var pieces = axis.Entities.Select(MakeSegment).ToArray();
        return pieces.Length == 1 ? pieces[0] : new LinearComplex(pieces);
    }

    private static LinearElement MakeSegment(Segment segment)
    {
        DPoint3d a = Plan(segment.StartPoint), b = Plan(segment.EndPoint);
        var hand = segment.Clockwise ? Hand.Clockwise : Hand.CounterClockwise;
        LinearElement value;
        switch (segment.EntityType)
        {
            case "Tangent":
                value = new Line(a, b);
                break;
            case "Arc":
                if (segment.CenterPoint == null) throw new InvalidDataException("Missing arc centre.");
                value = Arc(Plan(segment.CenterPoint), a, b, hand);
                break;
            case "Spiral":
                if (segment.SpiralDefinition != "Clothoid") throw new InvalidDataException("Only clothoids are supported.");
                // Ask the SDK for its own angle convention.
                double angle = segment.StartDirection;
                var tangent = new Line(new DPoint3d(0, 0), new DPoint3d(Math.Sin(angle), Math.Cos(angle)));
                value = new Spiral(a, segment.RadiusStart, segment.RadiusEnd, segment.Length,
                    tangent.Direction, SpiralType.Clothoid, hand);
                break;
            default:
                throw new InvalidDataException("Unsupported horizontal segment " + segment.EntityType);
        }
        if (!At(value.StartPoint.Coordinates, a) || !At(value.EndPoint.Coordinates, b)
            || !Close(value.Length, segment.Length)
            || (segment.MidPoint != null && !At(value.GetPointAtDistanceOffset(value.Length / 2, 0).Coordinates, Plan(segment.MidPoint))))
            throw new InvalidDataException($"OpenRoads could not reproduce the {segment.EntityType} at Ch. {segment.StartStation:F3} within 1 mm.");
        return value;
    }

    private static CircularArc Arc(DPoint3d centre, DPoint3d a, DPoint3d b, Hand hand)
    {
        // This SDK factory was renamed between releases.
        var signature = new[] { typeof(DPoint3d), typeof(DPoint3d), typeof(DPoint3d), typeof(Hand) };
        var create = typeof(CircularArc).GetMethod("CreateByCenterStartPointEndPointRotationDirection", signature)
            ?? typeof(CircularArc).GetMethod("Create7", signature)
            ?? throw new MissingMethodException("OpenRoads circular arc factory missing.");
        return create.Invoke(null, new object[] { centre, a, b, hand }) as CircularArc
            ?? throw new InvalidDataException("OpenRoads rejected the arc.");
    }

    public static ProfileElement VerticalGeometry(VerticalProfile profile, double origin)
    {
        DPoint3d Local(Point p) => new(p.X - origin, p.Y, 0);
        ProfileElement Create(Segment segment)
        {
            DPoint3d a = Local(segment.StartPoint), b = Local(segment.EndPoint);
            if (segment.EntityType == "Tangent") return new ProfileLine(a, b);
            if (segment.EntityType != "ParabolaSymmetric" || segment.PVI == null)
                throw new InvalidDataException("A symmetric parabola needs a PVI.");
            var pvi = Local(segment.PVI);
            var candidates = ProfileParabolaConstructor.CreateTangentParabolaTwoLinesByLength(
                new ProfileLine(a, pvi), new ProfileLine(pvi, b), b.X - a.X);
            var curve = candidates?.FirstOrDefault(c => c != null
                && At(c.StartPoint.Coordinates, a) && At(c.EndPoint.Coordinates, b)
                && At(c.VPIPoint, pvi) && Close(c.StartSlope, segment.GradeIn)
                && Close(c.EndSlope, segment.GradeOut));
            if (curve == null)
                throw new InvalidDataException($"OpenRoads rejected the curve at Ch. {segment.PVI.X:F3}.");
            return curve;
        }
        var pieces = profile.Entities.Select(Create).ToArray();
        return pieces.Length == 1 ? pieces[0] : new ProfileComplex(pieces);
    }

    public static IEnumerable<Segment> ReadPlan(LinearElement geometry)
    {
        if (geometry is LinearComplex complex)
        {
            foreach (var part in complex.GetSubLinearElements())
                foreach (var item in ReadPlan(part)) yield return item;
            yield break;
        }
        var a = geometry.StartPoint.Coordinates;
        var b = geometry.EndPoint.Coordinates;
        var mid = geometry.GetPointAtDistanceOffset(geometry.Length / 2, 0).Coordinates;
        var segment = new Segment { StartPoint = Grid(a), EndPoint = Grid(b), MidPoint = Grid(mid), Length = geometry.Length };
        switch (geometry)
        {
            case Line:
                segment.EntityType = "Tangent";
                break;
            case CircularArc arc:
                segment.EntityType = "Arc";
                segment.Clockwise = (mid.X - a.X) * (b.Y - a.Y) < (mid.Y - a.Y) * (b.X - a.X);
                segment.Radius = Math.Abs(arc.Radius);
                segment.CenterPoint = Grid(arc.CenterPoint);
                segment.SweepAngle = geometry.Length / segment.Radius;
                break;
            case Spiral spiral when spiral.SpiralType == SpiralType.Clothoid:
                segment.EntityType = "Spiral";
                segment.Clockwise = spiral.Hand == Hand.Clockwise;
                segment.SpiralDefinition = "Clothoid";
                segment.SpiralDirection = segment.Clockwise ? "cw" : "ccw";
                segment.RadiusStart = Radius(spiral.StartRadius);
                segment.RadiusEnd = Radius(spiral.EndRadius);
                break;
            default:
                throw new InvalidDataException("Unsupported horizontal geometry " + geometry.GetType().Name);
        }
        yield return segment;
    }

    private static double Radius(double r) => double.IsInfinity(r) || Math.Abs(r) == double.MaxValue ? 0 : Math.Abs(r);

    public static IEnumerable<Segment> ReadProfile(ProfileElement geometry, double origin)
    {
        Point Station(DPoint3d p) => new(origin + p.X, p.Y);
        if (geometry is ProfileComplex complex)
        {
            foreach (var part in complex.GetSubProfileElements())
                foreach (var item in ReadProfile(part, origin)) yield return item;
            yield break;
        }
        var a = geometry.StartPoint.Coordinates;
        var b = geometry.EndPoint.Coordinates;
        var segment = new Segment { StartPoint = Station(a), EndPoint = Station(b) };
        if (geometry is ProfileLine) segment.EntityType = "Tangent";
        else if (geometry is ProfileParabola parabola && Close(parabola.VPIPoint.X, (a.X + b.X) / 2))
        {
            segment.EntityType = "ParabolaSymmetric";
            segment.PVI = Station(parabola.VPIPoint);
            segment.MidPoint = Station(parabola.GetPointAtX(parabola.VPIPoint.X).Coordinates);
            segment.GradeIn = parabola.StartSlope;
            segment.GradeOut = parabola.EndSlope;
        }
        else throw new InvalidDataException("Unsupported vertical geometry at " + (origin + a.X) + ". Use profile lines and symmetric parabolas.");
        yield return segment;
    }
}
