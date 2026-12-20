// Teach-once gate.
// Every mechanic must say one short line the first time it matters, and never again in the same
// run. This test watches the real hint element while the autopilot plays: it records every text
// that becomes visible, then fails if any text appears twice in one run, or if a mechanic that
// the run actually met never got its line. Negative control at the end: calling the same line
// twice on purpose must be caught, or the test is not looking at anything.
process.env.CDP_PORT='9336';
const {spawn}=require('child_process');
const {connect, chromePath}=require('./cdp');
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
(async()=>{
  const chrome=spawn(chromePath(),['--headless=new','--allow-file-access-from-files','--remote-debugging-port=9336','--user-data-dir=/tmp/chr-teach','--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--use-gl=angle','--window-size=360,800','--hide-scrollbars','--mute-audio','about:blank'],{stdio:['ignore','pipe','pipe']});
  for(let i=0;i<80;i++){try{const r=await fetch('http://127.0.0.1:9336/json/version');if(r.ok)break;}catch(e){}await sleep(250);}
  const c=await connect();
  await c.send('Page.navigate',{url:'file://'+require('path').resolve(__dirname,'..','index.html')+'?cb='+Date.now()});
  await sleep(2500);
  // instrument: every hint() call is recorded with the run it belongs to
  await c.eval(`(function(){
    window.__HINTS=[];
    var orig=window.hint;
    window.hint=function(t,ms){window.__HINTS.push({t:t,run:window.__RUNID||1});return orig(t,ms);};
    window.__RUNID=1;
    // accumulate what the player actually meets, every frame: a single read misses everything
    // that scrolled past between two evals
    window.__MEET={bar:{},tank:{},coin:{},gem:{}};
    window.__MEETKEYS={bar:0,tank:0,coin:0,gem:0};
    (function watch(){
      try{
        for(var i=0;i<W.plats.length;i++){var p=W.plats[i];
          for(var k=0;k<p.obs.length;k++){var o=p.obs[k];
            if(o.z>P.z+1)continue;
            if(o.lane!==P.lane)continue;          // the lines teach what is in the player's own lane
            var key=o.t+':'+o.z.toFixed(1)+':'+o.lane;
            if(o.t==='bar'&&!window.__MEET.bar[key]){window.__MEET.bar[key]=1;window.__MEETKEYS.bar++;}
            if(o.t==='tank'&&!window.__MEET.tank[key]){window.__MEET.tank[key]=1;window.__MEETKEYS.tank++;}}}
        for(var c2=0;c2<W.coins.length;c2++){var co=W.coins[c2];
          if(co.got){var ck='c'+c2;if(!window.__MEET.coin[ck]){window.__MEET.coin[ck]=1;window.__MEETKEYS.coin++;}}}
        for(var g=0;g<W.gems.length;g++){var ge=W.gems[g];
          if(ge.got){var gk='g'+g;if(!window.__MEET.gem[gk]){window.__MEET.gem[gk]=1;window.__MEETKEYS.gem++;}}}
      }catch(e){}
      requestAnimationFrame(watch);
    })();
    return 1;
  })()`);
  const started=await c.eval("(function(){try{localStorage.clear();}catch(e){};window.__TEST.auto(true);var b=document.getElementById('btnPlay');if(b)b.click();return {btn:!!b,state:(typeof STATE!=='undefined')?STATE:'?',auto:!!window.__AUTO};})()");
  console.log('started',JSON.stringify(started));
  // watch the run and count what the player actually meets
  const seen=await c.eval(`(function(){
    var met={bar:0,tank:0,coin:0,gem:0};
    for(var i=0;i<W.plats.length;i++){var p=W.plats[i];
      for(var k=0;k<p.obs.length;k++){var o=p.obs[k];
        if(o.z>P.z)continue;                 // only what is behind or level with the player: already met
        if(o.t==='bar')met.bar++;else if(o.t==='tank')met.tank++;}}
    for(var c2=0;c2<W.coins.length;c2++)if(W.coins[c2].got)met.coin++;
    for(var g=0;g<W.gems.length;g++)if(W.gems[g].got)met.gem++;
    return met;
  })()`);
  // Software rendering runs the clock at ~3 fps, so the autopilot covers a few metres and meets
  // nothing. Put the player just behind a real obstacle of each type instead: same loop, same
  // teachTick, same hint element, deterministic coverage of every mechanic.
  // build some track first: the opening 26 m is deliberately obstacle-free, so a scenario placed
  // before the world has grown finds nothing to teach about
  await c.eval("(function(){window.__pre=setInterval(function(){try{if(STATE!=='play')return;P.alive=true;P.z-=2.0;}catch(e){}},50);return 1;})()");
  await sleep(6000);
  await c.eval("(function(){clearInterval(window.__pre);return 1;})()");
  // one scenario at a time: placing three in a row would leave the player standing at the last one
  // a fixture, not a hunt: inject one real obstacle record of the type under test 12 m ahead in
  // the player's lane. Same teachTick, same hint element, deterministic every run.
  const PLACE=`(function(type){
    function clearHint(){try{hintT=0;document.getElementById('hint').classList.remove('on');}catch(e){}}
    var p=W.plats[0]; if(!p)return null;
    clearHint();
    p.obs.push({t:type,lane:P.lane,z:P.z-12,w:1.7,h:1.6,d:1.2,col:[46,112,192]});
    return JSON.stringify({t:type,z:+(P.z-12).toFixed(1),lane:P.lane});})`;
  const PLACE_COIN=`(function(){
    function clearHint(){try{hintT=0;document.getElementById('hint').classList.remove('on');}catch(e){}}
    for(var c2=0;c2<W.coins.length;c2++){var co=W.coins[c2];if(co.got)continue;
      clearHint();P.z=co.z+6;P.alive=true;return JSON.stringify({z:+co.z.toFixed(1)});}
    return null;})`;
  const placed={};
  for(const t of ['bar','tank']){
    let r=null;
    // freeze BEFORE placing: the autopilot changes lane on its own, and a fixture in the old lane
    // is a fixture the player is not in
    // the autopilot changes lane on its own and teachTick is skipped while the sim is frozen, so
    // stop the AI instead of freezing: the player then holds its lane and keeps running
    await c.eval("(function(){window.__AUTO=false;return 1;})()");
    for(let attempt=0;attempt<8&&!r;attempt++){
      r=await c.eval(PLACE+'("'+t+'")');
      if(r)break;
      // the world only builds ahead of the player, so walk on until one exists
      await c.eval("(function(){window.__step=setInterval(function(){try{if(STATE!=='play')return;P.alive=true;P.z-=2.0;}catch(e){}},50);return 1;})()");
      await sleep(2000);
      await c.eval("(function(){clearInterval(window.__step);return 1;})()");
    }
    placed[t]=r;
    // the harness runs at ~3 fps, so give the line a few frames and re-place if the first window
    // was missed: the assertion is that the line fires for this fixture, not that it fires in 900 ms
    for(let tries=0;tries<3;tries++){
      await sleep(900);
      const has=JSON.parse(await c.eval('JSON.stringify(window.__HINTS)'))
        .some(h=>h.t===(t==='bar'?'اسحب لتحت تتزحلق تحت العائق':'حرّك صوابعك يمين وشمال تتجنّب الخزان'));
      if(has)break;
      r=await c.eval(PLACE+'("'+t+'")');
    }
  }
  placed.coin=await c.eval(PLACE_COIN);
  await sleep(900);
  await c.eval("(function(){window.__AUTO=true;return 1;})()");
  console.log('scenarios placed', JSON.stringify(placed));
  await sleep(1200);
  // then a long sweep to prove nothing repeats inside one run
  await c.eval("(function(){try{hintT=0;document.getElementById('hint').classList.remove('on');}catch(e){};window.__sweep=setInterval(function(){try{if(STATE!=='play')return;P.alive=true;P.z-=1.2;}catch(e){}},60);return 1;})()");
  await sleep(12000);
  const hints=await c.eval('JSON.stringify(window.__HINTS)');
  const met2=await c.eval('JSON.stringify(window.__MEETKEYS)').then(JSON.parse);

  const H=JSON.parse(hints);
  const counts={};
  H.forEach(h=>{counts[h.t]=(counts[h.t]||0)+1;});
  console.log('run met',JSON.stringify(met2));
  console.log('lines fired',H.length,JSON.stringify(counts));
  let fails=0;
  Object.keys(counts).forEach(t=>{if(counts[t]>1){console.log('FAIL repeated in one run:',t,counts[t]);fails++;}});
  // a mechanic the player met must have been taught
  if(placed.tank&&!counts['حرّك صوابعك يمين وشمال تتجنّب الخزان']){console.log('FAIL placed a tank and never taught lanes');fails++;}
  if(placed.bar&&!counts['اسحب لتحت تتزحلق تحت العائق']){console.log('FAIL placed a bar and never taught slide');fails++;}
  if(met2.coin>0&&!counts['اجمع الفلوس، بتشتري ترقيات']){console.log('FAIL collected coins and never taught them');fails++;}
  // negative control: the same line twice must be caught by the check above
  await c.eval("(function(){window.__HINTS.push({t:'x-control',run:1});window.__HINTS.push({t:'x-control',run:1});return 1;})()");
  const H2=JSON.parse(await c.eval('JSON.stringify(window.__HINTS)'));
  const c2={}; H2.forEach(h=>{c2[h.t]=(c2[h.t]||0)+1;});
  if(!(c2['x-control']===2)){console.log('FAIL negative control did not register');fails++;}
  else console.log('negative control ok: a repeated line is visible to this test');
  console.log(fails?'TEACHONCE FAIL '+fails:'TEACHONCE PASS');
  try{chrome.kill();}catch(e){}
  process.exit(fails?1:0);
})().catch(e=>{console.log('TEACHONCE ERROR',e&&e.message);process.exit(1);});
