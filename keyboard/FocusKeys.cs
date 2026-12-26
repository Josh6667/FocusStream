using System;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Obj=System.Collections.Generic.Dictionary<string,object>;

class FocusKeys {
    [StructLayout(LayoutKind.Sequential)]
    struct Msg {
        public IntPtr hwnd;
        public uint message;
        public IntPtr wParam,lParam;
        public uint time;
        public int x,y;
        public uint extra;
    }
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hwnd,int id,uint modifiers,uint vk);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hwnd,int id);
    [DllImport("user32.dll")] static extern int GetMessage(out Msg msg,IntPtr hwnd,uint min,uint max);
    static readonly string pipeName="DiscordFocusStream-v1-"+WindowsIdentity.GetCurrent().User.Value;
    static readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=1024,RecursionLimit=4};
    static string Call(object request) {
        using(var pipe=new NamedPipeClientStream(".",pipeName,PipeDirection.InOut,PipeOptions.Asynchronous,TokenImpersonationLevel.Identification)){
            pipe.Connect(150);
            byte[] data=Encoding.UTF8.GetBytes(json.Serialize(request)+"\n");
            pipe.Write(data,0,data.Length);
            byte[] buf=new byte[1024];
            int used=0;
            using(var timeout=new Timer(_=>pipe.Dispose(),null,2100,Timeout.Infinite)){
                while(used<buf.Length) {
                    int n=pipe.Read(buf,used,buf.Length-used);
                    if(n==0)break;
                    used+=n;
                    if(buf[used-1]!=10)continue;
                    var reply=json.Deserialize<Obj>(Encoding.UTF8.GetString(buf,0,used));
                    if(Equals(reply["v"],1))return (string)reply["state"];
                    break;
                }
            }
        }
        throw new IOException();
    }
    public static string Toggle(bool screen,Func<object,string> call,Func<string> snapshot){
        long at=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        string target="-";
        if(!screen)try{target=snapshot();}catch{}
        string state=call(new{v=1,op="status"});
        if(state=="live")return call(new{v=1,op="stop"});
        if(state!="idle"||DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-at>1500)return "blocked";
        if(screen)return call(new{v=1,op="screen",at});
        string[] pair=target.Split(' ');
        uint hwnd,pid;
        if(pair.Length!=2||!uint.TryParse(pair[0],out hwnd)||hwnd==0||!uint.TryParse(pair[1],out pid)||pid==0)return "no-window";
        return call(new{v=1,op="start",hwnd=pair[0],pid,at});
    }
    static bool Bind(int id,string shortcut){
        uint key,mods=0;
        if(shortcut=="Pause")key=0x13;
        else if(shortcut=="ScrollLock")key=0x91;
        else if(shortcut=="Insert")key=0x2D;
        else if(shortcut.StartsWith("F")){
            uint n;
            if(!uint.TryParse(shortcut.Substring(1),out n)||n<1||n>24||n==12||shortcut!="F"+n)return false;
            key=0x70+n-1;
        }else{
            string prefix=shortcut.StartsWith("Ctrl+Shift+")?"Ctrl+Shift+":"Ctrl+Alt+";
            if(!shortcut.StartsWith(prefix)||shortcut.Length!=prefix.Length+1)return false;
            mods=prefix=="Ctrl+Shift+"?6u:3u;
            key=shortcut[prefix.Length];
            if(key<'A'||key>'Z')return false;
        }
        // MOD_NOREPEAT prevents a held key from toggling a second time.
        return RegisterHotKey(IntPtr.Zero,id,mods|0x4000,key);
    }
    static void Main(string[] args){
        if(args.Length!=2)return;
        new Thread(()=>{Console.ReadLine();Environment.Exit(0);}){IsBackground=true}.Start();
        bool window=Bind(1,args[0]),screen=args[0]!=args[1]&&Bind(2,args[1]);
        Console.WriteLine("keys "+(window?"1":"0")+" "+(screen?"1":"0"));
        try{
            Msg msg;
            while(GetMessage(out msg,IntPtr.Zero,0,0)>0){
                if(msg.message!=0x312 || unchecked((uint)Environment.TickCount-msg.time)>250)continue;
                int id=msg.wParam.ToInt32();
                if(!(id==1&&window||id==2&&screen))continue;
                try{Console.WriteLine("result "+Toggle(id==2,Call,Foreground.Snapshot));}
                catch{Console.WriteLine("result unavailable");}
            }
        }finally{
            if(window)UnregisterHotKey(IntPtr.Zero,1);
            if(screen)UnregisterHotKey(IntPtr.Zero,2);
        }
    }
}
