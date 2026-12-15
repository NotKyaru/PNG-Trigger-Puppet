using System.Text.Json;
using System.Text.Json.Nodes;

namespace PNGTriggerPuppet;

static class Config
{
    static readonly Dictionary<int, List<string>> DefaultKeys = new() { [82] = ["reload"], [2] = ["aim"], [1] = ["fire"] };

    // profile "keys": { "reload": 82, ... } -> { 82: ["reload"], ... }: one key can drive several actions. Throws if the JSON or the keys block is invalid.
    public static Dictionary<int, List<string>> ParseKeyMap(ReadOnlySpan<byte> json)
    {
        using var doc = JsonDocument.Parse(json.ToArray());
        var map = new Dictionary<int, List<string>>();
        foreach (var key in doc.RootElement.GetProperty("keys").EnumerateObject())
        {
            int vk = key.Value.GetInt32();
            if (!map.TryGetValue(vk, out var actions)) map[vk] = actions = [];
            actions.Add(key.Name);
        }
        return map;
    }

    public static Dictionary<int, List<string>> LoadKeyMap(string path)
    {
        try { return ParseKeyMap(File.ReadAllBytes(path)); }
        catch (Exception e) when (IsBadJson(e) || e is IOException or UnauthorizedAccessException)
        {
            Program.Log($"could not read keys from {path}, using defaults: {e.Message}");
            return new(DefaultKeys);
        }
    }

    // profile "mic": { "on": true, "device": "name" } turns that microphone on. Missing or unreadable = off.
    public static (bool On, string? Device) ParseMic(ReadOnlySpan<byte> json)
    {
        using var doc = JsonDocument.Parse(json.ToArray());
        if (!doc.RootElement.TryGetProperty("mic", out var mic) || mic.ValueKind != JsonValueKind.Object) return (false, null);
        bool on = mic.TryGetProperty("on", out var o) && o.ValueKind == JsonValueKind.True;
        string? device = mic.TryGetProperty("device", out var d) && d.ValueKind == JsonValueKind.String ? d.GetString() : null;
        return (on, device);
    }

    public static (bool On, string? Device) LoadMic(string path)
    {
        try { return ParseMic(File.ReadAllBytes(path)); }
        catch (Exception e) when (IsBadJson(e) || e is IOException or UnauthorizedAccessException) { return (false, null); }
    }

    // Parses JSON and checks its "format" marker (full validation happens in the pages, which own the schema).
    public static JsonNode ParseOfFormat(ReadOnlySpan<byte> json, string format)
    {
        var node = JsonNode.Parse(json.ToArray()) ?? throw new JsonException("empty file");
        if (node["format"] is not JsonValue v || !v.TryGetValue(out string? f) || f != format)
            throw new JsonException($"\"format\" must be \"{format}\"");
        return node;
    }

    public static bool IsBadJson(Exception e) => e is JsonException or KeyNotFoundException or InvalidOperationException or FormatException;
}
