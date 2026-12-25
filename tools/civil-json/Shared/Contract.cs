// SPDX-License-Identifier: Apache-2.0
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Mutiny.CivilJson;

/// <summary>One adapter contract in both CAD processes. No dependency on either database.</summary>
public static partial class Contract
{
    public const int MaxBytes = 32_000_000;
    private static readonly UTF8Encoding Utf8 = new(false, true);

    public static string StableId(params string[] keys)
    {
        using var hash = SHA512.Create();
        var data = hash.ComputeHash(Utf8.GetBytes(JsonConvert.SerializeObject(keys)));
        var id = new byte[16];
        Array.Copy(data, id, 16);
        id[7] = (byte)((id[7] & 15) | 128);
        id[8] = (byte)((id[8] & 63) | 128);
        return new Guid(id).ToString("D");
    }

    private static void Identify(List<Segment> segments, string id)
    {
        for (int i = 0; i < segments.Count; i++)
            if (string.IsNullOrWhiteSpace(segments[i].Id))
                segments[i].Id = StableId(id, i.ToString(CultureInfo.InvariantCulture));
    }

    private static void Name(string value, HashSet<string> names, string what)
    {
        Check(!string.IsNullOrWhiteSpace(value) && value.Length <= 120 && !value.Any(char.IsControl)
            && value == value.Trim(), "Missing or invalid " + what + " name.");
        Check(names.Add(value), "Duplicate " + what + " name " + value + ".");
    }

