// SPDX-License-Identifier: Apache-2.0
using Mutiny.CivilJson;
using Newtonsoft.Json.Linq;

static void Require(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}

var fixture = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "MillLane.json"));
var rows = Contract.Read(fixture);
var main = rows.Single(a => a.Name == "Dale Road");
var side = rows.Single(a => a.Name == "Mill Lane");
var pvi = main.Profiles.Single().Entities.Single(e => e.EntityType == "ParabolaSymmetric");
var bend = side.Entities.Single(e => e.EntityType == "Arc");
Require(main.StartStation == 1080 && main.EndStation == 1320, "Through stationing");
Require(pvi.MidPoint?.Y == 100 && pvi.MidPoint.X == 1200 && pvi.PVI?.Y == 99.9325, "Sag curve");
Require(side.Entities.First().StartPoint is { X: 425000, Y: 370000 }
    && side.Profiles.Single().Entities.First().StartPoint is { X: 0, Y: 100 }, "Junction tie");
Require(Math.Abs(side.Length - 76.429398242) < 1e-7 && bend.Clockwise && Math.Abs(bend.Radius - 170) < 1e-6, "Mill Lane arc");
var copy = Contract.Read(Contract.Write(rows));
Require(copy[1].Id == side.Id && copy[0].Profiles[0].Id == main.Profiles[0].Id, "Lost IDs");

var array = JArray.Parse(fixture);
var project = new JObject {
    ["modelId"] = "test", ["revision"] = 7,
    ["civilExchange"] = new JObject {
        ["format"] = "MutinyBIM.Civil", ["version"] = "1.0.0", ["projectId"] = "test", ["revision"] = 7,
        ["coordinates"] = new JObject { ["units"] = "m" },
        ["corridors"] = new JArray(array.Select(r => new JObject { ["alignment"] = r }))
    }
};
Require(Contract.Read(project.ToString()).Count == 2, "Full project");
Require(Contract.Read(project["civilExchange"]!.ToString()).Count == 2, "Civil view");
project["revision"] = 8;
void Reject(string bad, string label)
{
    try { Contract.Read(bad); }
    catch (InvalidDataException) { return; }
    throw new Exception("Accepted " + label);
}
Reject(project.ToString(), "stale project");
void Bad(string path, JToken value)
{
    var sample = JArray.Parse(fixture);
    sample.SelectToken(path, true)!.Replace(value);
    Reject(sample.ToString(), path);
}
Bad("[0].CustomData.Units", "ft");
Bad("[1].Entities[1].Radius", 240);
Bad("[1].Entities[1].Clockwise", false);
Bad("[1].Entities[1].StartPoint.Y", 370032);
Bad("[1].Entities[2].StartStation", 4);
Bad("[1].Entities[2].EntityType", "Spline");
Bad("[0].Profiles[0].Entities[1].PVI.Y", 101);
Bad("[0].Profiles[0].Entities[2].EndPoint.X", 1300);
Bad("[1].Id", main.Id);
Bad("[1].Name", main.Name);

// A newly authored desktop axis has no derived fields or sample lines.
var native = new Axis {
    Name = "Desktop test", SourceModel = "test", StartStation = 53,
    Entities = new() {
        new() { EntityType = "Arc", StartPoint = new(0, 0), EndPoint = new(10, 10), Radius = 10, Clockwise = false }
    }
};
var desktop = Contract.Read(Contract.Write(new() { native })).Single();
Require(desktop.Profiles.Count == 0 && Math.Abs(desktop.Length - 5 * Math.PI) < 1e-8
    && Math.Abs(desktop.Entities[0].CenterPoint!.Y - 10) < 1e-8, "Horizontal-only arc");

// Reference endpoint from Fresnel integrals for a 10 m transition from straight to R20.
var spiral = new Segment { EntityType = "Spiral", StartPoint = new(0, 0),
    EndPoint = new(9.93768058429589, 0.82962048537095), RadiusEnd = 20,
    SpiralDefinition = "Clothoid", SpiralDirection = "ccw", Length = 10 };
native.Entities = new() { spiral };
Contract.Read(Contract.Write(new() { native }));
Require(Math.Abs(spiral.StartDirection - Math.PI / 2) < 1e-8 && spiral.PI != null && spiral.MidPoint != null, "Spiral");
Console.WriteLine("PASS · Mill Lane, envelope, IDs, geometry, horizontal-only and rejection checks");
if (args.Length > 2) throw new ArgumentException("Expected [input.json [output.json]]");
if (args.Length > 0)
{
    var records = Contract.ReadFile(args[0]);
    foreach (var road in records)
        Console.WriteLine($"{road.Name}  {road.StartStation:F3}–{road.EndStation:F3} m  {road.Profiles.Count} profile(s)");
    if (args.Length == 2)
    {
        if (File.Exists(args[1])) throw new IOException("Choose a new output file.");
        Contract.SaveFile(args[1], records);
        Require(Contract.ReadFile(args[1]).Count == records.Count, "Saved records");
    }
}
