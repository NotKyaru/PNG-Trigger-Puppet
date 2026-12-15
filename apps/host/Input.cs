using System.Runtime.InteropServices;
using System.Text.Json;

namespace PNGTriggerPuppet;

// Reads keyboard/mouse with Windows Raw Input: works while a game is focused and gives real mouse
// movement even when the game locks the cursor. Keys are turned into actions ("reload", "aim", ...)
// here, so pages only ever see actions, never what you type. The one exception is NextPress(),
// which hands out a single raw key when the user asks to rebind.
static class Input
{
    static readonly object Gate = new();
    static readonly int[] ButtonVk = [1, 2, 4, 5, 6]; // left, right, middle, X1, X2
    static readonly HashSet<int> Held = [];
    static readonly Dictionary<string, int> Presses = []; // per action, so quick clicks between snapshots are never missed
    static Dictionary<int, List<string>> keyMap = [];
    static long x, y;                 // accumulated mouse movement (raw counts)
    static int absX = -1, absY = -1;  // last absolute position, for absolute-mode mice (RDP, tablets)
    static TaskCompletionSource<int>? bindWaiter;
    static Sink? sink;
    static long stamp; // bumped on every change, so the live stream only rebuilds its message when something happened

    /** Changes whenever the snapshot may have changed. */
    public static long Stamp => Interlocked.Read(ref stamp);

    public static void Start()
    {
        sink = new Sink();
        // locking the PC (Win+L) swallows key-ups: forget what was held, or the model stays in that pose
        Microsoft.Win32.SystemEvents.SessionSwitch += (_, _) => { lock (Gate) { Held.Clear(); stamp++; } };
    }

    public static void SetKeyMap(Dictionary<int, List<string>> map) { lock (Gate) { keyMap = map; stamp++; } }

    // Completes with the virtual-key code of the next key or button pressed.
    public static Task<int> NextPress()
    {
        var waiter = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (Gate)
        {
            bindWaiter?.TrySetCanceled();
            bindWaiter = waiter;
        }
        return waiter.Task;
    }

    public static string Snapshot(int configVersion)
    {
        lock (Gate)
        {
            var held = Held.Where(keyMap.ContainsKey).SelectMany(vk => keyMap[vk]).Distinct();
            return JsonSerializer.Serialize(new { v = configVersion, x, y, held, n = Presses, mic = Mic.Level });
        }
    }

    static void Set(int vk, bool down)
    {
        if (!down) { Held.Remove(vk); return; }
        if (!Held.Add(vk)) return; // key auto-repeat
        if (bindWaiter != null) { bindWaiter.TrySetResult(vk); bindWaiter = null; }
        if (keyMap.TryGetValue(vk, out var actions)) foreach (var action in actions) Presses[action] = Presses.GetValueOrDefault(action) + 1;
    }

    /**
     * Raw input names only "Shift", "Ctrl" or "Alt" (16, 17, 18); this is the side too (160..165), from the scan code
     * (0x36 = right Shift) or the E0 flag (right Ctrl/Alt). 0 for other keys. Both codes are held, so a "Shift"
     * binding fires on either side and a "Left Shift" one only on the left.
     */
    internal static int Sided(int vk, int makeCode, int flags) => vk switch
    {
        16 => makeCode == 0x36 ? 161 : 160,
        17 => (flags & RI_KEY_E0) != 0 ? 163 : 162,
        18 => (flags & RI_KEY_E0) != 0 ? 165 : 164,
        _ => 0,
    };

    static void OnRawInput(nint lParam)
    {
        int hdr = 8 + 2 * IntPtr.Size; // RAWINPUTHEADER
        uint size = 0;
        GetRawInputData(lParam, RID_INPUT, 0, ref size, (uint)hdr);
        nint buf = Marshal.AllocHGlobal((int)size);
        try
        {
            if (GetRawInputData(lParam, RID_INPUT, buf, ref size, (uint)hdr) != size) return;
            int type = Marshal.ReadInt32(buf, 0);
            nint d = buf + hdr;
            lock (Gate)
            {
                stamp++;
                if (type == 1) // RAWKEYBOARD: MakeCode @0, Flags @2, VKey @6
                {
                    int vk = (ushort)Marshal.ReadInt16(d, 6), flags = (ushort)Marshal.ReadInt16(d, 2);
                    bool up = (flags & 1) != 0; // RI_KEY_BREAK
                    if (vk is > 0 and < 255) Set(vk, !up); // first, so a rebind still gets "Shift" (works on both sides)
                    if (Sided(vk, (ushort)Marshal.ReadInt16(d, 0), flags) is > 0 and var side) Set(side, !up);
                }
                else if (type == 0) // RAWMOUSE: usFlags @0, usButtonFlags @4, lLastX @12, lLastY @16
                {
                    int flags = (ushort)Marshal.ReadInt16(d, 0);
                    int btn = (ushort)Marshal.ReadInt16(d, 4);
                    int lx = Marshal.ReadInt32(d, 12), ly = Marshal.ReadInt32(d, 16);
                    if ((flags & 1) == 0) { x += lx; y += ly; }
                    else
                    {
                        var screen = (flags & 2) != 0 ? SystemInformation.VirtualScreen : Screen.PrimaryScreen!.Bounds;
                        if (absX >= 0) { x += (long)(lx - absX) * screen.Width / 65535; y += (long)(ly - absY) * screen.Height / 65535; }
                        absX = lx; absY = ly;
                    }
                    for (int i = 0; i < ButtonVk.Length; i++)
                    {
                        if ((btn & (1 << (2 * i))) != 0) Set(ButtonVk[i], true);
                        if ((btn & (2 << (2 * i))) != 0) Set(ButtonVk[i], false);
                    }
                }
            }
        }
        finally { Marshal.FreeHGlobal(buf); }
    }

    sealed class Sink : NativeWindow
    {
        public Sink()
        {
            CreateHandle(new CreateParams { Parent = -3 }); // HWND_MESSAGE: invisible message-only window
            RAWINPUTDEVICE[] devices =
            [
                new() { usUsagePage = 1, usUsage = 2, dwFlags = RIDEV_INPUTSINK, hwndTarget = Handle }, // mouse
                new() { usUsagePage = 1, usUsage = 6, dwFlags = RIDEV_INPUTSINK, hwndTarget = Handle }, // keyboard
            ];
            if (!RegisterRawInputDevices(devices, (uint)devices.Length, (uint)Marshal.SizeOf<RAWINPUTDEVICE>()))
                throw new InvalidOperationException("RegisterRawInputDevices failed: " + Marshal.GetLastWin32Error());
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_INPUT) OnRawInput(m.LParam);
            base.WndProc(ref m);
        }
    }

    const int WM_INPUT = 0x00FF;
    const uint RID_INPUT = 0x10000003, RIDEV_INPUTSINK = 0x100;
    const int RI_KEY_E0 = 2;

    [StructLayout(LayoutKind.Sequential)]
    struct RAWINPUTDEVICE { public ushort usUsagePage; public ushort usUsage; public uint dwFlags; public nint hwndTarget; }

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] devices, uint count, uint size);

    [DllImport("user32.dll")]
    static extern uint GetRawInputData(nint hRawInput, uint command, nint data, ref uint size, uint headerSize);
}
