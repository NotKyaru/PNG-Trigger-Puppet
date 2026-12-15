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

    // True when WebView2's browser process died: this window can't recover, Program.ShowPanel makes a new one.
    public bool Crashed { get; private set; }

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

    // Hidden in the tray, the page must stop drawing (it cost ~16% of a core all stream long). WinForms doesn't tell the
    // WebView2 control its window was hidden, so toggle the control itself (it passes that on as IsVisible), and before
    // the window hides: after, WinForms counts the control as hidden already and says nothing. OBS has its own browser.
    protected override void SetVisibleCore(bool value)
    {
        if (!value) web.Visible = false;
        base.SetVisibleCore(value);
        if (value) web.Visible = true;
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
        web.CoreWebView2.ProcessFailed += (_, ev) =>
        {
            Program.Log("panel page crashed: " + ev.ProcessFailedKind);
            if (ev.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) web.Reload(); // else a blank window
            else if (ev.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                Crashed = true;
                if (Visible) BeginInvoke(Program.ShowPanel); // on screen: swap in a new window now
            }
        };
        web.Source = new Uri(Program.PanelUrl);
        ready = true;
    }

    public async Task<bool> HasUnsavedChangesAsync()
    {
        if (!ready || Crashed) return false;
        string result = await web.ExecuteScriptAsync("(() => { const b = document.querySelector('#save'); return !!b && !b.disabled; })()");
        return result == "true";
    }

    /**
     * Only Quit (the one caller of Application.Exit) and Windows shutting down or logging off really close the app. A WM_CLOSE
     * from another program (Stream Deck, AutoHotkey, CloseMainWindow) arrives as TaskManagerClosing and must not end the overlay.
     */
    internal static bool QuitsOn(CloseReason reason) => reason is CloseReason.ApplicationExitCall or CloseReason.WindowsShutDown;

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        SaveBounds();
        // Every other close (X, Alt+F4, taskbar, other programs) only hides to the tray. The panel object must survive:
        // the tray and a second launch show it again.
        if (!QuitsOn(e.CloseReason))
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
    }

    void LoadBounds()
    {
        WindowBounds? saved = null;
        try { saved = JsonSerializer.Deserialize<WindowBounds>(File.ReadAllText(boundsFile)); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { } // first run or unreadable: use the default

        var rect = saved is null ? Rectangle.Empty : new Rectangle(saved.X, saved.Y, Math.Max(saved.W, MinimumSize.Width), Math.Max(saved.H, MinimumSize.Height));
        // default, or the title bar would be off every screen (its monitor is gone): nothing to grab it by
        if (!Screen.AllScreens.Any(s => s.WorkingArea.IntersectsWith(new Rectangle(rect.X, rect.Y, rect.Width, 40))))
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
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } // losing the window position is harmless
    }
}
