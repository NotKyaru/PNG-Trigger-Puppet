using System.Runtime.InteropServices;

namespace PNGTriggerPuppet;

// Loudness of a microphone (the one the profile names, else the Windows default), for parts that show only while you talk. The pages get the level
// (0..100 = -60..0 dB) and decide "talking" against the profile's threshold; nothing is recorded or kept.
// The microphone is only open while the profile turns it on.
static class Mic
{
    public static volatile int Level;
    static readonly object Gate = new();
    static bool wanted, running;
    static string? device; // name as Windows lists it; null = the default
    static string? lastError;

    /** The recording devices, by name (Windows cuts the names at 31 characters). */
    public static string[] Devices()
    {
        int count = waveInGetNumDevs();
        var names = new List<string>();
        for (int i = 0; i < count; i++)
            if (waveInGetDevCapsW((nint)i, out var caps, (uint)Marshal.SizeOf<WAVEINCAPSW>()) == 0) names.Add(caps.szPname);
        return [.. names];
    }

    public static void Enable(bool on, string? name)
    {
        lock (Gate)
        {
            wanted = on;
            device = string.IsNullOrEmpty(name) ? null : name;
            if (!on || running) return;
            running = true;
            new Thread(Run) { IsBackground = true, Name = "mic" }.Start();
        }
    }

    static bool Wanted(string? dev) { lock (Gate) return wanted && device == dev; }

    static void Run()
    {
        while (true)
        {
            string? dev;
            lock (Gate) { if (!wanted) { running = false; Level = 0; return; } dev = device; }
            try { Capture(dev); lastError = null; }
            catch (Exception e) when (e is InvalidOperationException or OutOfMemoryException)
            {
                if (e.Message != lastError) Program.Log("microphone: " + e.Message); // once, not every retry
                lastError = e.Message;
            }
            Level = 0;
            if (Wanted(dev)) Thread.Sleep(2000); // unplugged or busy: try again
        }
    }

    const int Rate = 16000, BufBytes = Rate / 20 * 2, Buffers = 4; // 50 ms of 16-bit mono per buffer

    static void Capture(string? dev)
    {
        // a named device that isn't plugged in: the default one, rather than nothing
        uint id = dev != null && Array.IndexOf(Devices(), dev) is >= 0 and var found ? (uint)found : WAVE_MAPPER;
        var fmt = new WAVEFORMATEX { wFormatTag = 1, nChannels = 1, nSamplesPerSec = Rate, nAvgBytesPerSec = Rate * 2, nBlockAlign = 2, wBitsPerSample = 16 };
        Check(waveInOpen(out nint h, id, ref fmt, 0, 0, 0), "no microphone could be opened");
        int size = Marshal.SizeOf<WAVEHDR>();
        int flagsAt = (int)Marshal.OffsetOf<WAVEHDR>(nameof(WAVEHDR.dwFlags)), recordedAt = (int)Marshal.OffsetOf<WAVEHDR>(nameof(WAVEHDR.dwBytesRecorded));
        var headers = new nint[Buffers];
        try
        {
            for (int i = 0; i < Buffers; i++)
            {
                headers[i] = Marshal.AllocHGlobal(size);
                Marshal.StructureToPtr(new WAVEHDR { lpData = Marshal.AllocHGlobal(BufBytes), dwBufferLength = BufBytes }, headers[i], false);
                Check(waveInPrepareHeader(h, headers[i], (uint)size), "could not prepare the microphone");
                Check(waveInAddBuffer(h, headers[i], (uint)size), "could not read the microphone");
            }
            Check(waveInStart(h), "could not start the microphone");
            var samples = new short[BufBytes / 2];
            while (Wanted(dev)) // a new device or off: close this one
            {
                foreach (var hdr in headers)
                {
                    if ((Marshal.ReadInt32(hdr, flagsAt) & WHDR_DONE) == 0) continue;
                    int n = Marshal.ReadInt32(hdr, recordedAt) / 2;
                    Marshal.Copy(Marshal.ReadIntPtr(hdr), samples, 0, n);
                    double sum = 0;
                    for (int i = 0; i < n; i++) sum += (double)samples[i] * samples[i];
                    double db = 20 * Math.Log10(Math.Max(Math.Sqrt(sum / Math.Max(n, 1)) / 32768, 1e-6));
                    Level = (int)Math.Round(Math.Clamp((db + 60) / 60 * 100, 0, 100));
                    Check(waveInAddBuffer(h, hdr, (uint)size), "the microphone stopped");
                }
                Thread.Sleep(10);
            }
        }
        finally
        {
            waveInReset(h); // hands back every buffer, so they can be freed
            foreach (var hdr in headers)
            {
                if (hdr == 0) continue;
                waveInUnprepareHeader(h, hdr, (uint)size);
                Marshal.FreeHGlobal(Marshal.ReadIntPtr(hdr));
                Marshal.FreeHGlobal(hdr);
            }
            waveInClose(h);
        }
    }

    static void Check(int result, string what)
    {
        if (result != 0) throw new InvalidOperationException($"{what} (error {result})");
    }

    const uint WAVE_MAPPER = 0xFFFFFFFF;
    const int WHDR_DONE = 1;

    [StructLayout(LayoutKind.Sequential)]
    struct WAVEFORMATEX { public ushort wFormatTag, nChannels; public uint nSamplesPerSec, nAvgBytesPerSec; public ushort nBlockAlign, wBitsPerSample, cbSize; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct WAVEINCAPSW { public ushort wMid, wPid; public uint vDriverVersion; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szPname; public uint dwFormats; public ushort wChannels, wReserved1; }

    [StructLayout(LayoutKind.Sequential)]
    struct WAVEHDR { public nint lpData; public uint dwBufferLength, dwBytesRecorded; public nint dwUser; public uint dwFlags, dwLoops; public nint lpNext, reserved; }

    [DllImport("winmm.dll")] static extern int waveInGetNumDevs();
    [DllImport("winmm.dll", CharSet = CharSet.Unicode)] static extern int waveInGetDevCapsW(nint id, out WAVEINCAPSW caps, uint size);
    [DllImport("winmm.dll")] static extern int waveInOpen(out nint h, uint device, ref WAVEFORMATEX format, nint callback, nint instance, uint flags);
    [DllImport("winmm.dll")] static extern int waveInPrepareHeader(nint h, nint hdr, uint size);
    [DllImport("winmm.dll")] static extern int waveInUnprepareHeader(nint h, nint hdr, uint size);
    [DllImport("winmm.dll")] static extern int waveInAddBuffer(nint h, nint hdr, uint size);
    [DllImport("winmm.dll")] static extern int waveInStart(nint h);
    [DllImport("winmm.dll")] static extern int waveInReset(nint h);
    [DllImport("winmm.dll")] static extern int waveInClose(nint h);
}
