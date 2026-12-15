using Xunit;
using System.Text;
using System.Text.Json.Nodes;

namespace PNGTriggerPuppet.Tests;

// Host checks that need no window, input or microphone: request validation, key mapping and storage.
// One at a time: they share the host's static state (its data folder, the server's port).
[CollectionDefinition("Host", DisableParallelization = true)]
public class HostCollection;

[Collection("Host")]
public class ValidationTests
{
    [Theory]
    [InlineData("model.json", true)]
    [InlineData("eye-2 (copy).png", true)]
    [InlineData("..\\evil.png", false)]
    [InlineData("a/b.png", false)]
    [InlineData(".hidden.png", false)]
    [InlineData("", false)]
    [InlineData("con.png", false)]
    [InlineData("NUL.png", false)]
    [InlineData("prn.png", false)]
    [InlineData("com1.png", false)]
    [InlineData("lpt9.tar.png", false)]
    [InlineData("aux .png", false)]
    [InlineData("a.png.", false)]
    [InlineData("a.png ", false)]
    [InlineData("console.png", true)]
    [InlineData("icon.png", true)]
    [InlineData("con-2.png", true)]
    [InlineData("com10.png", true)]
    public void IsPlainName_allows_only_plain_file_names(string name, bool ok) => Assert.Equal(ok, Server.IsPlainName(name));

    [Fact]
    public void A_copy_name_keeps_the_start_and_fits_80_characters()
    {
        Assert.Equal("Meddy copy", Server.CopyName("Meddy"));
        string longName = "Start" + new string('x', 95);
        Assert.Equal(longName[..75] + " copy", Server.CopyName(longName));
        // an emoji cut in half would be a broken character: drop it whole
        string emoji = new string('a', 74) + "\U0001F600" + "zz";
        Assert.Equal(new string('a', 74) + " copy", Server.CopyName(emoji));
    }

    [Theory]
    [InlineData("a.PNG", true)]
    [InlineData("a.webp", true)]
    [InlineData("a.svg", false)]
    [InlineData("model.json", false)]
    public void IsImage_knows_the_image_types(string name, bool ok) => Assert.Equal(ok, Server.IsImage(name));

    [Fact]
    public void IsLocal_accepts_only_this_pc()
    {
        int port = Server.Port; // 0, or the test server's once the import test has started it
        Assert.True(Server.IsLocal($"localhost:{port}", ""));
        Assert.True(Server.IsLocal($"http://127.0.0.1:{port}", "http://"));
        Assert.False(Server.IsLocal("evil.com", ""));
        Assert.False(Server.IsLocal($"http://localhost.evil.com:{port}", "http://"));
        Assert.False(Server.IsLocal(null, "http://"));
    }

    [Theory]
    [InlineData("Microphone (USB Audio)", "Microphone (USB Audio)", true)]
    [InlineData("Microphone (2- USB Audio Device", "Microphone (3- USB Audio Device", true)] // replugged: renumbered
    [InlineData("Microphone (9- USB Audio Device", "Microphone (10- USB Audio Devic", true)] // renumbered, so cut one letter sooner
    [InlineData("Microphone (Realtek High Definition Audio)", "Microphone (Realtek High Defini", true)] // Windows cuts at 31
    [InlineData("Microphone (Realtek Audio)", "Microphone (USB Audio)", false)]
    [InlineData("Microphone", "Microphone (USB Audio)", false)] // not cut: a mere start is another mic
    [InlineData("Line In (2- Focusrite)", "Microphone (2- Focusrite)", false)]
    public void A_chosen_mic_is_found_again_after_windows_cuts_or_renumbers_its_name(string saved, string listed, bool same)
    {
        Assert.Equal(same, Mic.SameDevice(saved, listed));
        Assert.Equal(same, Mic.SameDevice(listed, saved));
    }

