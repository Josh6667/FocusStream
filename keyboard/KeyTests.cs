using System;
using System.Web.Script.Serialization;
class KeyTests {
    static void Main(){
        int count=0;
        var js=new JavaScriptSerializer();
        foreach(bool screen in new[]{false,true})
        foreach(string state in new[]{"idle","live","disconnected","starting","stopping","error"})
        foreach(string target in new[]{"123 456","-"}) {
            int snapshots=0;
            string command=null;
            FocusKeys.Toggle(screen,r=>{
                var m=js.DeserializeObject(js.Serialize(r)) as System.Collections.Generic.Dictionary<string,object>;
                if((string)m["op"]=="status")return state;
                command=(string)m["op"];
                if(command=="screen" && (m.ContainsKey("pid")||m.ContainsKey("hwnd")))throw new Exception();
                if(command=="start" && ((string)m["hwnd"]!="123"||!m["pid"].Equals(456)))throw new Exception();
                return "ok";
            },()=>{snapshots++;return target;});
            string expected=state=="live"?"stop":state!="idle"?null:screen?"screen":target=="-"?null:"start";
            if(command!=expected||snapshots!=(screen?0:1))throw new Exception("Unexpected command");
            count++;
        }
        Console.WriteLine(count+" keyboard cases passed");
    }
}
