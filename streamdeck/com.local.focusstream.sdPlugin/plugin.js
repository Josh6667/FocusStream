const net=require("node:net");
const {spawn}=require("node:child_process");
const {createInterface}=require("node:readline");
const path=require("node:path");
const states={
    offline:["OFFLINE","#9caabe"], disconnected:["NO VOICE","#e8bc6a"],
    idle:["READY","#49dcc6"],starting:["STARTING","#e8bc6a"],
    live:["LIVE","#ff495f"],stopping:["STOPPING","#e8bc6a"],
    error:["ERROR","#ff9466"],blocked:["NO APP","#ff9466"]
};
function icon(state,screen=false){
    const [label,color]=states[state];
    const symbol=screen?'<text x="72" y="57" text-anchor="middle" font-family="Arial" font-size="18" font-weight="bold">SCREEN</text>':state==="live"?'<rect x="56" y="35" width="32" height="32" rx="5"/>':'<path d="M61 31L94 51L61 71Z"/>';
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144"><rect width="144" height="144" fill="#151b2b"/><g fill="'+color+'"><rect x="23" y="15" width="98" height="72" rx="13" stroke="'+color+'" stroke-width="6" fill="none"/>'+symbol+'<text x="72" y="125" font-family="Arial" font-weight="bold" font-size="21" text-anchor="middle">'+label+'</text></g></svg>';
    return "data:image/svg+xml;base64,"+Buffer.from(svg).toString("base64");
}
function rpc(sid,request){
    return new Promise((resolve,reject)=>{
        const socket=net.connect("\\\\.\\pipe\\DiscordFocusStream-v1-"+sid);
        let line="";
        const timeout=setTimeout(()=>socket.destroy(),2000);
        socket.on("connect",()=>socket.write(JSON.stringify({v:1,...request})+"\n"));
        socket.on("data",chunk=>{
            line+=chunk;
            if(Buffer.byteLength(line)>1024)return socket.destroy();
            if(!line.includes("\n"))return;
            try{
                const r=JSON.parse(line);
                if(r.v===1&&Object.hasOwn(states,r.state)&&!["blocked","offline"].includes(r.state))resolve(r.state);
            }catch{}
            socket.destroy();
        });
        socket.on("error",reject).on("close",()=>{clearTimeout(timeout);reject(Error("Unavailable"))});
    });
}
async function press(snapshot,call,displayed='idle',screen=false){
    const at=Date.now();
    const target=screen?null:snapshot();
    const state=await call({op:"status"});
    if(state!==displayed)return state;
    if(state==="live")return call({op:"stop"});
    if(state!=="idle")return state;
    if(screen)return Date.now()-at<=1500?call({op:"screen",at}):"error";
    const window=await target;
    if(!window||Date.now()-at>1500)return "blocked";
    return call({op:"start",...window,at});
}
function main(){
    const arg=k=>process.argv[process.argv.indexOf("-"+k)+1];
    const ws=new WebSocket("ws://127.0.0.1:"+Number(arg("port")));
    const keys=new Set(),screens=new Set();
    let sid,read,busy=false,polling=false,epoch=0,hold=0,state="offline";
    const child=spawn(path.join(__dirname,"KeyForeground.exe"),[],{windowsHide:true});
    const lines=createInterface({input:child.stdout});
    lines.on("line",line=>{
        if(!sid&&/^S-1-[0-9-]+$/.test(line)){sid=line;return}
        if(read) console.info("FocusStream foreground:",line==="-"?"excluded":/^\d+ \d+$/.test(line)?"eligible":/^[a-zA-Z]+$/.test(line)?line:"malformed");
        const match=/^(\d+) (\d+)$/.exec(line);
        read?.(match?{hwnd:match[1],pid:Number(match[2])}:null);
        read=null;
    });
    child.stdin.on("error",()=>child.kill());
    child.on("error",()=>{sid=null}).on("exit",()=>{sid=null;read?.(null)});
    function snapshot(){
        return new Promise(resolve=>{
            if(!sid||read)return resolve(null);
            const timeout=setTimeout(()=>{resolve(null);child.kill()},500);
            read=value=>{clearTimeout(timeout);resolve(value)};
            child.stdin.write("read\n");
        });
    }
    let pendingStatus;
    function call(req){
        if(!sid)return Promise.resolve("offline");
        if(req.op!=="status")return rpc(sid,req);
        return pendingStatus??=rpc(sid,req).finally(()=>{pendingStatus=null});
    }
    const send=obj=>{if(ws.readyState===1)ws.send(JSON.stringify(obj))};
    const draw=context=>send({event:"setImage",context,payload:{image:icon(state,screens.has(context)),target:0}});
    function show(next){if(state!==next){state=next;keys.forEach(draw)}}
    ws.onopen=()=>send({event:arg("registerEvent"),uuid:arg("pluginUUID")});
    ws.onclose=()=>{child.kill();process.exit()};
    ws.onerror=()=>ws.close();
    ws.onmessage=async e=>{
        const {event,context,action}=JSON.parse(e.data);
        if(event==="willAppear"){keys.add(context);if(action==="com.local.focusstream.screen")screens.add(context);else screens.delete(context);draw(context)}
        if(event==="willDisappear"){keys.delete(context);screens.delete(context)}
        if(event!=="keyDown"||!keys.has(context)||busy||Date.now()<hold)return;
        busy=true;epoch++;const began=Date.now();
        try{
            // A busy broker rejects concurrent clients. Never queue or replay a press.
            const next=await press(snapshot,call,state,screens.has(context));
            console.info("FocusStream key",next,Date.now()-began,"ms");
            show(next);
            if(["error","blocked","offline"].includes(next))send({event:"showAlert",context});
        }catch{show("offline");send({event:"showAlert",context})}
        finally{hold=Date.now()+(["blocked","error"].includes(state)?1800:500);busy=false}
    };
    setInterval(async()=>{
        if(!keys.size||busy||polling||Date.now()<hold)return;
        polling=true;
        const seq=epoch;
        const next=await call({op:"status"}).catch(()=>"offline");
        if(seq===epoch)show(next);
        polling=false;
    },1000);
}
module.exports={press,rpc,icon};
if(require.main===module)main();
