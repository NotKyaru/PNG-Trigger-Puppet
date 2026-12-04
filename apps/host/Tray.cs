using System.Diagnostics;
using System.Drawing.Drawing2D;

namespace PNGTriggerPuppet;

// Tray icon: keeps the app reachable while its window is hidden.
sealed class Tray : IDisposable
{
    readonly NotifyIcon icon;

    public Tray()
    {
        var menu = new ContextMenuStrip();
        menu.Items.Add("Open control panel", null, (_, _) => Program.ShowPanel());
        menu.Items.Add("Copy OBS link", null, (_, _) => Clipboard.SetText(Program.OverlayUrl));
        menu.Items.Add("Open models folder", null, (_, _) => Process.Start("explorer.exe", Storage.ModelsDir));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Quit", null, (_, _) => Program.Quit());

        icon = new NotifyIcon { Icon = Program.AppIcon, Text = $"PNG-Trigger Puppet {Program.Version} (running)", ContextMenuStrip = menu, Visible = true };
        icon.DoubleClick += (_, _) => Program.ShowPanel();
    }

    public void ShowTip(string title, string text) => icon.ShowBalloonTip(3000, title, text, ToolTipIcon.Info);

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
            g.DrawString("N", font, Brushes.White, new RectangleF(0, 1, 32, 32), center);
        }
        return Icon.FromHandle(bmp.GetHicon());
    }

    public void Dispose()
    {
        icon.Visible = false;
        icon.Dispose();
    }
}
