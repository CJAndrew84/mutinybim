// SPDX-License-Identifier: Apache-2.0
using System;
using System.IO;
using System.Linq;
using System.Reflection;
using Bentley.CifNET.GeometryModel.SDK;
using Bentley.CifNET.LinearGeometry;
using Bentley.CifNET.SDK.Edit;

namespace Mutiny.CivilJson.OpenRoads;

// OpenRoads moved write operations from separate Edit classes to SDK model
// objects. Resolve the exact 2026 overloads before entering transient mode.
// All method names and signatures are fixed here, never supplied by a file.
internal sealed class NativeWriter
{
    private readonly MethodInfo create = Resolve<GeometricModel>("CreateAlignmentByLinearElement", typeof(LinearElement), typeof(bool));
    private readonly MethodInfo addStationing = Resolve<Alignment>("AddStationing", typeof(double), typeof(double), typeof(bool));
    private readonly MethodInfo profile = Resolve<Alignment>("CreateProfileByProfileElement", typeof(ProfileElement), typeof(bool), typeof(bool));
    private readonly MethodInfo roadName = Resolve<Alignment>("SetFeatureDefinition", typeof(string), typeof(string));
    private readonly MethodInfo profileName = Resolve<Profile>("SetFeatureDefinition", typeof(string), typeof(string));

    public GeometricModel Model { get; }

    private static MethodInfo Resolve<T>(string method, params Type[] parameters) =>
        typeof(T).GetMethod(method, parameters)
        ?? throw new MissingMethodException($"OpenRoads Designer 2026 SDK required for {typeof(T).Name}.{method}.");

    public NativeWriter(ConsensusConnectionEdit connection)
    {
        Model = connection.GetActiveGeometricModel() ?? Initialise(connection);
    }

    private static GeometricModel Initialise(ConsensusConnectionEdit connection)
    {
        // GetOrCreateGeometricModel is an SDK extension in the edit assembly.
        var asm = Assembly.Load("Bentley.CifNET.GeometryModel.SDK.Edit.4.0");
        var factory = asm.GetExportedTypes().Where(t => t.IsAbstract && t.IsSealed)
            .SelectMany(t => t.GetMethods(BindingFlags.Static | BindingFlags.Public))
            .FirstOrDefault(m => m.Name == "GetOrCreateGeometricModel" && m.GetParameters().Length == 1
                && m.GetParameters()[0].ParameterType.IsInstanceOfType(connection));
        return factory?.Invoke(null, new object[] { connection }) as GeometricModel
            ?? throw new InvalidOperationException("Open a civil plan or initialise its geometry model in OpenRoads.");
    }

    private static void SetFeature(MethodInfo method, object item, string feature, string name)
    {
        if (method.Invoke(item, new object[] { feature, name }) is false)
            throw new InvalidOperationException($"Cannot assign {feature} to {name}. Supply a valid workspace feature path after MUTINYJSON IMPORT.");
    }

    public Alignment AddRoad(Axis axis, LinearElement geometry, string feature)
    {
        var road = create.Invoke(Model, new object[] { geometry, true }) as Alignment
            ?? throw new InvalidOperationException("Unable to create " + axis.Name);
        SetFeature(roadName, road, feature, axis.Name);
        var stationing = addStationing.Invoke(road, new object[] { 0d, axis.StartStation, true }) as Bentley.CifNET.GeometryModel.SDK.Stationing;
        if (stationing == null || !(Math.Abs(stationing.StartStation - axis.StartStation) <= .001))
            throw new InvalidDataException("Cannot set the starting chainage on " + axis.Name);
        return road;
    }

    public void AddProfile(Alignment road, string name, ProfileElement design, string feature, bool active)
    {
        var result = profile.Invoke(road, new object[] { design, active, true }) as Profile
            ?? throw new InvalidOperationException("Unable to create profile " + name);
        SetFeature(profileName, result, feature, name);
    }
}
