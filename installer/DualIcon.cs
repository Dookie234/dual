// DualIcon.exe <ico> <title> <serverPid>
// Edge gives --app windows a 16 px icon that the taskbar stretches (pixelated).
// This tiny helper gives Dual's window the sharp icon from dual.ico instead,
// and re-applies it if Edge resets it. It exits when the Dual server exits.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class DualIcon
{
    delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadImage(IntPtr hinst, string name, uint type, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern int GetDpiForSystem();

    const uint WM_SETICON = 0x80, WM_GETICON = 0x7F, IMAGE_ICON = 1, LR_LOADFROMFILE = 0x10;
    static readonly IntPtr ICON_SMALL = IntPtr.Zero, ICON_BIG = new IntPtr(1);

    static int Main(string[] args)
    {
        if (args.Length < 3) return 2;
        string ico = args[0], title = args[1];
        int serverPid; int.TryParse(args[2], out serverPid);
        int dpi = 96; try { dpi = GetDpiForSystem(); } catch { }
        int big = 24 * dpi / 96, small = 16 * dpi / 96; // taskbar button size / title-bar size
        IntPtr hBig = LoadImage(IntPtr.Zero, ico, IMAGE_ICON, big, big, LR_LOADFROMFILE);
        IntPtr hSmall = LoadImage(IntPtr.Zero, ico, IMAGE_ICON, small, small, LR_LOADFROMFILE);
        if (hBig == IntPtr.Zero) return 1;

        while (true)
        {
            if (serverPid > 0) { try { if (Process.GetProcessById(serverPid).HasExited) return 0; } catch { return 0; } }
            EnumWindows((h, l) =>
            {
                if (!IsWindowVisible(h)) return true;
                var cls = new StringBuilder(64); GetClassName(h, cls, 64);
                if (cls.ToString() != "Chrome_WidgetWin_1") return true;
                var t = new StringBuilder(256); GetWindowText(h, t, 256);
                if (t.ToString() != title) return true;
                uint pid; GetWindowThreadProcessId(h, out pid);
                string name = ""; try { name = Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant(); } catch { }
                if (name != "msedge" && name != "chrome") return true;
                if (SendMessage(h, WM_GETICON, ICON_BIG, IntPtr.Zero) != hBig)
                {
                    SendMessage(h, WM_SETICON, ICON_BIG, hBig);
                    if (hSmall != IntPtr.Zero) SendMessage(h, WM_SETICON, ICON_SMALL, hSmall);
                }
                return true;
            }, IntPtr.Zero);
            Thread.Sleep(1500);
        }
    }
}
