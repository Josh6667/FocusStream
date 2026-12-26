const assert=require('node:assert/strict');
const net=require('node:net'),vm=require('node:vm');
const {PassThrough}=require('node:stream');
const {EventEmitter,once}=require('node:events');
const {execFileSync}=require('node:child_process');
const {WebSocketServer}=require('ws');
const {setTimeout:delay}=require('node:timers/promises');
const file='com.local.focusstream.sdPlugin/plugin.js';
const code=execFileSync('tar.exe',['-xOf','release/com.local.focusstream.streamDeckPlugin',file],{encoding:'utf8'});
assert.equal(code,require('node:fs').readFileSync(__dirname+'/'+file,'utf8'));
const pipe='\\\\.\\pipe\\FocusTest-'+process.pid;
let state='idle',timer,closed=false;
const commands=[];
const broker=net.createServer(s=>{
 s.on('error',()=>{});
 s.once('data',data=>{
    const r=JSON.parse(data);
    assert.equal(r.v,1);
    if(r.op!=='status')commands.push(r.op);
    if(r.op==='start'){
        assert.equal(r.hwnd,'1234');
        assert.equal(r.pid,456);
        assert(Date.now()-r.at<1500);
        state='starting';
    }
    if(r.op==='screen'){assert.deepEqual(Object.keys(r).sort(),['at','op','v']);state='starting'}
    if(r.op==='stop')state='stopping';
    s.end(JSON.stringify({v:1,state})+'\n');
 });
});
const host=new WebSocketServer({host:'127.0.0.1',port:0});
const fakeChild=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),kill(){}});
fakeChild.stdin.on('data',()=>fakeChild.stdout.write('1234 456\n'));
fakeChild.stdout.write('S-1-5-999\n');
const mod={exports:{}};
const imports={
 'node:net':{connect:()=>net.connect(pipe)},
 'node:child_process':{spawn:()=>fakeChild},
 'node:readline':require('node:readline'),'node:path':require('node:path')
};
const load=Object.assign(k=>imports[k],{main:mod});
async function test(){
 await Promise.all([once(host,'listening'),once(broker.listen(pipe),'listening')]);
 const connected=once(host,'connection');
 vm.runInNewContext(code,{module:mod,require:load,WebSocket,Buffer,__dirname,setTimeout,clearTimeout,
    setInterval:(fn,ms)=>timer=setInterval(fn,ms),process:{
       argv:['node',file,'-port',host.address().port,'-registerEvent','registerPlugin','-pluginUUID','test-id'],
       exit:()=>{closed=true}
    }});
 const [ws]=await connected;
 const images={},send=(event,context='one')=>ws.send(JSON.stringify({event,context,action:context==="two"?"com.local.focusstream.screen":"com.local.focusstream.toggle"}));
 ws.on('message',data=>{
    const r=JSON.parse(data);
    if(r.event==='registerPlugin'){
        assert.equal(r.uuid,'test-id');
        send('willAppear');send('willAppear','two');
    }
    if(r.event==='setImage')images[r.context]=r.payload.image;
 });
 async function expect(key){
    const image=mod.exports.icon(key);
    for(let i=0;i<150;i++){
        if(images.one===image&&images.two===mod.exports.icon(key,true))return;
        await delay(20);
    }
    throw Error('Missing '+key);
 }
 await expect('idle');
 send('keyDown');send('keyDown');
 await expect('starting');
 state='live';await expect('live');
 send('keyDown','two');await expect('stopping');
 state='idle';await expect('idle');
 send('keyDown','two');await expect('starting');
 state='disconnected';await expect('disconnected');
 broker.close();await expect('offline');
 assert.deepEqual(commands,['start','stop','screen']);
 ws.close();await delay(150);assert(closed);
 console.log('Packaged JS passed simulated host test: registration, two keys, double press, start/stop, no voice, pipe loss and shutdown.');
}
test().finally(()=>{clearInterval(timer);for(const ws of host.clients)ws.terminate();host.close();if(broker.listening)broker.close()});
