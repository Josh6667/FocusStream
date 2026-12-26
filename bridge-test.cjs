const {transformSync}=require("./Vencord/node_modules/esbuild");
const fs=require("fs"),path=require("path"),assert=require("assert/strict");
const {EventEmitter}=require("events");
const {execFileSync}=require("child_process");
const {rpc}=require("./streamdeck/com.local.focusstream.sdPlugin/plugin.js");
const {setTimeout:delay}=require("timers/promises");
const folder=path.resolve("Vencord/dist");
function load(name,imports,extra=""){
 const source=fs.readFileSync("Vencord/src/userplugins/focusStream/"+name+".ts","utf8");
 const {code}=transformSync(source+extra,{loader:"ts",format:"cjs"});
 const module={exports:{}};
 new Function("require","module","__dirname",code)(key=>imports[key]??require(key),module,folder);
 return module.exports;
}
const main=load("native",{});
const frame={url:"https://discord.com/channels/@me"};
const sender=Object.assign(new EventEmitter(),{mainFrame:frame});
const event={sender,senderFrame:frame};
const bridge=Object.fromEntries(Object.keys(main).map(k=>[k,async(...args)=>main[k](event,...args)]));
global.VencordNative={pluginHelpers:{FocusStream:bridge}};
const sid=execFileSync("streamdeck/com.local.focusstream.sdPlugin/Foreground.exe",{windowsHide:true,input:""}).toString().trim();
let stream=null,allowed=true,sources=[],checks=[],calls=[];
const common={
 ApplicationStreamingStore:{getCurrentUserActiveStream:()=>stream},
 ChannelStore:{getChannel:()=>({type:2,guild_id:"g",getGuildId:()=>"g"})},
 UserStore:{getCurrentUser:()=>({id:"user"})},
 VoiceStateStore:{getVoiceStateForUser:()=>({channelId:"vc"})},
 SelectedChannelStore:{getVoiceChannelId:()=>"vc"},
 PermissionsBits:{STREAM:512n},PermissionStore:{can:()=>allowed}
};
const actions={
 start(g,c,o){calls.push({type:"STREAM_START",streamType:"guild",channelId:c,appContext:g,...o})},
 quality(o){calls.push({type:"STREAM_UPDATE_SETTINGS",soundshareEnabled:o.soundshareEnabled,frameRate:o.frameRate,resolution:o.resolution})},
 stop(){if(arguments.length&&arguments[0]===false&&common.ApplicationStreamingStore.getCurrentUserActiveStream())calls.push("stop")}
};
const modules=[actions];
global.window={DiscordNative:{desktopCapture:{async getDesktopCaptureSources({types}){
 assert.deepEqual(types,["window"]);return sources;
}}}};
const store={resolution:1440,fps:30,sound:true,monitor:""};
const renderer=load("index",{
 "@utils/types":{__esModule:true,default:o=>o,OptionType:{}},
 "@api/Settings":{definePluginSettings:()=>({store})},
 "@webpack":{findAll:f=>modules.filter(f)},
 "@webpack/common":common
},"\nexport {handle,status,resolveActions};");
async function test(){
 assert.throws(()=>main.open({...event,senderFrame:{url:frame.url}}));
 modules.push({...actions});
 assert.throws(()=>renderer.resolveActions());modules.pop();
 if(!process.argv.includes("--mock")) {
 renderer.default.start();
 try{
  await delay(400);
  assert.throws(()=>main.next({...event,senderFrame:{}}));
  for(const [s,expected] of [[null,"idle"],["ACTIVE","live"],["PAUSED","live"],["UNKNOWN","error"],["CONNECTING","starting"]]){
   stream=s?{ownerId:"user",channelId:"vc",state:s}:null;
   assert.equal(await rpc(sid,{op:"status"}),expected);
   await delay(30);
  }
  console.log("Real broker, native IPC handlers and simulated Discord state passed");
 }finally{renderer.default.stop()}
 await delay(150);
 assert.equal(sender.listenerCount("destroyed"),0);
 }
 stream=null;
 bridge.sources=async kind=>{assert.equal(kind,store.monitor?"screen":"window");return sources};
 bridge.verify=async()=>checks.shift()===true;
 const start=()=>renderer.handle({id:"test",request:{op:"start",hwnd:"123",pid:12,at:Date.now()}},process.argv.includes("--mock")?0:2);
 for(sources of [[],[{id:"screen:123:0"}],[{id:"window:456"}],[{id:"window:123"},{id:"window:123:0"}]]){
  checks=[true,true];await assert.rejects(start());
 }
 sources=[{id:"window:123:0"}];
 allowed=false;assert.equal(await start(),"error");allowed=true;
 for(checks of [[false],[true,false]])assert.equal(await start(),"error");
 assert(!calls.some(x=>x.type==="STREAM_START"));
 checks=[true,true];assert.equal(await start(),"starting");assert.equal(checks.length,0);
 assert.deepEqual(calls.at(-1),{type:"STREAM_START",streamType:"guild",channelId:"vc",appContext:"g",sourceId:"window:123:0",sound:true});
 stream={ownerId:"user",channelId:"vc",state:"ACTIVE"};
 assert.equal(await renderer.handle({id:"test",request:{op:"stop"}},2),"stopping");
 assert.equal(calls.at(-1),"stop");
 stream=null;
 assert.equal(renderer.status(),"idle");
 const screen=()=>renderer.handle({id:"test",request:{op:"screen",at:Date.now()}},process.argv.includes("--mock")?0:2);
 checks=[true,true]; assert.equal(await screen(),"error");
 store.monitor="chosen";
 for(sources of [[],[{key:"other",id:"screen:0:0"}],[{key:"chosen",id:"window:123:0"}],[{key:"chosen",id:"screen:0:0"},{key:"chosen",id:"screen:1:0"}]]){
  checks=[true,true];assert.equal(await screen(),"error");
 }
 sources=[{key:"chosen",id:"screen:1:0"}];
 checks=[true,true];assert.equal(await screen(),"starting");
 assert.equal(calls.at(-1).sourceId,"screen:1:0");
 assert.equal(calls.at(-2).resolution,1440);
 console.log("Monitor matching and 1440p passed");
 console.log("Window-only selection, focus loss, permissions, ambiguous API, quality and toggle tests passed");
}
test().catch(e=>{console.error(e);process.exitCode=1});
