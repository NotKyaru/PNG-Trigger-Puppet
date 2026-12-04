using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace PNGTriggerPuppet;

// Where user data lives (%APPDATA%\PNGTriggerPuppet):
//   settings.json          { "model": "<id>", "profile": "<id>", "theme": "dark" }  - what's active, the panel's theme
//   models\<id>\           model.json + its images (shareable as a .puppet zip)
//   profiles\<id>.json     keybinds, mouse sensitivity, fire rate
static partial class Storage
{
    public static readonly string[] ImageTypes = [".png", ".jpg", ".jpeg", ".webp", ".gif"];
    public const string ModelFormat = "png-trigger-puppet/model", ProfileFormat = "png-trigger-puppet/profile";

    public static string ModelsDir => Path.Combine(Program.DataDir, "models");
    public static string ProfilesDir => Path.Combine(Program.DataDir, "profiles");
    static string SettingsFile => Path.Combine(Program.DataDir, "settings.json");

    /** "" while there is no model yet (a fresh install starts empty). */
    public static string ActiveModel { get; private set; } = "";
    public static string ActiveProfile { get; private set; } = "default";
    /** The panel's theme: "dark", "light", or "" (not picked yet: like Windows). */
    public static string Theme { get; private set; } = "";
    public static bool Dark => Theme == "dark" || (Theme == "" && WindowsIsDark());
    public static bool HasModel => ModelExists(ActiveModel);
    public static string ActiveModelDir => Path.Combine(ModelsDir, ActiveModel) + "\\";
    public static string ActiveProfileFile => Path.Combine(ProfilesDir, ActiveProfile + ".json");

    [GeneratedRegex("^[a-z0-9][a-z0-9-]{0,63}$")]
    public static partial Regex IdPattern();

    public static void Init()
    {
        Seed();
        LoadSettings();
    }

    public static List<(string Id, string Name)> Models() =>
        Directory.GetDirectories(ModelsDir).Select(d => Path.GetFileName(d)).Where(ModelExists)
            .Select(id => (id, ReadName(Path.Combine(ModelsDir, id, "model.json"), id)))
            .OrderBy(m => m.Item2, StringComparer.OrdinalIgnoreCase).ToList();

    public static List<(string Id, string Name)> Profiles() =>
        Directory.GetFiles(ProfilesDir, "*.json").Select(f => Path.GetFileNameWithoutExtension(f)).Where(ProfileExists)
            .Select(id => (id, ReadName(Path.Combine(ProfilesDir, id + ".json"), id)))
            .OrderBy(p => p.Item2, StringComparer.OrdinalIgnoreCase).ToList();

    static string ReadName(string jsonFile, string fallback)
    {
        try { return NameOf(JsonNode.Parse(File.ReadAllText(jsonFile)), fallback); }
        catch (Exception e) when (e is IOException or JsonException) { return fallback; }
    }

    /** The "name" a model or profile shows, or the fallback when it has none. */
    public static string NameOf(JsonNode? json, string fallback) =>
        json?["name"] is JsonValue v && v.TryGetValue(out string? name) && !string.IsNullOrWhiteSpace(name) ? name : fallback;

    /** Write then swap, so a failed write never leaves a half-written file. */
    public static void WriteSafely(string file, byte[] bytes)
    {
        string tmp = file + ".tmp";
        File.WriteAllBytes(tmp, bytes);
        if (File.Exists(file)) File.Replace(tmp, file, null); else File.Move(tmp, file);
    }

    public static bool ModelExists(string? id) => id != null && IdPattern().IsMatch(id) && File.Exists(Path.Combine(ModelsDir, id, "model.json"));
    public static bool ProfileExists(string? id) => id != null && IdPattern().IsMatch(id) && File.Exists(Path.Combine(ProfilesDir, id + ".json"));

    public static void Activate(string? model, string? profile)
    {
        if (model != null) ActiveModel = model;
        if (profile != null) ActiveProfile = profile;
        WriteSafely(SettingsFile, JsonSerializer.SerializeToUtf8Bytes(new { model = ActiveModel, profile = ActiveProfile, theme = Theme }));
    }

    public static void SetTheme(string theme)
    {
        Theme = theme;
        Activate(null, null); // saves the settings
    }

    static bool WindowsIsDark()
    {
        try { return Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1) is int v && v == 0; }
        catch (Exception e) when (e is System.Security.SecurityException or IOException) { return false; }
    }

    // Deleting a model sends its folder to the Recycle Bin, so a mistake can be undone there.
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct ShFileOp
    {
        public IntPtr Hwnd; public uint Func; public string From; public string? To; public ushort Flags;
        public bool Aborted; public IntPtr NameMappings; public string? Title;
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHFileOperation(ref ShFileOp op);

    public static bool ToRecycleBin(string dir)
    {
        // FO_DELETE with FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT: no dialogs, undoable
        var op = new ShFileOp { Func = 3, From = dir + "\0\0", Flags = 0x40 | 0x10 | 0x400 | 0x4 };
        return SHFileOperation(ref op) == 0 && !op.Aborted && !Directory.Exists(dir);
    }

    static void LoadSettings()
    {
        try
        {
            var s = JsonNode.Parse(File.ReadAllText(SettingsFile));
            ActiveModel = s?["model"]?.GetValue<string>() ?? "";
            ActiveProfile = s?["profile"]?.GetValue<string>() ?? "";
            Theme = s?["theme"]?.GetValue<string>() is "dark" or "light" ? s!["theme"]!.GetValue<string>() : "";
        }
        catch (Exception e) when (e is IOException or JsonException or InvalidOperationException) { }
        // whatever was active may have been deleted: fall back to the first one there is
        if (!ModelExists(ActiveModel)) ActiveModel = Models().Select(m => m.Id).FirstOrDefault() ?? "";
        if (!ProfileExists(ActiveProfile)) ActiveProfile = Profiles().Select(p => p.Id).FirstOrDefault() ?? "default";
        Activate(null, null);
    }

    // Puts the default profile (baked into the .exe) in place when there is none. Models: the user imports them.
    static void Seed()
    {
        Directory.CreateDirectory(ModelsDir);
        Directory.CreateDirectory(ProfilesDir);
        var asm = typeof(Storage).Assembly;
        void Extract(string prefix, string targetDir)
        {
            Directory.CreateDirectory(targetDir);
            foreach (var name in asm.GetManifestResourceNames().Where(n => n.StartsWith(prefix)))
            {
                using var src = asm.GetManifestResourceStream(name)!;
                using var dst = File.Create(Path.Combine(targetDir, name[prefix.Length..]));
                src.CopyTo(dst);
            }
        }
        if (!Profiles().Any()) Extract("profile/", ProfilesDir);
    }

    // "My Cool Model!" -> "my-cool-model", made unique among existing models.
    public static string NewModelId(string name)
    {
        string slug = Regex.Replace(name.ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');
        if (slug.Length == 0) slug = "model";
        if (slug.Length > 50) slug = slug[..50].TrimEnd('-');
        string id = slug;
        for (int i = 2; Directory.Exists(Path.Combine(ModelsDir, id)); i++) id = $"{slug}-{i}";
        return id;
    }
}
