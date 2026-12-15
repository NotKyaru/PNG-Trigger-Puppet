using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using static PNGTriggerPuppet.Http;

namespace PNGTriggerPuppet;

// Tiny local web server, reachable from this PC only:
//   GET  /, /editor.html, /<asset>  pages (baked into the .exe; --web <dir> serves them from disk instead)
//   GET  /model/<file>       the active model: model.json and its images (headers X-Model: its id, X-Rev: which save)
//   GET  /profile.json       the active profile (headers X-Profile: its id, X-Rev: which save)
//   GET  /events             live input as actions, plus the microphone level (Server-Sent Events)
//   GET  /api/state          models, profiles, which are active, the microphones, and micMissing (the chosen one isn't plugged in)
//   GET  /api/export         the active model as a .puppet (zip) download
//   PUT  /model/<file>       save model.json or upload an image into the active model
//   PUT  /profile.json       save the active profile
//                            (?model=id / ?profile=id: 409 if another one is active by now;
//                             &rev=X-Rev of the GET: 409 if it was saved since. The answer carries the new X-Rev)
//   PUT  /api/import         add a model from a .puppet/.zip body; answers {"id": ...}
//   POST /api/activate       {"model": id?, "profile": id?}
//   POST /api/bind           waits for the next key/button press, for rebinding
//   POST /api/rename         {"model": id, "name": "..."}: the name people see (the folder keeps its id)
//   POST /api/duplicate      {"model": id}: a copy named "<name> copy"; answers {"id": ...}
//   POST /api/delete         {"model": id}: to the Recycle Bin; the first model left takes over if it was active
//   POST /api/theme          {"theme": "dark" | "light"}: remembered, so the window opens in those colors
static class Server
{
    static int port;
    static string? webDir;
    static int version; // bumped whenever what OBS shows changes (save, switch), so OBS pages reload
    static int images; // bumped when a picture may have changed (uploaded, another model): only then OBS loads them again
    const long MaxUpload = 64L * 1024 * 1024, MaxImport = 300L * 1024 * 1024, MaxUnzipped = 600L * 1024 * 1024;

    public static void Start(int listenPort, string? web)
    {
        port = listenPort;
        webDir = web is null ? null : Path.GetFullPath(web).TrimEnd('\\') + "\\";
        var listener = new TcpListener(IPAddress.Loopback, port);
        listener.Start(); // throws SocketException if the port is taken
        new Thread(() =>
        {
            while (true)
            {
                var client = listener.AcceptTcpClient();
                new Thread(() => Serve(client)) { IsBackground = true }.Start();
            }
        }) { IsBackground = true }.Start();
    }

    internal static int Port => port;

    internal static bool IsLocal(string? hostOrOrigin, string prefix) =>
        hostOrOrigin == $"{prefix}localhost:{port}" || hostOrOrigin == $"{prefix}127.0.0.1:{port}";

    // Windows drops a trailing dot or space and treats con.png as the console: such names would hang, fail or vanish
    internal static bool IsPlainName(string name) =>
        name.Length is > 0 and < 200 && !name.StartsWith('.') && !name.EndsWith('.') && !name.EndsWith(' ') && !Storage.IsDeviceName(name)
        && name.All(c => char.IsLetterOrDigit(c) || c is '.' or '-' or '_' or ' ' or '(' or ')');

    /** "<name> copy", kept within the 80-character name limit by cutting the end (never half an emoji). */
    internal static string CopyName(string name) =>
        (name.Length > 75 ? name[..(char.IsHighSurrogate(name[74]) ? 74 : 75)] : name) + " copy";

    internal static bool IsImage(string name) => Storage.ImageTypes.Contains(Path.GetExtension(name).ToLowerInvariant());

