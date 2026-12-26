using System;
using System.Runtime.InteropServices;
using System.Security.Principal;
class Foreground {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow();
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,System.Text.StringBuilder s,int n);
    public static string Snapshot() {
        var h=GetForegroundWindow();
        uint pid;
        var name=new System.Text.StringBuilder(256);
        if(h==IntPtr.Zero || h==GetShellWindow() || h==GetDesktopWindow() || IsIconic(h) ||
           !IsWindowVisible(h) || GetClassName(h,name,256)==0 ||
           GetWindowThreadProcessId(h,out pid)==0 || pid==0) return "-";
        switch(name.ToString()){
            case "Progman": case "WorkerW": case "Shell_TrayWnd": case "Shell_SecondaryTrayWnd": return "-";
        }
        var process=System.Diagnostics.Process.GetProcessById((int)pid);
        using(process){
            var app=process.ProcessName.ToLowerInvariant();
            if(app.StartsWith("discord") || app=="streamdeck" || app=="shellexperiencehost" ||
               app=="startmenuexperiencehost" || app=="searchhost") return "-";
        }
        return h==GetForegroundWindow() ? ((uint)h.ToInt64()).ToString()+" "+pid : "-";
    }
    static void Main(){
        Console.WriteLine(WindowsIdentity.GetCurrent().User.Value);
        while(Console.ReadLine()!=null){
            try {Console.WriteLine(Snapshot());} catch {Console.WriteLine("-");}
        }
    }
}
