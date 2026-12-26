const {spawn}=require('node:child_process'),assert=require('node:assert/strict'),{once}=require('node:events');
async function check(a,b,expected){
 const p=spawn('Vencord/dist/FocusKeys.exe',[a,b],{windowsHide:true});
 const exit=once(p,'exit');
 try {
  const [data]=await once(p.stdout,'data');
  console.log(a,b,data.toString().trim());
  assert.equal(data.toString().trim(),expected);
 } finally {p.stdin.end();await exit}
}
(async()=>{
 await check('F15','F16','keys 1 1');
 await check('F15','F15','keys 1 0');
 await check('off','F15','keys 0 1');
 await check('F12','F25','keys 0 0');
 await check('Ctrl+Alt+W','Ctrl+Alt+S','keys 1 1');
})();
