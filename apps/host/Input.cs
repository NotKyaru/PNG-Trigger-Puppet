using System.Diagnostics;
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
    static long stamp; // bumped on every change, so the live stream only rebuilds its message when something happened
    static string blindTo = ""; // the program last in front whose input Windows hides from us (it runs as administrator)
    static bool warned;

    /** Called once, from the input thread, the first time a program in front hides its input from us. */
    public static Action<string>? OnBlind;

    /** Changes whenever the snapshot may have changed. */
    public static long Stamp => Interlocked.Read(ref stamp);

    public static void Start()
    {
        // its own thread with a bare message loop: a fast mouse sends up to 8000 messages a second, and through the
        // UI thread's WinForms loop each one cost ~35 µs
        var ready = new TaskCompletionSource();
        new Thread(() => Pump(ready)) { IsBackground = true, Name = "Raw input" }.Start();
        ready.Task.GetAwaiter().GetResult(); // a failed registration throws here, as it did on the UI thread
        // locking the PC (Win+L) swallows key-ups: forget what was held, or the model stays in that pose
        Microsoft.Win32.SystemEvents.SessionSwitch += (_, _) => Forget();
    }

    static void Forget() { lock (Gate) { Held.Clear(); stamp++; } }

    static void Pump(TaskCompletionSource ready)
    {
        try
        {
            nint window = CreateWindowEx(0, "Message", null, 0, 0, 0, 0, 0, HWND_MESSAGE, 0, 0, 0); // invisible, message-only
            if (window == 0) throw new InvalidOperationException("could not make the input window: " + Marshal.GetLastWin32Error());
            RAWINPUTDEVICE[] devices =
            [
                new() { usUsagePage = 1, usUsage = 2, dwFlags = RIDEV_INPUTSINK, hwndTarget = window }, // mouse
                new() { usUsagePage = 1, usUsage = 6, dwFlags = RIDEV_INPUTSINK, hwndTarget = window }, // keyboard
            ];
            if (!RegisterRawInputDevices(devices, (uint)devices.Length, (uint)Marshal.SizeOf<RAWINPUTDEVICE>()))
                throw new InvalidOperationException("RegisterRawInputDevices failed: " + Marshal.GetLastWin32Error());
            SetTimer(window, 1, 500, 0);
        }
        catch (Exception e) { ready.SetException(e); return; }
        ready.SetResult();

        bool onDesktop = true;
        while (true)
        {
            // waking up costs far more than reading a message, and a fast mouse sends up to 8 a millisecond: wait for
            // input, let a few ms of it gather, then read it all at once (at most a frame later on stream)
            MsgWaitForMultipleObjectsEx(0, 0, INFINITE, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
            Thread.Sleep(4);
            ReadQueued();
            while (PeekMessage(out var msg, 0, 0, 0, PM_REMOVE))
            {
                if (msg.message == WM_INPUT) OnRawInput(msg.lParam); // one that arrived after the batch
                else if (msg.message == WM_TIMER)
                {
                    // a UAC prompt or Ctrl+Alt+Del shows a desktop of its own, and the key-ups land there: forget what was held
                    bool now = OnUserDesktop();
                    if (onDesktop && !now) Forget();
                    onDesktop = now;
                    CheckForeground();
                }
                DispatchMessage(ref msg); // the window's DefWindowProc frees each WM_INPUT's data
            }
        }
    }

    /**
     * Windows hides keys and mouse from a program while one running above it (as administrator, when we don't) is in
     * front: many games with anti-cheat do. Our own window in front keeps what was there before, so the panel still
     * says it after an Alt+Tab out of the game.
     */
    static void CheckForeground()
    {
        GetWindowThreadProcessId(GetForegroundWindow(), out int pid);
        if (pid == 0 || pid == Environment.ProcessId) return;
        string above = RunsAbove(pid) ? NameOf(pid) : "";
        if (above == blindTo) return;
        lock (Gate) { blindTo = above; stamp++; }
        if (above != "" && !warned) { warned = true; OnBlind?.Invoke(above); }
    }

    static readonly int ownLevel = LevelOf(Environment.ProcessId);

    internal static bool RunsAbove(int pid) => LevelOf(pid) > ownLevel;

    /**
     * A process's integrity level (0x2000 a normal program, 0x3000 one run as administrator). A token we may not read
     * belongs to a higher one. 0 when the process can't be opened at all.
     */
    // shortcut: a protected process that refuses even this query reads as 0 (never warned about), add a check if such a game shows up
    internal static int LevelOf(int pid)
    {
        nint process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (process == 0) return 0;
        try
        {
            if (!OpenProcessToken(process, TOKEN_QUERY, out nint token)) return Marshal.GetLastWin32Error() == ERROR_ACCESS_DENIED ? int.MaxValue : 0;
            nint label = Marshal.AllocHGlobal(64);
            try
            {
                if (!GetTokenInformation(token, TokenIntegrityLevel, label, 64, out _)) return 0;
                nint sid = Marshal.ReadIntPtr(label); // TOKEN_MANDATORY_LABEL: the level is the SID's last part
                return Marshal.ReadInt32(GetSidSubAuthority(sid, (uint)Marshal.ReadByte(GetSidSubAuthorityCount(sid)) - 1));
            }
            finally { Marshal.FreeHGlobal(label); CloseHandle(token); }
        }
        finally { CloseHandle(process); }
    }

    static string NameOf(int pid)
    {
        try { using var p = Process.GetProcessById(pid); return p.ProcessName; } catch (ArgumentException) { return "A program"; }
    }

    /** False while Windows shows its secure desktop (UAC, Ctrl+Alt+Del, the lock screen): only Windows may open it. */
    static bool OnUserDesktop()
    {
        nint desktop = OpenInputDesktop(0, false, DESKTOP_READOBJECTS);
        if (desktop == 0) return false;
        CloseDesktop(desktop);
        return true;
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

    public static string Snapshot(int configVersion, int imageVersion)
    {
        lock (Gate)
        {
            var held = Held.Where(keyMap.ContainsKey).SelectMany(vk => keyMap[vk]).Distinct();
            return JsonSerializer.Serialize(new { v = configVersion, i = imageVersion, x, y, held, n = Presses, mic = Mic.Level, blind = blindTo });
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

    // only the input thread reads, so these buffers are reused: a key or mouse message takes 40-48 bytes
    const int BufBytes = 256, BatchBytes = 16384;
    static readonly nint buf = Marshal.AllocHGlobal(BufBytes), batch = Marshal.AllocHGlobal(BatchBytes);
    static readonly uint hdr = (uint)(8 + 2 * IntPtr.Size); // RAWINPUTHEADER

    /** All the input queued, in batches (this also takes its WM_INPUT messages off the queue). */
    static void ReadQueued()
    {
        while (true)
        {
            uint size = BatchBytes, count = GetRawInputBuffer(batch, ref size, hdr);
            if (count is 0 or uint.MaxValue) return;
            lock (Gate)
                for (nint at = batch; count-- > 0; at = (at + Marshal.ReadInt32(at, 4) + 7) & ~(nint)7) Handle(at); // blocks are 8-byte aligned
        }
    }

    static void OnRawInput(nint lParam)
    {
        uint size = BufBytes;
        if (GetRawInputData(lParam, RID_INPUT, buf, ref size, hdr) is 0 or uint.MaxValue) return;
        lock (Gate) Handle(buf);
    }

    /** One RAWINPUT; call holding Gate. */
    static void Handle(nint raw)
    {
        int type = Marshal.ReadInt32(raw, 0);
        nint d = raw + (nint)hdr;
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

    const uint WM_INPUT = 0x00FF, WM_TIMER = 0x0113;
    const uint RID_INPUT = 0x10000003, RIDEV_INPUTSINK = 0x100, DESKTOP_READOBJECTS = 0x0001;
    const int RI_KEY_E0 = 2;
    const nint HWND_MESSAGE = -3;
    const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000, TOKEN_QUERY = 0x0008;
    const int ERROR_ACCESS_DENIED = 5, TokenIntegrityLevel = 25;
    const uint INFINITE = 0xFFFFFFFF, QS_ALLINPUT = 0x04FF, MWMO_INPUTAVAILABLE = 0x0004, PM_REMOVE = 0x0001;

    [StructLayout(LayoutKind.Sequential)]
    struct RAWINPUTDEVICE { public ushort usUsagePage; public ushort usUsage; public uint dwFlags; public nint hwndTarget; }

    [StructLayout(LayoutKind.Sequential)]
    struct MSG { public nint hwnd; public uint message; public nint wParam; public nint lParam; public uint time; public int ptX, ptY; public uint lPrivate; }

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern nint CreateWindowEx(int exStyle, string className, string? windowName, int style, int x, int y, int width, int height, nint parent, nint menu, nint instance, nint param);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool PeekMessage(out MSG msg, nint hwnd, uint min, uint max, uint remove);

    [DllImport("user32.dll")]
    static extern uint MsgWaitForMultipleObjectsEx(uint count, nint handles, uint ms, uint wakeMask, uint flags);

    [DllImport("user32.dll")]
    static extern uint GetRawInputBuffer(nint data, ref uint size, uint headerSize);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern nint DispatchMessage(ref MSG msg);

    [DllImport("user32.dll")]
    static extern nuint SetTimer(nint hwnd, nuint id, uint ms, nint callback);

    [DllImport("user32.dll")]
    static extern nint GetForegroundWindow();

    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(nint hwnd, out int pid);

    [DllImport("kernel32.dll")]
    static extern nint OpenProcess(uint access, bool inherit, int pid);

    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(nint handle);

    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool OpenProcessToken(nint process, uint access, out nint token);

    [DllImport("advapi32.dll")]
    static extern bool GetTokenInformation(nint token, int kind, nint data, int length, out int needed);

    [DllImport("advapi32.dll")]
    static extern nint GetSidSubAuthority(nint sid, uint index);

    [DllImport("advapi32.dll")]
    static extern nint GetSidSubAuthorityCount(nint sid);

    [DllImport("user32.dll")]
    static extern nint OpenInputDesktop(uint flags, bool inherit, uint access);

    [DllImport("user32.dll")]
    static extern bool CloseDesktop(nint desktop);

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] devices, uint count, uint size);

    [DllImport("user32.dll")]
    static extern uint GetRawInputData(nint hRawInput, uint command, nint data, ref uint size, uint headerSize);
}
