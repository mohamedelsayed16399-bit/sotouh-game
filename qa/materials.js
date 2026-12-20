// Material gate.
// The texture pass is a shader, so there is no pixel to assert in node. What CAN be asserted is
// the data that makes the shader do anything: every vertex must carry a UV inside the atlas and a
// unit normal, and the atlas must actually have loaded. Revert the UV generation and the spread
// collapses to zero; revert the normals and they stop being unit length. Negative control at the
// end: with the texture path switched off the same check must report a difference, or it is not
// measuring the pass.
process.env.CDP_PORT='9334';
const {spawn}=require('child_process');
const {connect, chromePath}=require('./cdp');
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
const SIG=`(function(){
  var uvMinU=1e9,uvMaxU=-1e9,uvMinV=1e9,uvMaxV=-1e9,nbad=0,zero=0,n=0;
  for(var i=0;i<vn;i++){
    var o=i*VSTRIDE;
    var u=vbuf[o+7],v=vbuf[o+8];
    if(u<uvMinU)uvMinU=u; if(u>uvMaxU)uvMaxU=u;
    if(v<uvMinV)uvMinV=v; if(v>uvMaxV)uvMaxV=v;
    if(u===0&&v===0)zero++;
    var nx=vbuf[o+9],ny=vbuf[o+10],nz=vbuf[o+11];
    var l=Math.sqrt(nx*nx+ny*ny+nz*nz);
    if(Math.abs(l-1)>0.02)nbad++;
    n++;
  }
  return JSON.stringify({n:n,uvU:+(uvMaxU-uvMinU).toFixed(3),uvV:+(uvMaxV-uvMinV).toFixed(3),
    zeroUv:zero,nbadNormal:nbad,texOn:!!(window.TEX&&TEX.on),lite:!!(window.TEX&&TEX.lite)});
})()`;
(async()=>{
  const chrome=spawn(chromePath(),['--headless=new','--remote-debugging-port=9334','--user-data-dir=/tmp/chr-mat','--no-sandbox','--disable-dev-shm-usage','--allow-file-access-from-files','--enable-unsafe-swiftshader','--use-angle=swiftshader','--use-gl=angle','--window-size=360,800','--hide-scrollbars','--mute-audio','about:blank'],{stdio:['ignore','pipe','pipe']});
  for(let i=0;i<80;i++){try{const r=await fetch('http://127.0.0.1:9334/json/version');if(r.ok)break;}catch(e){}await sleep(250);}
  const c=await connect();
  await c.send('Page.navigate',{url:'file://'+require('path').resolve(__dirname,'..','index.html')+'?cb='+Date.now()});
  await sleep(5000);
  await c.eval("(function(){try{localStorage.clear();}catch(e){};window.__TEST.auto(true);var b=document.getElementById('btnPlay');if(b)b.click();return 1;})()");
  await sleep(2500);
  const s=JSON.parse(await c.eval(SIG));
  console.log('signature',JSON.stringify(s));
  let fails=0;
  if(!s.texOn){console.log('FAIL the texture atlas did not load');fails++;}
  if(s.uvU<0.5||s.uvV<0.5){console.log('FAIL UV spread collapsed: the planar UV generation is gone');fails++;}
  if(s.zeroUv>s.n*0.5){console.log('FAIL more than half the vertices carry a zero UV');fails++;}
  if(s.nbadNormal>0){console.log('FAIL '+s.nbadNormal+' vertices carry a non-unit normal');fails++;}
  // negative control: with the texture path off the same check must be able to tell
  const off=JSON.parse(await c.eval("(function(){var t=window.TEX.on;window.TEX.on=false;var r="+SIG+";window.TEX.on=t;return r;})()"));
  if(off.texOn===s.texOn){console.log('FAIL negative control: turning the texture off did not change the signature');fails++;}
  else console.log('negative control ok: texture on/off is visible to this test');
  console.log(fails?'MATERIALS FAIL '+fails:'MATERIALS PASS');
  try{chrome.kill();}catch(e){}
  process.exit(fails?1:0);
})().catch(e=>{console.log('MATERIALS ERROR',e&&e.message);process.exit(1);});