    public static void Prepare(List<Axis> axes)
    {
        Check(axes.Count > 0 && axes.Count <= 500, "Select between 1 and 500 alignments.");
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var a in axes)
        {
            if (a == null) throw new InvalidDataException("Missing alignment.");
            Name(a.Name, names, "alignment");
            var grid = a.CustomData ?? throw new InvalidDataException("Missing coordinate frame.");
            Check(grid.Units == "m" && Valid(grid.GridScale) && grid.GridScale > 0, "Use metric grid coordinates and a positive grid scale.");
            Check(grid.CRS != null && grid.VerticalDatum != null, "Invalid CRS or vertical datum.");
            Check(Valid(a.StartStation), "Invalid starting station.");
            if (string.IsNullOrWhiteSpace(a.Id)) a.Id = StableId(a.SourceModel, grid.SourceId, a.Name);
            Check(ids.Add(a.Id), "Duplicate alignment ID on " + a.Name + ".");
            a.EndStation = Chain(a.Entities, a.StartStation, false, a.Name);
            a.Length = a.EndStation - a.StartStation;
            Identify(a.Entities, a.Id);
            if (a.Profiles == null || a.Profiles.Count > 50)
                throw new InvalidDataException(a.Name + " requires a Profiles array with at most 50 full-length design profiles.");
            var profiles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var p in a.Profiles)
            {
                if (p == null) throw new InvalidDataException("Missing design profile.");
                Name(p.Name, profiles, "profile on " + a.Name);
                Check(string.IsNullOrEmpty(p.AlignmentId) || p.AlignmentId == a.Id, "Profile " + p.Name + " belongs to a different alignment.");
                p.AlignmentId = a.Id;
                if (string.IsNullOrWhiteSpace(p.Id)) p.Id = StableId(a.Id, p.Name);
                Check(ids.Add(p.Id), "Duplicate profile ID on " + p.Name + ".");
                p.StartStation = a.StartStation;
                p.EndStation = Chain(p.Entities, a.StartStation, true, p.Name);
                Check(Near(p.EndStation, a.EndStation), "Profile " + p.Name + " must span the entire alignment. Check station equations.");
                p.Length = p.EndStation - p.StartStation;
                Identify(p.Entities, p.Id);
            }
        }
    }

    private static JArray ArrayAt(JToken o, string key) =>
        o[key] as JArray ?? throw new InvalidDataException("Expected an array for " + key + ".");

    private static JArray Unwrap(JToken token)
    {
        if (token is JArray direct) return direct;
        var root = token as JObject ?? throw new InvalidDataException("Choose alignment JSON or a civil project.");
        var v = root["civilExchange"] as JObject ?? root;
        Check((string?)v["format"] == "MutinyBIM.Civil" && (string?)v["version"] == "1.0.0",
            "Unsupported project or civil exchange version.");
        Check((string?)v["coordinates"]?["units"] == "m", "Only metre-based projects are supported.");
        if (root != v)
        {
            Check(JToken.DeepEquals(root["revision"], v["revision"]) && JToken.DeepEquals(root["modelId"], v["projectId"]),
                "Project ID or revision mismatch. Save the project again in MutinyBIM.");
        }
        var rows = new JArray();
        foreach (var road in ArrayAt(v, "corridors"))
            rows.Add(road["alignment"] ?? throw new InvalidDataException("A corridor has no alignment."));
        return rows;
    }

    private static double Number(JToken? value, string key)
    {
        Check(value != null && (value.Type == JTokenType.Float || value.Type == JTokenType.Integer)
            && Valid((double)value), "Expected a finite number for " + key + ".");
        return (double)value!;
    }

    private static void Expected(JToken row, string key, double actual, double tolerance = Tolerance)
    {
        if (row[key] is JToken t)
            Check(Math.Abs(Number(t, key) - actual) <= tolerance, key + " disagrees with the design. Check units and station equations.");
    }

    private static void ReadEntries(JToken parent, bool profile)
    {
        foreach (var item in ArrayAt(parent, "Entities"))
        {
            foreach (var field in new[] { "StartPoint", "EndPoint", "PVI", "CenterPoint", "MidPoint", "PI" })
            {
                if (item[field] == null && field != "StartPoint" && field != "EndPoint") continue;
                var point = item[field] as JObject ?? throw new InvalidDataException("Missing " + field + ".");
                Number(point["X"], field + ".X");
                Number(point["Y"], field + ".Y");
                if (point["Z"] != null) Number(point["Z"], field + ".Z");
            }
            if (profile) continue;
            string? type = (string?)item["EntityType"];
            if (type == "Arc")
            {
                Number(item["Radius"], "Radius");
                Check(item["Clockwise"]?.Type == JTokenType.Boolean, "Each arc needs a boolean Clockwise value.");
            }
            if (type == "Spiral")
            {
                Number(item["Length"], "Length");
                Number(item["RadiusStart"], "RadiusStart");
                Number(item["RadiusEnd"], "RadiusEnd");
            }
        }
    }

    private static void VerifyChain(JToken parent, List<Segment> rows, double start, double end, bool profile)
    {
        Expected(parent, "StartStation", start);
        Expected(parent, "EndStation", end);
        Expected(parent, "Length", end - start);
        var raw = ArrayAt(parent, "Entities");
        for (int i = 0; i < rows.Count; i++)
        {
            var s = rows[i];
            Expected(raw[i], "StartStation", s.StartStation);
            Expected(raw[i], "EndStation", s.EndStation);
            Expected(raw[i], "Length", s.Length);
            if (profile)
            {
                Expected(raw[i], "GradeIn", s.GradeIn, 1e-6);
                Expected(raw[i], "GradeOut", s.GradeOut, 1e-6);
            }
            else
            {
                if (raw[i]["StartDirection"] is JToken direction)
                {
                    var delta = Number(direction, "StartDirection") - s.StartDirection;
                    Check(Math.Abs(Math.IEEERemainder(delta, Circle)) < 1e-6, "Bearing disagrees with plan geometry.");
                }
                Expected(raw[i], "SweepAngle", s.SweepAngle, 1e-6);
            }
        }
    }

    public static List<Axis> Read(string text)
    {
        Check(Utf8.GetByteCount(text) <= MaxBytes, "Choose a JSON file of at most 32 MB.");
        using var reader = new JsonTextReader(new StringReader(text)) { MaxDepth = 64, DateParseHandling = DateParseHandling.None };
        var doc = JToken.Load(reader, new JsonLoadSettings { DuplicatePropertyNameHandling = DuplicatePropertyNameHandling.Error });
        Check(!reader.Read(), "Unexpected text after JSON.");
        var rows = Unwrap(doc);
        Check(rows.Count <= 500, "Too many alignments.");
        foreach (var row in rows)
        {
            Number(row["StartStation"], "StartStation");
            Check((string?)row["CustomData"]?["Units"] == "m", "Alignment JSON must declare metre units.");
            ReadEntries(row, false);
            foreach (var p in ArrayAt(row, "Profiles")) ReadEntries(p, true);
        }
        var serializer = JsonSerializer.Create(new JsonSerializerSettings {
            TypeNameHandling = TypeNameHandling.None, MetadataPropertyHandling = MetadataPropertyHandling.Ignore,
            DateParseHandling = DateParseHandling.None
        });
        var axes = rows.ToObject<List<Axis>>(serializer) ?? throw new InvalidDataException("No alignments.");
        Prepare(axes);
        for (int i = 0; i < axes.Count; i++)
        {
            var a = axes[i];
            VerifyChain(rows[i], a.Entities, a.StartStation, a.EndStation, false);
            var raw = ArrayAt(rows[i], "Profiles");
            for (int j = 0; j < a.Profiles.Count; j++)
                VerifyChain(raw[j], a.Profiles[j].Entities, a.StartStation, a.EndStation, true);
        }
        return axes;
    }

    public static string Write(List<Axis> axes)
    {
        Prepare(axes);
        string json = JsonConvert.SerializeObject(axes, Formatting.Indented, new JsonSerializerSettings {
            NullValueHandling = NullValueHandling.Ignore, TypeNameHandling = TypeNameHandling.None
        });
        Check(Utf8.GetByteCount(json) <= MaxBytes, "JSON exceeds 32 MB. Export fewer alignments.");
        return json;
    }

    public static List<Axis> ReadFile(string path)
    {
        using var file = File.OpenRead(path);
        Check(file.Length <= MaxBytes, "Choose a JSON file of at most 32 MB.");
        using var reader = new StreamReader(file, Utf8);
        return Read(reader.ReadToEnd());
    }

    public static void SaveFile(string path, List<Axis> axes)
    {
        var data = Write(axes);
        var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllText(temp, data, Utf8);
            if (File.Exists(path)) File.Replace(temp, path, null);
            else File.Move(temp, path);
        }
        finally { if (File.Exists(temp)) File.Delete(temp); }
    }
}
