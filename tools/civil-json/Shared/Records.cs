// SPDX-License-Identifier: Apache-2.0
using System;
using System.Collections.Generic;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Mutiny.CivilJson;

/// <summary>Horizontal XY is grid easting/northing. Vertical XY is chainage/level. All linear values are metres.</summary>
public sealed class Point
{
    public double X { get; }
    public double Y { get; }
    public double Z { get; }
    [JsonConstructor]
    public Point(double X, double Y, double Z = 0) { this.X = X; this.Y = Y; this.Z = Z; }
}

public abstract class Extensible
{
    // Keep additional attributes in JSON-to-JSON tools. Never instantiate a type named in a file.
    [JsonExtensionData] public IDictionary<string, JToken>? Extra { get; set; }
}

public sealed class Segment : Extensible
{
    public string Id { get; set; } = "";
    public string EntityType { get; set; } = "";
    public Point StartPoint { get; set; } = null!;
    public Point EndPoint { get; set; } = null!;
    public Point? MidPoint { get; set; }
    public Point? CenterPoint { get; set; }
    public Point? PI { get; set; }
    public Point? PVI { get; set; }
    public double StartStation { get; set; }
    public double EndStation { get; set; }
    public double Length { get; set; }
    public double Radius { get; set; }
    public double StartDirection { get; set; }
    public double SweepAngle { get; set; }
    public bool Clockwise { get; set; }
    public double RadiusStart { get; set; }
    public double RadiusEnd { get; set; }
    public string SpiralDefinition { get; set; } = "";
    public string SpiralDirection { get; set; } = "";
    public double GradeIn { get; set; }
    public double GradeOut { get; set; }
}

public sealed class VerticalProfile : Extensible
{
    public string Id { get; set; } = "";
    public string AlignmentId { get; set; } = "";
    public string Name { get; set; } = "";
    public double StartStation { get; set; }
    public double EndStation { get; set; }
    public double Length { get; set; }
    public List<Segment> Entities { get; set; } = new();
}

public sealed class GridInfo : Extensible
{
    public string SourceId { get; set; } = "";
    public string Units { get; set; } = "m";
    public string CRS { get; set; } = "";
    public string VerticalDatum { get; set; } = "";
    public double GridScale { get; set; } = 1;
    public string Bearing { get; set; } = "clockwise from grid north, radians";
}

public sealed class Axis : Extensible
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string SourceModel { get; set; } = "";
    public string AlignmentType { get; set; } = "Centerline";
    public string FeatureDefinition { get; set; } = "Road centreline";
    public double StartStation { get; set; }
    public double EndStation { get; set; }
    public double Length { get; set; }
    public List<Segment> Entities { get; set; } = new();
    public List<VerticalProfile> Profiles { get; set; } = new();
    public GridInfo CustomData { get; set; } = new();
}