    static void Serve(TcpClient client)
    {
        try
        {
            using (client)
            using (var s = client.GetStream())
            {
                string[] parts = ReadLine(s)?.Split(' ') ?? [];
                if (parts.Length < 2) return;
                string method = parts[0], host = "";
                string? origin = null, line;
                long length = 0;
                while (!string.IsNullOrEmpty(line = ReadLine(s)))
                {
                    int colon = line.IndexOf(':');
                    if (colon < 0) continue;
                    string name = line[..colon].Trim().ToLowerInvariant(), value = line[(colon + 1)..].Trim();
                    if (name == "host") host = value;
                    else if (name == "origin") origin = value;
                    else if (name == "content-length") long.TryParse(value, out length);
                }

                // Refuse anything not addressed to localhost (DNS rebinding)...
                if (!IsLocal(host, "")) { Send(s, "403 Forbidden"); return; }
                string[] target = parts[1].Split('?', 2);
                string path = Uri.UnescapeDataString(target[0]);
                // ?model=id / ?profile=id: the one the panel loaded, so a save can't land in one another window switched to
                var query = System.Web.HttpUtility.ParseQueryString(target.Length > 1 ? target[1] : "");

                if (method is "PUT" or "POST")
                {
                    // ...and only the control panel may change things. Other sites can't send these here
                    // (no CORS preflight answer); the Origin check backs that up.
                    if (!IsLocal(origin, "http://")) { Send(s, "403 Forbidden"); return; }
                    if (method == "POST" && path == "/api/bind") { Bind(s); return; }
                    long max = path == "/api/import" ? MaxImport : MaxUpload;
                    if (length <= 0 || length > max) { Fail(s, "400 Bad Request", $"Body must be 1 byte to {max / 1024 / 1024} MB"); return; }
                    byte[]? body = ReadBody(s, length);
                    if (body is null) return; // cut off: change nothing
                    if (method == "POST" && path == "/api/activate") Activate(s, body);
                    else if (method == "PUT" && path == "/api/import") Import(s, body);
                    else if (method == "PUT" && path == "/profile.json") SaveProfile(s, body, query["profile"], query["rev"]);
                    else if (method == "POST" && path == "/api/rename") Rename(s, body);
                    else if (method == "POST" && path == "/api/duplicate") Duplicate(s, body);
                    else if (method == "POST" && path == "/api/delete") Delete(s, body);
                    else if (method == "POST" && path == "/api/theme") SetTheme(s, body);
                    else if (method == "PUT" && path.StartsWith("/model/")) SaveModelFile(s, path["/model/".Length..], body, query["model"], query["rev"]);
                    else Send(s, "404 Not Found");
                    return;
                }

                switch (path)
                {
                    case "/events": Stream(s); return;
                    case "/api/state": SendJson(s, State()); return;
                    case "/api/export": Export(s); return;
                }
                // X-Profile / X-Model: which one this is, and X-Rev: which save of it, so the panel can name both when it saves.
                // (Rev is taken before the file is read: a save in between then looks like a change, never the other way round.)
                if (path == "/profile.json")
                {
                    string id = Storage.ActiveProfile, file = Path.Combine(Storage.ProfilesDir, id + ".json");
                    SendFile(s, file, $"X-Profile: {id}\r\nX-Rev: {Rev(file)}\r\n");
                    return;
                }
                if (path.StartsWith("/model/"))
                {
                    string name = path["/model/".Length..], id = Storage.ActiveModel, file = Path.Combine(Storage.ModelsDir, id, name);
                    if (IsPlainName(name) && id != "") SendFile(s, file, $"X-Model: {id}\r\nX-Rev: {Rev(file)}\r\n"); else Send(s, "404 Not Found");
                    return;
                }
                string page = path == "/" ? "index.html" : path.TrimStart('/');
                byte[]? bytes = IsPlainName(page) ? WebFile(page) : null;
                if (bytes is null) Send(s, "404 Not Found"); else Send(s, "200 OK", Mime(page), bytes);
            }
        }
        catch (IOException e) when (e.InnerException is SocketException) { } // client went away
        catch (Exception e) { Program.Log($"request failed: {e}"); } // one bad request must not end the app (and the OBS overlay)
    }

    // ---------- reads ----------

    static object State() => new
    {
        active = new { model = Storage.ActiveModel, profile = Storage.ActiveProfile },
        models = Storage.Models().Select(m => new { id = m.Id, name = m.Name }),
        profiles = Storage.Profiles().Select(p => new { id = p.Id, name = p.Name }),
        mics = Mic.Devices(),
        micMissing = Mic.Missing(), // the profile's mic isn't plugged in: the Windows default one listens instead
        version = Program.Version,
    };

    static byte[]? WebFile(string name)
    {
        if (webDir != null)
        {
            string f = Path.Combine(webDir, name);
            return File.Exists(f) ? File.ReadAllBytes(f) : null;
        }
        using var res = typeof(Server).Assembly.GetManifestResourceStream("web/" + name);
        if (res is null) return null;
        using var ms = new MemoryStream();
        res.CopyTo(ms);
        return ms.ToArray();
    }

    static void SendFile(NetworkStream s, string file, string extraHeaders = "")
    {
        if (File.Exists(file)) Send(s, "200 OK", Mime(file), File.ReadAllBytes(file), extraHeaders);
        else Send(s, "404 Not Found");
    }

