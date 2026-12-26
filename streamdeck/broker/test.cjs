const {spawn,execFileSync}=require('node:child_process');
const fs=require('node:fs'),net=require('node:net'),path=require('node:path');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const {rpc}=require('../com.local.focusstream.sdPlugin/plugin.js');
const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'FocusTest-'));
const source=path.join(temp,'Broker.cs'),exe=path.join(temp,'Broker.exe');
// A separate pipe namespace prevents test commands from reaching an installed plugin.
const token=require('node:crypto').randomUUID()+'-';
const original=fs.readFileSync(path.join(__dirname,'FocusBroker.cs'),'utf8');
const testing=original.replace('DiscordFocusStream-v1-','DiscordFocusStream-v1-'+token);
assert.notEqual(original,testing);
fs.writeFileSync(source,testing);
execFileSync(path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
 ['/nologo','/main:FocusBroker','/r:System.Web.Extensions.dll','/out:'+exe,path.join(__dirname,'../Foreground.cs'),source]);
const sid=token+execFileSync(path.join(__dirname,'../com.local.focusstream.sdPlugin/Foreground.exe'),{input:'',windowsHide:true}).toString().trim();
const pipe='\\\\.\\pipe\\DiscordFocusStream-v1-'+sid;
const child=spawn(exe,[],{windowsHide:true});
child.stderr.pipe(process.stderr);
let ignore=false,received=0,cancelled=0;
require('node:readline').createInterface({input:child.stdout}).on('line',s=>{
 const {id,request,cancel}=JSON.parse(s);
 if(cancel)cancelled++;
 if(!request)return;
 received++;
 if(ignore)return;
 child.stdin.write(JSON.stringify({id:'wrong',response:{v:1,state:'live'}})+'\n');
 child.stdin.write(JSON.stringify({id,response:{v:1,state:request.op==='status'?'idle':'stopping'}})+'\n');
});
async function test(){
 await delay(400);
 for(let i=0;i<50;i++)assert.equal(await rpc(sid,{op:'status'}),'idle');
 for(const at of [Date.now()-5000,Date.now()+5000,Date.now()]){
    assert.equal(await rpc(sid,{op:'start',at,hwnd:'123',pid:2147483647}),'error');
 }
 for(const r of [{op:'start',sourceId:'screen:0:0'},{op:'stop',extra:true},{op:'status',v:2},{op:'x'.repeat(1100)}]){
    await assert.rejects(rpc(sid,r));
    await delay(30);
 }
 assert.equal(received,50);
 assert.equal(await rpc(sid,{op:'stop'}),'stopping');
 ignore=true;
 const client=net.connect(pipe);
 client.on('error',()=>{});
 await once(client,'connect');
 client.write('{"v":1,"op":"status"}\n');
 await delay(100);
 client.destroy();
 await delay(150);
 assert.equal(cancelled,1);
 ignore=false;
 assert.equal(await rpc(sid,{op:'status'}),'idle');
 ignore=true;
 const exit=once(child,'exit');
 await assert.rejects(rpc(sid,{op:'status'}));
 assert.equal((await exit)[0],2);
 console.log('Isolated broker passed status, stale replies, invalid requests, focus rejection, stop, disconnect, recovery and timeout tests.');
}
test().finally(async()=>{
 if(child.exitCode===null){child.kill();await once(child,'exit')}
 for(const file of [source,exe])fs.unlinkSync(file);
 fs.rmdirSync(temp);
});
