// Legibility gate at 360x800: every visible text is >= 11 px, and no HUD element sits
// within 6 px of a touch control. Fails (exit 1) on either. Runs in headless Chrome at
// the real phone viewport, with the game actually playing so the HUD is live.
process.env.CDP_PORT='9998';
const {spawn}=require('child_process');
const {connect, chromePath}=require('./cdp');
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
(async()=>{
  const chrome=spawn(chromePath(),['--headless=new','--allow-file-access-from-files','--remote-debugging-port=9998','--user-data-dir=/tmp/chr-leg','--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--use-gl=angle','--window-size=360,800','--hide-scrollbars','--mute-audio','about:blank'],{stdio:['ignore','pipe','pipe']});
  for(let i=0;i<80;i++){try{const r=await fetch('http://127.0.0.1:9998/json/version');if(r.ok)break;}catch(e){}await sleep(250);}
  const c=await connect();
  await c.send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:2,mobile:true});
  await c.send('Page.navigate',{url:'file://'+require('path').resolve(__dirname,'..','index.html')+'?cb='+Date.now()});
  await sleep(4500);
  // put the game into play so the HUD and the touch controls are both live
  await c.eval("(function(){try{localStorage.clear();}catch(e){}; if(window.__TEST&&__TEST.auto)__TEST.auto(true); var b=document.getElementById('btnPlay'); if(b)b.click(); return 1;})()");
  await sleep(2200);
  const res=await c.eval(`(function(){
    var MINFS=11, MINGAP=6;
    function vis(e){
      var s=getComputedStyle(e);
      if(s.display==='none'||s.visibility==='hidden'||parseFloat(s.opacity)<0.05)return false;
      var p=e.parentElement;
      while(p&&p!==document.body){var ps=getComputedStyle(p);
        if(ps.display==='none'||ps.visibility==='hidden'||parseFloat(ps.opacity)<0.05)return false;p=p.parentElement;}
      var b=e.getBoundingClientRect();return b.width>=1&&b.height>=1;
    }
    function box(e){var b=e.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom};}
    function gap(a,b){
      var dx=Math.max(0,Math.max(a.l-b.r,b.l-a.r));
      var dy=Math.max(0,Math.max(a.t-b.b,b.t-a.b));
      return Math.sqrt(dx*dx+dy*dy);
    }
    var small=[],near=[],texts=0;
    var all=document.querySelectorAll('body *');
    for(var i=0;i<all.length;i++){
      var e=all[i]; if(!vis(e))continue;
      var txt=''; for(var k=0;k<e.childNodes.length;k++){var n=e.childNodes[k];if(n.nodeType===3)txt+=n.nodeValue;}
      txt=txt.replace(/\\s+/g,' ').trim(); if(!txt)continue;
      texts++;
      var fs=parseFloat(getComputedStyle(e).fontSize);
      if(fs<MINFS)small.push({t:txt.slice(0,30),fs:fs,id:e.id||e.className});
    }
    var hud=document.querySelectorAll('#hud *, #hint');
    // a touch control is an actual control: a full-screen touch-capture layer is not, and
    // counting it would make every HUD element "within 6 px of a control"
    var ctrls=[].slice.call(document.querySelectorAll('#ctrls button, #ctrls .ctl, button, [role=button]')).filter(vis).filter(function(e){
      var b=e.getBoundingClientRect();
      return b.width<window.innerWidth*0.6&&b.height<window.innerHeight*0.6;
    });
    for(var h=0;h<hud.length;h++){
      var he=hud[h]; if(!vis(he))continue;
      var ht=''; for(var q=0;q<he.childNodes.length;q++){if(he.childNodes[q].nodeType===3)ht+=he.childNodes[q].nodeValue;}
      ht=ht.replace(/\\s+/g,' ').trim(); if(!ht)continue;
      var hb=box(he);
      for(var k2=0;k2<ctrls.length;k2++){
        var d=gap(hb,box(ctrls[k2]));
        if(d<MINGAP)near.push({t:ht.slice(0,24),id:he.id||he.className,gap:Math.round(d*10)/10});
      }
    }
    return {texts:texts,small:small,near:near,ctrls:ctrls.length,
      vw:window.innerWidth,vh:window.innerHeight};
  })()`);
  console.log('viewport',res.vw+'x'+res.vh,'texts',res.texts,'touch controls',res.ctrls);
  console.log('under',11,'px:',res.small.length,JSON.stringify(res.small.slice(0,8)));
  console.log('within',6,'px of a control:',res.near.length,JSON.stringify(res.near.slice(0,8)));
  const bad=res.small.length+res.near.length;
  console.log(bad?'LEGIBLE360 FAIL '+bad:'LEGIBLE360 PASS');
  try{chrome.kill();}catch(e){}
  process.exit(bad?1:0);
})().catch(e=>{console.log('LEGIBLE360 ERROR',e&&e.message);process.exit(1);});