    [Theory]
    [InlineData(16, 0x2A, 0, 160)] // left Shift
    [InlineData(16, 0x36, 0, 161)] // right Shift
    [InlineData(17, 0x1D, 0, 162)] // left Ctrl
    [InlineData(17, 0x1D, 2, 163)] // right Ctrl: E0 flag
    [InlineData(18, 0x38, 0, 164)] // left Alt
    [InlineData(18, 0x38, 2, 165)] // right Alt
    [InlineData(65, 0x1E, 0, 0)]   // A: no sides
    public void Shift_Ctrl_and_Alt_also_report_their_side(int vk, int makeCode, int flags, int sided) =>
        Assert.Equal(sided, Input.Sided(vk, makeCode, flags));

    [Fact]
    public void Reads_a_programs_rights_and_never_counts_its_own_as_above()
    {
        int own = Input.LevelOf(Environment.ProcessId);
        Assert.True(own >= 0x2000, $"own level {own:x}"); // medium (normal) or high (administrator)
        Assert.False(Input.RunsAbove(Environment.ProcessId));
        Assert.Equal(0, Input.LevelOf(int.MaxValue - 1)); // no such process: never warned about
    }

    [Theory]
    [InlineData(CloseReason.ApplicationExitCall, true)] // tray Quit
    [InlineData(CloseReason.WindowsShutDown, true)]     // shutdown or logoff
    [InlineData(CloseReason.TaskManagerClosing, false)] // WM_CLOSE from Stream Deck, AutoHotkey, CloseMainWindow
    [InlineData(CloseReason.UserClosing, false)]        // the X button: to the tray
    public void Only_quit_and_windows_shutting_down_end_the_app(CloseReason reason, bool quits) =>
        Assert.Equal(quits, PanelForm.QuitsOn(reason));

    [Fact]
    public void One_key_drives_every_action_bound_to_it()
    {
        var map = Config.ParseKeyMap(Encoding.UTF8.GetBytes("""{ "keys": { "reload": 82, "reload2": 82, "aim": 2 } }"""));
        Assert.Equal(["reload", "reload2"], map[82]);
        Assert.Equal(["aim"], map[2]);
    }
}

// Storage works on Program.DataDir: each test gets its own empty folder.
[Collection("Host")]
public class StorageTests : IDisposable
{
    readonly string dir = Path.Combine(Path.GetTempPath(), "puppet-tests-" + Guid.NewGuid().ToString("N"));

    public StorageTests()
    {
        Program.DataDir = dir;
        Storage.Init();
    }

    public void Dispose() => Directory.Delete(dir, true);

    [Fact]
    public void A_fresh_install_has_the_default_profile_and_no_model()
    {
        Assert.Contains(Storage.Profiles(), p => p.Id == "default");
        Assert.Empty(Storage.Models());
        Assert.False(Storage.HasModel);
    }

    [Fact]
    public void New_model_ids_are_slugs_and_never_collide()
    {
        Assert.Equal("my-cool-model", Storage.NewModelId("My Cool Model!"));
        Assert.Equal("model", Storage.NewModelId("!!!"));
        Directory.CreateDirectory(Path.Combine(Storage.ModelsDir, "meddy"));
        Assert.Equal("meddy-2", Storage.NewModelId("Meddy"));
    }

    [Theory]
    [InlineData("Con", "con-model")]
    [InlineData("NUL!", "nul-model")]
    [InlineData("Aux", "aux-model")]
    [InlineData("Prn", "prn-model")]
    [InlineData("COM1", "com1-model")]
    [InlineData("lpt9", "lpt9-model")]
    [InlineData("Console", "console")]
    public void Model_ids_are_never_windows_device_names(string name, string id) => Assert.Equal(id, Storage.NewModelId(name));

    [Theory]
    [InlineData("[]")]
    [InlineData("\"text\"")]
    [InlineData("{ broken")]
    public void One_odd_json_file_falls_back_to_its_id_instead_of_breaking_the_lists(string json)
    {
        Directory.CreateDirectory(Path.Combine(Storage.ModelsDir, "odd"));
        File.WriteAllText(Path.Combine(Storage.ModelsDir, "odd", "model.json"), json);
        File.WriteAllText(Path.Combine(Storage.ProfilesDir, "stray.json"), json);
        Assert.Equal(("odd", "odd"), Storage.Models().Single());
        Assert.Contains(("stray", "stray"), Storage.Profiles());
        Storage.Init(); // startup reads them too
    }

