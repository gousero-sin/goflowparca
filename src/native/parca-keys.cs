// LeagueParça keyboard helper: tells the app when Ctrl+Alt+P or Ctrl+Alt+O is pressed, including while
// League has the focus. The game blocks the global shortcuts Windows offers apps (RegisterHotKey, what
// Electron's globalShortcut uses), so this reads the keyboard's raw input in the background
// (RIDEV_INPUTSINK), as voice-chat push-to-talk does. Nothing is sent to the game, and only these two
// combinations leave this process: one line, "P" or "O", on stdout ("ready" once it listens).
// It quits when LeagueParça closes its stdin (the match ended, or the app closed or crashed).
// Built by scripts/build.mjs with the C# 5 compiler that ships with Windows (.NET Framework 4).
using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

static class ParcaKeys
{
    [STAThread]
    static int Main()
    {
        var keys = new KeyWindow();
        if (!keys.Listen()) return 1;
        var parent = new Thread(delegate () { Console.In.ReadToEnd(); Environment.Exit(0); });
        parent.IsBackground = true;
        parent.Start();
        KeyWindow.Report("ready");
        Application.Run();
        return 0;
    }
}

sealed class KeyWindow : NativeWindow
{
    const int WM_INPUT = 0x00FF;
    const uint RID_INPUT = 0x10000003;
    const int RIM_TYPEKEYBOARD = 1;
    const int RIDEV_INPUTSINK = 0x00000100;
    const int RI_KEY_BREAK = 1;
    const int VK_SHIFT = 0x10, VK_CONTROL = 0x11, VK_MENU = 0x12, VK_LWIN = 0x5B, VK_RWIN = 0x5C;

    [StructLayout(LayoutKind.Sequential)]
    struct RawInputDevice { public ushort UsagePage; public ushort Usage; public int Flags; public IntPtr Target; }

    [StructLayout(LayoutKind.Sequential)]
    struct RawInputHeader { public int Type; public int Size; public IntPtr Device; public IntPtr WParam; }

    [StructLayout(LayoutKind.Sequential)]
    struct RawKeyboard { public ushort MakeCode; public ushort Flags; public ushort Reserved; public ushort VKey; public uint Message; public uint ExtraInformation; }

    [StructLayout(LayoutKind.Sequential)]
    struct RawInput { public RawInputHeader Header; public RawKeyboard Keyboard; }

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool RegisterRawInputDevices(RawInputDevice[] devices, uint count, uint size);

    [DllImport("user32.dll")]
    static extern uint GetRawInputData(IntPtr rawInput, uint command, out RawInput data, ref uint size, uint headerSize);

    [DllImport("user32.dll")]
    static extern short GetAsyncKeyState(int key);

    // A held key repeats: each press reports once.
    readonly bool[] held = new bool[256];

    public bool Listen()
    {
        CreateHandle(new CreateParams());
        var keyboard = new RawInputDevice { UsagePage = 0x01, Usage = 0x06, Flags = RIDEV_INPUTSINK, Target = Handle };
        return RegisterRawInputDevices(new[] { keyboard }, 1, (uint)Marshal.SizeOf(typeof(RawInputDevice)));
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_INPUT) Read(m.LParam);
        base.WndProc(ref m);
    }

    void Read(IntPtr handle)
    {
        RawInput input;
        uint size = (uint)Marshal.SizeOf(typeof(RawInput));
        if (GetRawInputData(handle, RID_INPUT, out input, ref size, (uint)Marshal.SizeOf(typeof(RawInputHeader))) == uint.MaxValue) return;
        if (input.Header.Type != RIM_TYPEKEYBOARD) return;
        int key = input.Keyboard.VKey;
        if (key != 'P' && key != 'O') return;
        bool down = (input.Keyboard.Flags & RI_KEY_BREAK) == 0;
        if (down && !held[key] && Combination()) Report(((char)key).ToString());
        held[key] = down;
    }

    // Exactly Ctrl+Alt, like the shortcuts shown in the app (AltGr too: Windows reports it as Ctrl+Alt).
    static bool Combination()
    {
        return Down(VK_CONTROL) && Down(VK_MENU) && !Down(VK_SHIFT) && !Down(VK_LWIN) && !Down(VK_RWIN);
    }

    static bool Down(int key)
    {
        return (GetAsyncKeyState(key) & 0x8000) != 0;
    }

    public static void Report(string line)
    {
        Console.Out.WriteLine(line);
        Console.Out.Flush();
    }
}
