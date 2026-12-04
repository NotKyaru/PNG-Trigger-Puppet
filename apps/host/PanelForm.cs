using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace PNGTriggerPuppet;

// The control panel as a real app window: the same editor page, drawn by WebView2 (Edge's engine, built into
// Windows), so the preview renders exactly like OBS. Closing the window only hides it; the model keeps running.
sealed class PanelForm : Form
{
    record WindowBounds(int X, int Y, int W, int H, bool Maximized);

    // the page's background in the current theme, so opening the window doesn't flash another color
    static Color Background => Storage.Dark ? Color.FromArgb(21, 20, 27) : Color.FromArgb(236, 233, 243);
    readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Background };
    readonly string boundsFile = Path.Combine(Program.DataDir, "window.json");
    readonly bool devMode;
    bool ready, hiddenTipShown;

    // True when WebView2 couldn't start: the panel is then opened in the browser instead.
    public bool Failed { get; private set; }

    public PanelForm(bool devMode)
    {
        this.devMode = devMode;
        Text = "PNG-Trigger Puppet";
        Icon = Program.AppIcon;
        BackColor = Background;
        MinimumSize = new Size(420, 500);
        StartPosition = FormStartPosition.Manual;
        LoadBounds();
        Controls.Add(web);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        ApplyTheme();
    }

    /** Window, page background and title bar in the current theme. */
    public void ApplyTheme()
    {
        BackColor = Background;
        web.DefaultBackgroundColor = Background;
        if (!IsHandleCreated) return;
        int dark = Storage.Dark ? 1 : 0;
        DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int)); // DWMWA_USE_IMMERSIVE_DARK_MODE: title bar to match the panel
    }

    [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(nint hwnd, int attribute, ref int value, int size);

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        try
        {
            // Keep WebView2's cache in our data folder: the folder next to the .exe may be read-only (Program Files).
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.DataDir, "WebView2"));
            await web.EnsureCoreWebView2Async(env);
        }
        catch (Exception ex) // any failure here has the same safe answer: fall back to the browser
        {
            Program.Log("WebView2 unavailable, opening the panel in the browser: " + ex.Message);
            Failed = true;
            Program.OpenUrl(Program.PanelUrl);
            BeginInvoke(new Action(Hide));
            return;
        }
        var settings = web.CoreWebView2.Settings;
        settings.AreDevToolsEnabled = devMode;
        settings.AreBrowserAcceleratorKeysEnabled = devMode; // no F5/Ctrl+R reloads that would drop unsaved edits
        settings.IsStatusBarEnabled = false;
        web.CoreWebView2.NewWindowRequested += (_, ev) => { ev.Handled = true; Program.OpenUrl(ev.Uri); }; // links open in the real browser
        web.Source = new Uri(Program.PanelUrl);
        ready = true;
    }

    public async Task<bool> HasUnsavedChangesAsync()
    {
        if (!ready) return false;
        string result = await web.ExecuteScriptAsync("(() => { const b = document.querySelector('#save'); return !!b && !b.disabled; })()");
        return result == "true";
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        SaveBounds();
        // Every close (X, Alt+F4, taskbar, other programs) only hides to the tray. The panel object must survive:
        // the tray and a second launch show it again. Only Quit, Windows shutdown and Task Manager really close it.
        if (e.CloseReason is not (CloseReason.ApplicationExitCall or CloseReason.WindowsShutDown or CloseReason.TaskManagerClosing))
        {
            e.Cancel = true;
            Hide();
            if (!hiddenTipShown)
            {
                hiddenTipShown = true;
                Program.ShowTrayTip("PNG-Trigger Puppet is still running", "The model keeps working for OBS. Quit from the tray icon.");
            }
            return;
        }
        base.OnFormClosing(e);
        if (e.CloseReason == CloseReason.TaskManagerClosing) Application.Exit(); // "End task" means quit the whole app
    }

    void LoadBounds()
    {
        WindowBounds? saved = null;
        try { saved = JsonSerializer.Deserialize<WindowBounds>(File.ReadAllText(boundsFile)); }
        catch (Exception e) when (e is IOException or JsonException) { } // first run or unreadable: use the default

        var rect = saved is null ? Rectangle.Empty : new Rectangle(saved.X, saved.Y, Math.Max(saved.W, MinimumSize.Width), Math.Max(saved.H, MinimumSize.Height));
        if (!Screen.AllScreens.Any(s => s.WorkingArea.IntersectsWith(rect))) // default, or the monitor it was on is gone
        {
            var area = Screen.PrimaryScreen!.WorkingArea;
            var size = new Size(Math.Min(1280, area.Width), Math.Min(820, area.Height));
            rect = new Rectangle(area.Left + (area.Width - size.Width) / 2, area.Top + (area.Height - size.Height) / 2, size.Width, size.Height);
            saved = null;
        }
        Bounds = rect;
        if (saved?.Maximized == true) WindowState = FormWindowState.Maximized;
    }

    void SaveBounds()
    {
        var r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        try { File.WriteAllText(boundsFile, JsonSerializer.Serialize(new WindowBounds(r.X, r.Y, r.Width, r.Height, WindowState == FormWindowState.Maximized))); }
        catch (IOException) { } // losing the window position is harmless
    }
}
