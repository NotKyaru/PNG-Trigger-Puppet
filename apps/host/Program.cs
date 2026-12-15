using System.Diagnostics;
using System.Net.Sockets;
using System.Runtime.InteropServices;

namespace PNGTriggerPuppet;

static class Program
{
    public const int Port = 8765;
    /** This build, as people see it ("1.0.0"): the csproj <Version>. */
    public static readonly string Version = Application.ProductVersion.Split('+')[0];
    public static string DataDir { get; internal set; } = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PNGTriggerPuppet");
    public static readonly string PanelUrl = $"http://localhost:{Port}/editor.html";
    public static readonly string OverlayUrl = $"http://localhost:{Port}/";
    public static Icon AppIcon { get; } = Tray.MakeIcon();

    static PanelForm? panel;
    static Tray? tray;
    static bool devMode;

    // Args: --minimized  start in the tray only (for autostart)
    //       --web <dir>  dev: serve the pages from disk and allow DevTools
    //       --data <dir> tests: keep all data in this folder instead (empty = a fresh install)
    [STAThread]
    static void Main(string[] args)
    {
        string? dataArg = args.SkipWhile(a => a != "--data").Skip(1).FirstOrDefault();
        if (dataArg != null) DataDir = Path.GetFullPath(dataArg);
        using var mutex = new Mutex(true, "PNGTriggerPuppet.Host", out bool firstInstance);
        using var showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, "PNGTriggerPuppet.Show");
        if (!firstInstance)
        {
            if (args.Contains("--minimized")) return; // started with Windows twice (Run list and a Startup shortcut): stay in the tray
            AllowSetForegroundWindow(-1); // let the running copy bring its window to the front
            showSignal.Set();
            return;
        }

        ApplicationConfiguration.Initialize();
        Application.ThreadException += (_, e) => Fail(e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Fail((Exception)e.ExceptionObject);
        Directory.CreateDirectory(DataDir);

        Storage.Init();
        Input.SetKeyMap(Config.LoadKeyMap(Storage.ActiveProfileFile));
        Input.Start(); // raw input on a thread of its own
        var (micOn, micDevice) = Config.LoadMic(Storage.ActiveProfileFile);
        Mic.Enable(micOn, micDevice);

        string? webDir = args.SkipWhile(a => a != "--web").Skip(1).FirstOrDefault();
        try { Server.Start(Port, webDir); }
        catch (SocketException e)
        {
            Log($"port {Port}: {e.SocketErrorCode} {e.Message}");
            MessageBox.Show(e.SocketErrorCode == SocketError.AccessDenied
                ? $"Windows has reserved port {Port} for something else, so PNG-Trigger Puppet can't use it. Restarting the PC often frees it."
                : $"Port {Port} is in use by another copy of PNG-Trigger Puppet or another program. If it's PNG-Trigger Puppet, quit it (tray icon → Quit) and try again.",
                "PNG-Trigger Puppet", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        Log($"started, data in {DataDir}");
        devMode = webDir != null;
        using (tray = new Tray(canAutostart: dataArg == null && webDir == null))
        using (panel = new PanelForm(devMode))
        {
            if (!args.Contains("--minimized")) ShowPanel();
            var ui = SynchronizationContext.Current!; // installed by the WinForms controls created above
            Input.OnBlind = name => ui.Post(_ => tray?.ShowTip("PNG-Trigger Puppet can't see your game",
                $"{name} runs as administrator, so Windows hides its keys and mouse. Quit PNG-Trigger Puppet (tray icon → Quit), then right-click it → Run as administrator."), null);
            new Thread(() => { while (showSignal.WaitOne()) ui.Post(_ => ShowPanel(), null); }) { IsBackground = true }.Start();
            Application.Run();
        }
    }

    /** The panel picked another theme: the window follows (called from the server thread). */
    public static void ThemeChanged()
    {
        if (panel is { IsHandleCreated: true, IsDisposed: false } p) p.BeginInvoke(p.ApplyTheme);
    }

    public static void ShowPanel()
    {
        if (panel is null || panel.Failed) { OpenUrl(PanelUrl); return; }
        if (panel.IsDisposed || panel.Crashed) // closing normally only hides it; never crash if it's gone or its WebView2 died
        {
            panel.Dispose();
            panel = new PanelForm(devMode);
        }
        panel.Show();
        if (panel.WindowState == FormWindowState.Minimized) panel.WindowState = FormWindowState.Normal;
        panel.Activate();
    }

    static bool quitting;

    public static async void Quit()
    {
        if (quitting) return; // still asking about the last Quit
        quitting = true;
        try
        {
            string? ask = null;
            if (panel is { Failed: true }) ask = "Quit PNG-Trigger Puppet? Unsaved edits in the browser tab will be lost."; // can't look into the browser
            else if (panel != null)
            {
                var check = panel.HasUnsavedChangesAsync();
                // a busy page, or one showing a dialog, doesn't answer: ask anyway rather than ignore Quit
                if (await Task.WhenAny(check, Task.Delay(2000)) != check) ask = "PNG-Trigger Puppet may have unsaved changes. Quit anyway?";
                else if (await check) ask = "You have unsaved changes in the control panel. Quit anyway?";
            }
            if (ask != null)
            {
                IWin32Window? owner = null;
                if (panel is { Failed: false }) { ShowPanel(); owner = panel; }
                if (MessageBox.Show(owner, ask, "PNG-Trigger Puppet", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) return;
            }
        }
        catch (Exception e) { Log("could not ask the panel about unsaved changes: " + e.Message); } // a crashed panel must not block Quit
        finally { quitting = false; }
        Application.Exit();
    }

    public static void ShowTrayTip(string title, string text) => tray?.ShowTip(title, text);

    public static void OpenUrl(string url) => Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });

    static readonly Lock LogLock = new();

    public static void Log(string message)
    {
        string file = Path.Combine(DataDir, "host.log");
        lock (LogLock) // threads logging at once would collide on the file and lose lines
        {
            try
            {
                if (new FileInfo(file) is { Exists: true, Length: > 1_000_000 }) File.Move(file, Path.Combine(DataDir, "host.old.log"), true); // keep the last ~2 MB
                File.AppendAllText(file, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {message}{Environment.NewLine}");
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } // logging must never take the app down
        }
    }

    static void Fail(Exception e)
    {
        Log("crash: " + e);
        MessageBox.Show("PNG-Trigger Puppet hit an error and may need a restart:\n\n" + e.Message + $"\n\nDetails: {Path.Combine(DataDir, "host.log")}", "PNG-Trigger Puppet", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    [DllImport("user32.dll")]
    static extern bool AllowSetForegroundWindow(int processId);
}
