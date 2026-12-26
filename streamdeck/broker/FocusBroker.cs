using System;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using System.Security.Principal;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Obj=System.Collections.Generic.Dictionary<string,object>;

class FocusBroker {
    [StructLayout(LayoutKind.Sequential)]
    struct Attributes {public int size;public IntPtr descriptor;public int inherit;}
    [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string s,uint version,out IntPtr result,IntPtr length);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr ptr);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern SafePipeHandle CreateNamedPipe(string name,uint access,uint mode,uint instances,uint output,uint input,uint timeout,ref Attributes attr);
    static NamedPipeServerStream Open(){
        string sid=WindowsIdentity.GetCurrent().User.Value;
        var a=new Attributes{size=Marshal.SizeOf(typeof(Attributes))};
        if(!ConvertStringSecurityDescriptorToSecurityDescriptor("D:P(A;;GA;;;"+sid+")",1,out a.descriptor,IntPtr.Zero))throw new IOException();
        try{
            // OVERLAPPED | FIRST_PIPE_INSTANCE | DUPLEX, REJECT_REMOTE_CLIENTS
            var h=CreateNamedPipe(@"\\.\pipe\DiscordFocusStream-v1-"+sid,0x40080003,8,1,1024,1024,0,ref a);
            if(h.IsInvalid)throw new System.ComponentModel.Win32Exception();
            return new NamedPipeServerStream(PipeDirection.InOut,true,false,h);
        }finally{LocalFree(a.descriptor);}
    }
    static readonly UTF8Encoding utf=new UTF8Encoding(false,true);
    static readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=2048,RecursionLimit=5};
    static readonly object gate=new object();
    static string id;
    static Obj request;
    static TaskCompletionSource<string> result;
    static System.Diagnostics.Stopwatch timer;
    static bool Valid(){
        long age=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-(long)request["at"];
        return age>=0 && age<=1500 && (Equals(request["op"],"screen") || Foreground.Snapshot()==request["hwnd"]+" "+request["pid"]);
    }
    static string Op(Obj r){
        if(!Equals(r["v"],1))throw new IOException();
        string op=(string)r["op"];
        if(r.Count==2 && (op=="stop"||op=="status"))return op;
        uint h,p;
        if(op=="screen" && r.Count==3 && r["at"] is long)return op;
        if(op!="start"||r.Count!=5||!(r["at"] is long)||!(r["pid"] is int||r["pid"] is long)
        ||!uint.TryParse((string)r["hwnd"],out h)||h==0||h.ToString()!=(string)r["hwnd"]
        ||!uint.TryParse(r["pid"].ToString(),out p)||p==0)throw new IOException();
        return op;
    }
    static void Send(object value){Console.WriteLine(json.Serialize(value));}
    static void Relay(){
        try{
            for(;;){
                string line=Console.ReadLine();
                if(line==null||utf.GetByteCount(line)>2048)break;
                lock(gate){
                    var m=json.Deserialize<Obj>(line);
                    if(id==null||!Equals(m["id"],id)||timer.ElapsedMilliseconds>=1800||result.Task.IsCompleted)continue;
                    if(m.ContainsKey("verify")&&Equals(m["verify"],true)){
                        bool valid=(Equals(request["op"],"start")||Equals(request["op"],"screen"))&&Valid();
                        Send(new{id,valid});
                    }else{
                        Obj response=(Obj)m["response"];
                        if(!Equals(response["v"],1)||!Array.Exists(new[]{"live","idle","starting","stopping","error","disconnected"},s=>Equals(s,response["state"])))break;
                        result.TrySetResult(json.Serialize(response));
                    }
                }
            }
        }catch{}
        Environment.Exit(1);
    }
    static async Task Serve(NamedPipeServerStream pipe){
        var buf=new byte[1024];
        int count=0;
        var clock=System.Diagnostics.Stopwatch.StartNew();
        while(count<buf.Length){
            int n=await pipe.ReadAsync(buf,count,buf.Length-count);
            if(n==0)return;
            count+=n;
            if(buf[count-1]!=10)continue;
            string line=utf.GetString(buf,0,count-1);
            if(line.Contains("\n"))return;
            string reply=null;
            lock(gate){
                request=json.Deserialize<Obj>(line);
                string op=Op(request);
                if((op=="start"||op=="screen")&&!Valid())reply=json.Serialize(new{v=1,state="error",code="FOCUS"});
                else{
                    timer=clock;
                    result=new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
                    id=Guid.NewGuid().ToString("N");
                    Send(new{id,request});
                }
            }
            if(reply==null){
                var closed=pipe.ReadAsync(buf,0,1);
                if(await Task.WhenAny(result.Task,closed)!=result.Task)return;
                reply=await result.Task;
            }
            var bytes=utf.GetBytes(reply+"\n");
            if(bytes.Length<=1024)await pipe.WriteAsync(bytes,0,bytes.Length);
            // Let the reader consume the response before Disconnect discards buffered data.
            pipe.WaitForPipeDrain();
            return;
        }
    }
    static void Main(){
        Console.OutputEncoding=utf;
        new Thread(Relay){IsBackground=true}.Start();
        using(var pipe=Open()){
            for(;;){
                pipe.WaitForConnection();
                try{
                    var job=Task.Run(()=>Serve(pipe));
                    if(!job.Wait(1800)){
                        lock(gate){if(id!=null)Send(new{id,cancel=true});}
                        Environment.Exit(2);
                    }
                }catch(AggregateException){}
                finally{
                    lock(gate){
                        if(id!=null&&!result.Task.IsCompleted)Send(new{id,cancel=true});
                        id=null;
                    }
                    pipe.Disconnect();
                }
            }
        }
    }
}