    static void Export(NetworkStream s)
    {
        if (!Storage.HasModel) { Fail(s, "404 Not Found", "No model yet"); return; }
        using var ms = new MemoryStream();
        using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
            foreach (var f in Directory.GetFiles(Storage.ActiveModelDir).Where(f => Path.GetFileName(f) == "model.json" || IsImage(f)))
                zip.CreateEntryFromFile(f, Path.GetFileName(f), CompressionLevel.Optimal);
        Send(s, "200 OK", "application/zip", new ArraySegment<byte>(ms.GetBuffer(), 0, (int)ms.Length),$"Content-Disposition: attachment; filename=\"{Storage.ActiveModel}.puppet\"\r\n");
    }

    // ---------- writes ----------

    static void Activate(NetworkStream s, byte[] body)
    {
        string? model, profile;
        try
        {
            var req = JsonNode.Parse(body);
            model = req?["model"]?.GetValue<string>();
            profile = req?["profile"]?.GetValue<string>();
        }
        catch (Exception e) when (Config.IsBadJson(e)) { Fail(s, "400 Bad Request", "Expected {\"model\": id, \"profile\": id}"); return; }
        if ((model != null && !Storage.ModelExists(model)) || (profile != null && !Storage.ProfileExists(profile)))
        {
            Fail(s, "404 Not Found", "No such model or profile");
            return;
        }
        Storage.Activate(model, profile);
        if (profile != null)
        {
            Input.SetKeyMap(Config.LoadKeyMap(Storage.ActiveProfileFile));
            var (on, device) = Config.LoadMic(Storage.ActiveProfileFile);
            Mic.Enable(on, device);
        }
        if (model != null) Interlocked.Increment(ref images); // another model may use the same file names
        Interlocked.Increment(ref version);
        SendJson(s, State());
    }

    /** Which save of a file this is: its last write time. A save that names an older one would undo another window's. */
    internal static string Rev(string file) => File.GetLastWriteTimeUtc(file).Ticks.ToString();

    static void SaveProfile(NetworkStream s, byte[] body, string? loaded, string? rev)
    {
        string id = Storage.ActiveProfile, file = Path.Combine(Storage.ProfilesDir, id + ".json");
        if (loaded != null && loaded != id) { Fail(s, "409 Conflict", "This profile was switched in another window. Reload to keep editing."); return; }
        if (rev != null && rev != Rev(file)) { Fail(s, "409 Conflict", "This profile was changed in another window. Reload to see it before saving."); return; }
        Dictionary<int, List<string>> keyMap;
        (bool On, string? Device) mic;
        try
        {
            Config.ParseOfFormat(body, Storage.ProfileFormat);
            keyMap = Config.ParseKeyMap(body);
            mic = Config.ParseMic(body);
        }
        catch (Exception e) when (Config.IsBadJson(e)) { Fail(s, "400 Bad Request", "Profile is not valid: " + e.Message); return; }
        if (!WriteFile(s, file, body)) return;
        Input.SetKeyMap(keyMap);
        Mic.Enable(mic.On, mic.Device);
        Interlocked.Increment(ref version);
        Send(s, "200 OK", extraHeaders: $"X-Rev: {Rev(file)}\r\n");
    }

    static void SaveModelFile(NetworkStream s, string name, byte[] body, string? loaded, string? rev)
    {
        bool isModel = name == "model.json";
        string id = Storage.ActiveModel, file = Path.Combine(Storage.ModelsDir, id, name);
        if (loaded != null && loaded != id) { Fail(s, "409 Conflict", "This model was switched in another window. Reload to keep editing."); return; }
        // no model yet: files would land loose in the models folder. (Not ModelExists: mid-swap of another save, model.json is briefly gone.)
        if (id == "") { Fail(s, "404 Not Found", "No model yet: import one first"); return; }
        if (!IsPlainName(name) || !(isModel || IsImage(name)))
        {
            Fail(s, "400 Bad Request", "Only model.json or .png/.jpg/.webp/.gif images");
            return;
        }
        if (rev != null && rev != Rev(file)) { Fail(s, "409 Conflict", "This model was changed in another window. Reload to see it before saving."); return; }
        if (isModel)
        {
            try { Config.ParseOfFormat(body, Storage.ModelFormat); }
            catch (Exception e) when (Config.IsBadJson(e)) { Fail(s, "400 Bad Request", "Model is not valid: " + e.Message); return; }
        }
        if (!WriteFile(s, file, body)) return;
        if (isModel) Interlocked.Increment(ref version); // not on images: OBS would flicker while art is uploaded
        else Interlocked.Increment(ref images); // OBS loads the pictures again at the next save
        Send(s, "200 OK", extraHeaders: $"X-Rev: {Rev(file)}\r\n");
    }

