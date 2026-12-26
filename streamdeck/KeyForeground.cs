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
        if(h==IntPtr.Zero)return "empty";
        if(h==GetShellWindow() || h==GetDesktopWindow())return "desktop";
        if(IsIconic(h) ||
           !IsWindowVisible(h) || GetClassName(h,name,256)==0 ||
           GetWindowThreadProcessId(h,out pid)==0 || pid==0) return "invalid";
        switch(name.ToString()){
            case "Progman": case "WorkerW": case "Shell_TrayWnd": case "Shell_SecondaryTrayWnd": return "shell";
        }
        var process=System.Diagnostics.Process.GetProcessById((int)pid);
        using(process){
            var app=process.ProcessName.ToLowerInvariant();
            if(app.StartsWith("discord") || app=="streamdeck" || app=="shellexperiencehost" ||
               app=="startmenuexperiencehost" || app=="searchhost") return "excluded";
        }
        return h==GetForegroundWindow() ? ((uint)h.ToInt64()).ToString()+" "+pid : "changed";
    }
    static void Main(){
        Console.WriteLine(WindowsIdentity.GetCurrent().User.Value);
        while(Console.ReadLine()!=null){
            try {Console.WriteLine(Snapshot());} catch(Exception ex){Console.WriteLine(ex.GetType().Name);}
        }
    }
}
