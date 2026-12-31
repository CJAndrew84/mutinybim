// SPDX-License-Identifier: Apache-2.0
using System;
using System.Collections.Generic;
using System.IO;
using static System.Math;

namespace Mutiny.CivilJson;

public static partial class Contract
{
    private const double Tolerance = 0.0005;
    private const double Circle = 2 * PI;

    internal static void Check(bool valid, string message)
    {
        if (!valid) throw new InvalidDataException(message);
    }

    private static bool Valid(double v) => Abs(v) <= 1e10;
    private static double Norm(double x, double y) => Sqrt(x * x + y * y);
    private static double Distance(Point a, Point b) => Norm(a.X - b.X, a.Y - b.Y);
    private static bool Near(double a, double b) => Abs(a - b) <= Tolerance;
    private static bool Finite(Point? p) => p != null && Valid(p.X) && Valid(p.Y) && Valid(p.Z);
    private static Point At(Point a, double heading, double distance) =>
        new(a.X + distance * Cos(heading), a.Y + distance * Sin(heading));

    private static void Points(Segment s, Point? previous)
    {
        Check(Finite(s.StartPoint) && Finite(s.EndPoint), "Specify finite start and end coordinates.");
        if (previous != null) Check(Distance(previous, s.StartPoint) <= Tolerance, "Disconnected elements.");
        Check(Valid(s.Length) && Valid(s.Radius) && Valid(s.SweepAngle), "Invalid element dimensions.");
    }

    private static void CheckPoint(Point? given, Point actual, string label)
    {
        Check(Finite(actual) && (given == null || Distance(given, actual) <= Tolerance), label + " disagrees with the geometry.");
    }

    // Integrate a linearly varying curvature with composite Simpson quadrature.
    // Headings in this calculation are measured counter-clockwise from east.
    private static Point Spiral(double start, double end, double length, double distance)
    {
        const int n = 256;
        double x = 0, y = 0;
        for (int k = 0; k <= n; k++)
        {
            double s = distance * k / n;
            double angle = s * (start + (end - start) * s / (2 * length));
            int w = k == 0 || k == n ? 1 : (k % 2 == 0 ? 2 : 4);
            x += w * Cos(angle);
            y += w * Sin(angle);
        }
        return new Point(x * distance / (3 * n), y * distance / (3 * n));
    }

    private static void Plan(Segment s, double station)
    {
        var a = s.StartPoint;
        double dx = s.EndPoint.X - a.X, dy = s.EndPoint.Y - a.Y;
        double chord = Norm(dx, dy), heading = Atan2(dy, dx), turn = 0;
        Check(chord > 1e-7, "Zero chord. Split full circles into separate arcs.");
        double length;
        Point mid;
        switch (s.EntityType)
        {
            case "Tangent":
                length = chord;
                mid = new Point(a.X + dx / 2, a.Y + dy / 2);
                break;
            case "Arc":
                Check(s.Radius > 0 && chord <= 2 * s.Radius + 1e-7, "Arc radius is incompatible with the chord.");
                double minor = 2 * Asin(Min(1, chord / (2 * s.Radius)));
                turn = (s.Clockwise ? -1 : 1) * (Abs(s.SweepAngle) > PI ? Circle - minor : minor);
                heading -= turn / 2;
                length = Abs(turn) * s.Radius;
                var centre = At(a, heading + Sign(turn) * PI / 2, s.Radius);
                CheckPoint(s.CenterPoint, centre, "Arc centre");
                s.CenterPoint = centre;
                mid = At(a, heading + turn / 4, 2 * s.Radius * Sin(Abs(turn) / 4));
                break;
            case "Spiral":
                Check(s.SpiralDefinition == "Clothoid" && (s.SpiralDirection == "cw" || s.SpiralDirection == "ccw"),
                    "Clothoids require a cw or ccw direction.");
                Check(s.Length > 0 && s.Length <= 100000 && Valid(s.RadiusStart) && Valid(s.RadiusEnd) &&
                    s.RadiusStart >= 0 && s.RadiusEnd >= 0 && s.RadiusStart != s.RadiusEnd, "Invalid clothoid length or radii.");
                s.Clockwise = s.SpiralDirection == "cw";
                double sign = s.Clockwise ? -1 : 1;
                double k0 = s.RadiusStart == 0 ? 0 : sign / s.RadiusStart;
                double k1 = s.RadiusEnd == 0 ? 0 : sign / s.RadiusEnd;
                s.Radius = 1 / Max(Abs(k0), Abs(k1));
                length = s.Length;
                turn = (k0 + k1) * length / 2;
                Check(Abs(turn) >= 1e-10 && Abs(turn) < PI - 1e-8, "Clothoid deflection outside (0, 180) degrees.");
                var end = Spiral(k0, k1, length, length);
                Check(Abs(chord - Norm(end.X, end.Y)) <= 1e-6, "Clothoid length, radii and endpoints disagree.");
                heading -= Atan2(end.Y, end.X);
                var half = Spiral(k0, k1, length, length / 2);
                mid = At(a, heading + Atan2(half.Y, half.X), Norm(half.X, half.Y));
                break;
            default:
                throw new InvalidDataException("Unsupported plan entity " + s.EntityType + ".");
        }
        if (Abs(Sin(turn)) > 1e-12)
        {
            double t = (dx * Sin(heading + turn) - dy * Cos(heading + turn)) / Sin(turn);
            s.PI = At(a, heading, t);
        }
        CheckPoint(s.MidPoint, mid, "Horizontal midpoint");
        Check(s.Length == 0 || Near(s.Length, length), "Plan length disagrees with coordinates.");
        Check(s.SweepAngle == 0 || Abs(Abs(s.SweepAngle) - Abs(turn)) < 1e-6, "Plan sweep disagrees with coordinates.");
        s.MidPoint = mid;
        s.Length = length;
        s.StartStation = station;
        s.EndStation = station + length;
        s.SweepAngle = Abs(turn);
        s.StartDirection = ((PI / 2 - heading) % Circle + Circle) % Circle;
    }

