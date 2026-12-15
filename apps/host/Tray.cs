using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace PNGTriggerPuppet;

// Tray icon: keeps the app reachable while its window is hidden.
sealed class Tray : IDisposable
{
    readonly NotifyIcon icon;
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", RunName = "PNGTriggerPuppet";

    /** canAutostart: false for test (--data) and dev (--web) copies, which must never start with Windows. */
    public Tray(bool canAutostart)
    {
        var menu = new ContextMenuStrip();
        menu.Items.Add("Open control panel", null, (_, _) => Program.ShowPanel());
        menu.Items.Add("Copy OBS link", null, (_, _) => CopyObsLink());
        menu.Items.Add("Open models folder", null, (_, _) => Process.Start("explorer.exe", Storage.ModelsDir));
        if (canAutostart)
        {
            var autostart = new ToolStripMenuItem("Start with Windows");
            autostart.Click += (_, _) => SetAutostart(!autostart.Checked);
            menu.Opening += (_, _) => autostart.Checked = AutostartIsOn(); // the user may have changed it elsewhere
            menu.Items.Add(autostart);
        }
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Quit", null, (_, _) => Program.Quit());

        icon = new NotifyIcon { Icon = Program.AppIcon, Text = $"PNG-Trigger Puppet {Program.Version} (running)", ContextMenuStrip = menu, Visible = true };
        icon.DoubleClick += (_, _) => Program.ShowPanel();
    }

    public void ShowTip(string title, string text) => icon.ShowBalloonTip(3000, title, text, ToolTipIcon.Info);

    void CopyObsLink()
    {
        try
        {
            Clipboard.SetText(Program.OverlayUrl);
            ShowTip("PNG-Trigger Puppet", "OBS link copied");
        }
        catch (ExternalException) { ShowTip("PNG-Trigger Puppet", "Couldn't copy: try again"); } // another program holds the clipboard
    }

    // On when Windows' Run list starts this very .exe (another copy's entry doesn't count: clicking takes it over).
    static bool AutostartIsOn()
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKey);
        return key?.GetValue(RunName) is string command && command.StartsWith($"\"{Environment.ProcessPath}\"", StringComparison.OrdinalIgnoreCase);
    }

    void SetAutostart(bool on)
    {
        try
        {
            using var key = Registry.CurrentUser.CreateSubKey(RunKey);
            if (on) key.SetValue(RunName, $"\"{Environment.ProcessPath}\" --minimized");
            else key.DeleteValue(RunName, false);
        }
        catch (Exception e) when (e is UnauthorizedAccessException or System.Security.SecurityException or IOException)
        {
            Program.Log("start with Windows: " + e.Message);
            ShowTip("PNG-Trigger Puppet", "Couldn't change Start with Windows: try again");
        }
    }

    public static Icon MakeIcon()
    {
        using var bmp = new Bitmap(32, 32);
        using (var g = Graphics.FromImage(bmp))
        using (var fill = new SolidBrush(Color.FromArgb(255, 107, 74)))
        using (var font = new Font("Segoe UI", 18, FontStyle.Bold, GraphicsUnit.Pixel))
        using (var center = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.FillEllipse(fill, 1, 1, 30, 30);
            g.DrawString("P", font, Brushes.White, new RectangleF(0, 1, 32, 32), center);
        }
        return Icon.FromHandle(bmp.GetHicon());
    }

    public void Dispose()
    {
        icon.Visible = false;
        icon.Dispose();
    }
}
