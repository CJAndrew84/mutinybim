// SPDX-License-Identifier: Apache-2.0
using System;
using System.IO;
using System.Linq;
using Autodesk.AutoCAD.DatabaseServices;

namespace Mutiny.CivilJson.Civil3D;

// Store lineage only. All geometry is always re-read from the active drawing.
internal static class Identity
{
    private const string Key = "MUTINY_CIVIL_JSON_1";

    internal static string NativeId(DBObject obj) =>
        Contract.StableId(obj.Database.FingerprintGuid.ToString(), obj.Handle.ToString());

    internal static void Attach(Transaction tr, DBObject owner, params string[] fields)
    {
        if (fields.Any(s => s == null || s.Length > 1024 || s.Any(char.IsControl)))
            throw new InvalidDataException("Source IDs and grid details must be single-line text of at most 1,024 characters.");
        if (owner.ExtensionDictionary.IsNull) owner.CreateExtensionDictionary();
        var dictionary = (DBDictionary)tr.GetObject(owner.ExtensionDictionary, OpenMode.ForWrite);
        using var values = new ResultBuffer(fields.Select(s => new TypedValue((int)DxfCode.Text, s)).ToArray());
        var record = new Xrecord { Data = values };
        dictionary.SetAt(Key, record);
        tr.AddNewlyCreatedDBObject(record, true);
    }

    internal static string[]? Read(Transaction tr, DBObject owner, int count)
    {
        if (owner.ExtensionDictionary.IsNull) return null;
        var dictionary = (DBDictionary)tr.GetObject(owner.ExtensionDictionary, OpenMode.ForRead);
        if (!dictionary.Contains(Key)) return null;
        var record = (Xrecord)tr.GetObject(dictionary.GetAt(Key), OpenMode.ForRead);
        using var data = record.Data;
        var fields = data?.AsArray();
        if (fields == null || fields.Length != count || fields.Any(v => v.Value is not string))
            throw new InvalidDataException($"Invalid Civil JSON source data on object {owner.Handle}.");
        return fields.Select(v => (string)v.Value).ToArray();
    }
}