    private static void Elevation(Segment s, double station)
    {
        var a = s.StartPoint;
        var b = s.EndPoint;
        double length = b.X - a.X;
        Check(length > 0 && Near(a.X, station), "Profile must increase with continuous stationing from the road start.");
        Check(s.Length == 0 || Near(s.Length, length), "Vertical length must be measured in horizontal chainage.");
        s.StartStation = a.X;
        s.EndStation = b.X;
        s.Length = length;
        if (s.EntityType == "Tangent")
        {
            s.GradeIn = s.GradeOut = (b.Y - a.Y) / length;
        }
        else if (s.EntityType == "ParabolaSymmetric")
        {
            var p = s.PVI ?? throw new InvalidDataException("Missing vertical intersection point.");
            Check(Finite(p) && Near(p.X, a.X + length / 2), "A symmetric parabola requires a centred PVI.");
            double g0 = (p.Y - a.Y) * 2 / length, g1 = (b.Y - p.Y) * 2 / length;
            var mid = new Point(a.X + length / 2, (a.Y + 2 * p.Y + b.Y) / 4);
            CheckPoint(s.MidPoint, mid, "Parabola midpoint");
            s.MidPoint = mid;
            s.GradeIn = g0;
            s.GradeOut = g1;
        }
        else throw new InvalidDataException("Unsupported profile entity " + s.EntityType + ".");
        Check(Valid(s.GradeIn) && Valid(s.GradeOut), "Profile grade out of range.");
    }

    private static double Chain(List<Segment> rows, double start, bool vertical, string name)
    {
        Check(rows != null && rows.Count > 0 && rows.Count <= (vertical ? 1000 : 499), name + " has an invalid entity count.");
        Segment? last = null;
        double station = start;
        int i = 0;
        foreach (var s in rows!)
        {
            i++;
            try
            {
                if (s == null) throw new InvalidDataException("Missing entity.");
                Points(s, last?.EndPoint);
                if (vertical)
                {
                    Elevation(s, station);
                    if (last != null && (s.EntityType != "Tangent" || last.EntityType != "Tangent"))
                        Check(Abs(last.GradeOut - s.GradeIn) <= 1e-6, "Vertical curve does not meet its adjoining grade.");
                }
                else Plan(s, station);
                station = s.EndStation;
                last = s;
            }
            catch (InvalidDataException ex) { throw new InvalidDataException($"{name}, element {i}. {ex.Message}", ex); }
        }
        return station;
    }
}