    /** A string field of a small JSON request, or null (missing, not a string, or not JSON). */
    static string? Field(byte[] body, string key)
    {
        try { return JsonNode.Parse(body)?[key] is JsonValue v && v.TryGetValue(out string? str) ? str : null; }
        catch (Exception e) when (Config.IsBadJson(e)) { return null; }
    }

    static readonly JsonSerializerOptions Pretty = new() { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    /** The model.json of a stored model, checked; null after answering with the problem. */
    static JsonNode? ReadModel(NetworkStream s, string? id)
    {
        if (!Storage.ModelExists(id)) { Fail(s, "404 Not Found", "No such model"); return null; }
        try { return Config.ParseOfFormat(File.ReadAllBytes(Path.Combine(Storage.ModelsDir, id!, "model.json")), Storage.ModelFormat); }
        catch (Exception e) when (Config.IsBadJson(e) || e is IOException or UnauthorizedAccessException)
        {
            Program.Log($"reading model {id} failed: {e.Message}");
            Fail(s, "500 Internal Server Error", "Can't read that model: its model.json is damaged or locked.");
            return null;
        }
    }

    // {"model": id, "name": "New name"}: only the name people see changes, not the folder (id).
    static void Rename(NetworkStream s, byte[] body)
    {
        string? id = Field(body, "model"), name = Field(body, "name")?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 80) { Fail(s, "400 Bad Request", "Use a name of 1 to 80 characters"); return; }
        if (ReadModel(s, id) is not JsonNode model) return;
        model["name"] = name;
        string file = Path.Combine(Storage.ModelsDir, id!, "model.json");
        if (!WriteFile(s, file, JsonSerializer.SerializeToUtf8Bytes(model, Pretty))) return;
        if (id == Storage.ActiveModel) Interlocked.Increment(ref version);
        // its new revision: the panel that renamed it must not see its own rename as another window's change
        Send(s, "200 OK", "application/json", JsonSerializer.SerializeToUtf8Bytes(State()), $"X-Model: {id}\r\nX-Rev: {Rev(file)}\r\n");
    }

    // {"model": id}: a copy named "<name> copy", not made active.
    static void Duplicate(NetworkStream s, byte[] body)
    {
        string? id = Field(body, "model");
        if (ReadModel(s, id) is not JsonNode model) return;
        string name = CopyName(Storage.NameOf(model, id!));
        model["name"] = name;
        string tmp = Path.Combine(Storage.ModelsDir, ".copy-" + Guid.NewGuid().ToString("N"));
        try
        {
            Directory.CreateDirectory(tmp);
            foreach (var f in Directory.GetFiles(Path.Combine(Storage.ModelsDir, id!)).Where(f => IsPlainName(Path.GetFileName(f)) && IsImage(f)))
                File.Copy(f, Path.Combine(tmp, Path.GetFileName(f)));
            File.WriteAllBytes(Path.Combine(tmp, "model.json"), JsonSerializer.SerializeToUtf8Bytes(model, Pretty));
            SendJson(s, new { id = Storage.AddModel(tmp, name) });
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Program.Log("duplicate failed: " + e.Message);
            Fail(s, "500 Internal Server Error", "Windows couldn't write the copy (is the disk full, or a file open somewhere?)");
        }
        finally { if (Directory.Exists(tmp)) Directory.Delete(tmp, true); }
    }

    // {"model": id}: to the Recycle Bin. If it was on screen, the first model left takes over.
    static void Delete(NetworkStream s, byte[] body)
    {
        string? id = Field(body, "model");
        if (!Storage.ModelExists(id)) { Fail(s, "404 Not Found", "No such model"); return; }
        if (!Storage.ToRecycleBin(Path.Combine(Storage.ModelsDir, id!))) { Program.Log($"delete {id} failed"); Fail(s, "500 Internal Server Error", "Windows couldn't move it to the Recycle Bin (is a file open somewhere?)"); return; }
        if (id == Storage.ActiveModel)
        {
            Storage.Activate(Storage.Models().Select(m => m.Id).FirstOrDefault() ?? "", null);
            Interlocked.Increment(ref images);
            Interlocked.Increment(ref version);
        }
        SendJson(s, State());
    }