    [Fact]
    public void Startup_survives_a_settings_file_it_cannot_write()
    {
        string settings = Path.Combine(dir, "settings.json");
        File.SetAttributes(settings, FileAttributes.ReadOnly);
        try { Storage.Init(); }
        finally { File.SetAttributes(settings, FileAttributes.Normal); }
    }

    [Fact]
    public void Every_save_gives_the_file_a_new_revision()
    {
        string file = Path.Combine(dir, "model.json");
        Storage.WriteSafely(file, [1]);
        string first = Server.Rev(file);
        Thread.Sleep(20); // the file clock ticks in milliseconds
        Storage.WriteSafely(file, [2]); // a swap, not an overwrite: the revision must still move
        Assert.NotEqual(first, Server.Rev(file));
    }

    [Fact]
    public void A_safe_write_waits_for_a_short_read_to_finish()
    {
        string file = Path.Combine(dir, "a.png");
        File.WriteAllBytes(file, [1]);
        var reader = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read); // like OBS fetching it
        using var release = new System.Threading.Timer(_ => reader.Dispose(), null, 150, Timeout.Infinite);
        Storage.WriteSafely(file, [2]);
        Assert.Equal([2], File.ReadAllBytes(file));
    }

    [Fact]
    public void A_safe_write_that_stays_blocked_fails_and_leaves_no_temp_file()
    {
        string file = Path.Combine(dir, "a.png");
        File.WriteAllBytes(file, [1]);
        using (new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read))
            Assert.ThrowsAny<IOException>(() => Storage.WriteSafely(file, [2]));
        Assert.Equal([1], File.ReadAllBytes(file));
        Assert.False(File.Exists(file + ".tmp"));
    }

    [Fact]
    public void Two_safe_writes_of_one_file_at_once_both_succeed()
    {
        string file = Path.Combine(dir, "model.json");
        Parallel.For(0, 200, new ParallelOptions { MaxDegreeOfParallelism = 4 }, i => Storage.WriteSafely(file, Encoding.UTF8.GetBytes("v" + i)));
        Assert.StartsWith("v", File.ReadAllText(file));
        Assert.False(File.Exists(file + ".tmp"));
    }

    [Fact]
    public void A_model_exists_only_with_a_valid_id_and_a_model_json()
    {
        Directory.CreateDirectory(Path.Combine(Storage.ModelsDir, "m"));
        Assert.False(Storage.ModelExists("m"));
        File.WriteAllText(Path.Combine(Storage.ModelsDir, "m", "model.json"), """{ "name": "M" }""");
        Assert.True(Storage.ModelExists("m"));
        Assert.False(Storage.ModelExists("../m"));
        Assert.Equal(("m", "M"), Storage.Models().Single());
    }

    [Fact]
    public void A_name_falls_back_when_missing_blank_or_not_text()
    {
        Assert.Equal("Meddy", Storage.NameOf(JsonNode.Parse("""{ "name": "Meddy" }"""), "x"));
        Assert.Equal("x", Storage.NameOf(JsonNode.Parse("""{ "name": " " }"""), "x"));
        Assert.Equal("x", Storage.NameOf(JsonNode.Parse("""{ "name": 5 }"""), "x"));
        Assert.Equal("x", Storage.NameOf(null, "x"));
    }

    [Fact]
    public void A_safe_write_replaces_the_file_and_leaves_no_temp_file()
    {
        string file = Path.Combine(dir, "a.json");
        Storage.WriteSafely(file, [1]);
        Storage.WriteSafely(file, [2, 3]);
        Assert.Equal([2, 3], File.ReadAllBytes(file));
        Assert.False(File.Exists(file + ".tmp"));
    }

    // the real server on a free port, once for all tests: it reads Program.DataDir per request, so each test's folder
    static readonly Lazy<int> TestServer = new(() =>
    {
        var probe = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
        probe.Start();
        int port = ((System.Net.IPEndPoint)probe.LocalEndpoint).Port;
        probe.Stop();
        Server.Start(port, null);
        return port;
    });

    static byte[] Zip(params (string Name, byte[] Data)[] files)
    {
        using var ms = new MemoryStream();
        using (var zip = new System.IO.Compression.ZipArchive(ms, System.IO.Compression.ZipArchiveMode.Create))
            foreach (var (name, data) in files)
                using (var s = zip.CreateEntry(name).Open()) s.Write(data);
        return ms.ToArray();
    }

    static int Send(string method, string path, byte[] body, bool fromPanel = true)
    {
        int port = TestServer.Value;
        using var http = new HttpClient();
        var req = new HttpRequestMessage(new HttpMethod(method), $"http://127.0.0.1:{port}{path}") { Content = new ByteArrayContent(body) };
        if (fromPanel) req.Headers.Add("Origin", $"http://localhost:{port}");
        return (int)http.Send(req).StatusCode;
    }

    static int Import(byte[] body, bool fromPanel = true) => Send("PUT", "/api/import", body, fromPanel);

    /** The first message of the live stream OBS reads: v = reload the model, i = reload its pictures. */
    static (int V, int I) Live()
    {
        using var http = new HttpClient();
        using var reader = new StreamReader(http.GetStreamAsync($"http://127.0.0.1:{TestServer.Value}/events").Result);
        string? line;
        while ((line = reader.ReadLine()) != null && !line.StartsWith("data: ")) { }
        var snap = JsonNode.Parse(line![6..])!;
        return ((int)snap["v"]!, (int)snap["i"]!);
    }

    [Fact]
    public void OBS_loads_the_pictures_again_only_when_one_changed_or_the_model_did()
    {
        byte[] model = Encoding.UTF8.GetBytes("""{ "format": "png-trigger-puppet/model", "name": "Live" }""");
        Assert.Equal(200, Import(Zip(("model.json", model), ("eye.png", [1]))));
        Assert.Equal(200, Send("POST", "/api/activate", """{ "model": "live" }"""u8.ToArray()));
        var start = Live();

        Assert.Equal(200, Send("PUT", "/model/model.json?model=live", model)); // a save: the model reloads, its pictures don't
        Assert.Equal((start.V + 1, start.I), Live());

        Assert.Equal(200, Send("PUT", "/model/eye.png?model=live", [2])); // new art under the same name: pictures at the next save
        Assert.Equal((start.V + 1, start.I + 1), Live());

        Assert.Equal(200, Send("POST", "/api/activate", """{ "model": "live" }"""u8.ToArray())); // a switch: both
        Assert.Equal((start.V + 2, start.I + 2), Live());
    }

    [Fact]
    public void A_shared_model_file_is_imported_only_when_it_is_safe()
    {
        byte[] model = Encoding.UTF8.GetBytes("""{ "format": "png-trigger-puppet/model", "name": "Shared" }"""), png = [1, 2, 3];

        Assert.Equal(400, Import([1, 2, 3, 4]));                                                  // not a zip
        Assert.Equal(400, Import(Zip(("eye.png", png))));                                         // no model.json
        Assert.Equal(400, Import(Zip(("model.json", "{ \"format\": \"other\" }"u8.ToArray()))));  // not our format
        Assert.Equal(400, Import(Zip(("model.json", model), ("a/eye.png", png), ("b/EYE.png", png)))); // two files become one name
        Assert.Equal(400, Import(Zip(("model.json", model), ("con.png", png))));                  // a name Windows keeps for itself
        Assert.Equal(403, Import(Zip(("model.json", model)), fromPanel: false));                  // only the panel may add models
        Assert.Empty(Storage.Models());

        Assert.Equal(200, Import(Zip(("model.json", model), ("art/eye.png", png), ("../../evil.png", png), ("notes.txt", png))));
        var (id, name) = Storage.Models().Single();
        Assert.Equal(("shared", "Shared"), (id, name));
        // folders flattened, a path climbing out kept inside by its name, other files left out
        Assert.Equal(["evil.png", "eye.png", "model.json"], Directory.GetFiles(Path.Combine(Storage.ModelsDir, id)).Select(Path.GetFileName).Order());
        Assert.False(File.Exists(Path.Combine(dir, "evil.png")));
        Assert.Empty(Directory.GetDirectories(Storage.ModelsDir, ".import-*")); // no temp folders left behind
    }
}