    // {"theme": "dark" | "light"}: remembered, so the window opens in the panel's colors (no flash)
    static void SetTheme(NetworkStream s, byte[] body)
    {
        string? theme = Field(body, "theme");
        if (theme is not ("dark" or "light")) { Fail(s, "400 Bad Request", "Expected {\"theme\": \"dark\" or \"light\"}"); return; }
        Storage.SetTheme(theme);
        Program.ThemeChanged();
        Send(s, "200 OK");
    }

    // A .puppet is a zip of model.json + images. Folders inside it are flattened; other files are skipped.
    static void Import(NetworkStream s, byte[] body)
    {
        string tmp = Path.Combine(Storage.ModelsDir, ".import-" + Guid.NewGuid().ToString("N"));
        try
        {
            using var zip = new ZipArchive(new MemoryStream(body), ZipArchiveMode.Read);
            var files = zip.Entries.Where(e => e.Length > 0 && !e.FullName.EndsWith('/'))
                                   .Where(e => IsPlainName(e.Name) && (e.Name == "model.json" || IsImage(e.Name)))
                                   .ToList();
            if (zip.Entries.FirstOrDefault(e => IsImage(e.Name) && Storage.IsDeviceName(e.Name)) is { } odd)
            {
                Fail(s, "400 Bad Request", $"A picture in this model is named \"{odd.Name}\", a name Windows keeps for itself. Rename that picture and import again.");
                return;
            }
            if (files.Sum(e => e.Length) > MaxUnzipped) { Fail(s, "400 Bad Request", "Model is too big when unpacked"); return; }
            if (files.Select(e => e.Name.ToLowerInvariant()).Distinct().Count() != files.Count) { Fail(s, "400 Bad Request", "Two files in the model have the same name"); return; }
            var modelEntry = files.FirstOrDefault(e => e.Name == "model.json");
            if (modelEntry is null) { Fail(s, "400 Bad Request", "No model.json inside: is this a PNG-Trigger Puppet model?"); return; }

            JsonNode model;
            using (var ms = new MemoryStream())
            {
                using (var es = modelEntry.Open()) es.CopyTo(ms);
                model = Config.ParseOfFormat(ms.ToArray(), Storage.ModelFormat);
            }
            string name = Storage.NameOf(model, "Imported model");

            Directory.CreateDirectory(tmp);
            foreach (var e in files) e.ExtractToFile(Path.Combine(tmp, e.Name)); // names are plain: no path tricks possible
            SendJson(s, new { id = Storage.AddModel(tmp, name) });
        }
        catch (Exception e) when (e is InvalidDataException || Config.IsBadJson(e))
        {
            Program.Log("import refused: " + e.Message);
            Fail(s, "400 Bad Request", "This file is damaged or isn't a PNG-Trigger Puppet model.");
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Program.Log("import failed: " + e.Message);
            Fail(s, "500 Internal Server Error", "Windows couldn't save the model (is the disk full?)");
        }
        finally { if (Directory.Exists(tmp)) Directory.Delete(tmp, true); }
    }

    static bool WriteFile(NetworkStream s, string file, byte[] body)
    {
        try
        {
            Storage.WriteSafely(file, body);
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Program.Log($"save {file} failed: {e.Message}"); // the details name folders (and so the Windows user): log only, not on stream
            Fail(s, "500 Internal Server Error", "Windows couldn't write the file (is the disk full, or the file open in another program?)");
            return false;
        }
    }

    static void Bind(NetworkStream s)
    {
        var press = Input.NextPress();
        int vk = 0; // 0 = timed out or replaced by a newer bind request
        try { if (press.Wait(TimeSpan.FromSeconds(15))) vk = press.Result; }
        catch (AggregateException) { }
        SendJson(s, new { vk });
    }

    // ---------- live stream ----------

    static void Stream(NetworkStream s)
    {
        Write(s, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\n\r\n");
        string? last = null;
        var seen = (Stamp: -1L, Mic: -1, Version: -1, Images: -1);
        int idle = 0;
        while (true)
        {
            var now = (Input.Stamp, Mic.Level, version, images);
            string snap = now == seen ? last! : Input.Snapshot(now.version, now.images); // nothing happened: skip building the message
            seen = now;
            if (snap != last) { Write(s, "data: " + snap + "\n\n"); last = snap; idle = 0; }
            else if (++idle > 250) { Write(s, ": ping\n\n"); idle = 0; } // detects closed clients
            Thread.Sleep(8);
        }
    }
}
