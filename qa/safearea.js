/* qa/safearea.js — the safe-area gate.

   Every control the game puts on screen has to sit at least 48 px above the bottom edge and at
   least 32 px in from the left, right and top edges at 360x800, because a thumb reaching for a
   control that close to the edge starts an Android gesture instead of a tap. The list of controls
   is published by the game itself (window.__CTRLS), and a visible button that is not in that list
   also fails: a control added later must not pass by being invisible to the gate.

   Exit codes: 0 clean, 1 a control is inside the safe area (or unregistered),
               2 the game published no registry (nothing was measured, which is not a pass),
               3 --selftest did not catch the control it moved to 12 px (the gate is broken).
   Run: node qa/safearea.js [--selftest]
*/
process.env.CDP_PORT = '9996';
const { spawn } = require('child_process');
const path = require('path');
const { connect, chromePath } = require('./cdp');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const BOTTOM_MIN = 48, SIDE_MIN = 32, MIN_TOUCH = 44;
const SELFTEST = process.argv.includes('--selftest');

const MEASURE = `(function(){
  var BOTTOM=${BOTTOM_MIN}, SIDE=${SIDE_MIN}, TOUCH=${MIN_TOUCH};
  var reg = window.__CTRLS;
  if(!reg || !reg.length) return JSON.stringify({noRegistry:true});
  function vis(e){
    var s=getComputedStyle(e);
    if(s.display==='none'||s.visibility==='hidden'||parseFloat(s.opacity)<0.05) return false;
    for(var p=e.parentElement;p&&p!==document.body;p=p.parentElement){
      var ps=getComputedStyle(p);
      if(ps.display==='none'||ps.visibility==='hidden'||parseFloat(ps.opacity)<0.05) return false;
    }
    var b=e.getBoundingClientRect();
    if(b.width<1||b.height<1) return false;
    return b.right>0&&b.bottom>0&&b.left<window.innerWidth&&b.top<window.innerHeight;
  }
  var rows=[], covered=[], unreg=[];
  for(var i=0;i<reg.length;i++){
    var r=reg[i], els=document.querySelectorAll(r.sel);
    for(var k=0;k<els.length;k++){
      var e=els[k];
      if(!vis(e)) continue;
      var b=e.getBoundingClientRect();
      var row={name:r.name, sel:r.sel, id:e.id||'', idx:k,
        w:Math.round(b.width), h:Math.round(b.height),
        L:Math.round(b.left), R:Math.round(window.innerWidth-b.right),
        T:Math.round(b.top), B:Math.round(window.innerHeight-b.bottom)};
      row.bad=[];
      if(row.B<BOTTOM) row.bad.push('bottom '+row.B);
      if(row.L<SIDE) row.bad.push('left '+row.L);
      if(row.R<SIDE) row.bad.push('right '+row.R);
      if(row.T<SIDE) row.bad.push('top '+row.T);
      row.small=(row.w<TOUCH||row.h<TOUCH);
      rows.push(row);
    }
  }
  var cand=document.querySelectorAll('button,[role=button]');
  for(var j=0;j<cand.length;j++){
    var c=cand[j]; if(!vis(c)) continue;
    var known=false;
    for(var m=0;m<reg.length;m++){ try{ if(c.matches(reg[m].sel)) {known=true;break;} }catch(e){} }
    if(!known){ var cb=c.getBoundingClientRect();
      unreg.push({id:c.id||'(no id)', cls:(c.className||'').toString().slice(0,20),
        w:Math.round(cb.width), h:Math.round(cb.height)}); }
  }
  return JSON.stringify({rows:rows, unreg:unreg, vw:window.innerWidth, vh:window.innerHeight});
})()`;

(async () => {
  const chrome = spawn(chromePath(), ['--headless=new', '--remote-debugging-port=9996',
    '--user-data-dir=/tmp/chr-safe', '--no-sandbox', '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    '--window-size=360,800', '--hide-scrollbars', '--mute-audio', 'about:blank'],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 80; i++) { try { const r = await fetch('http://127.0.0.1:9996/json/version'); if (r.ok) break; } catch (e) { } await sleep(250); }
  const c = await connect();
  const done = (code, msg) => { if (msg) console.log(msg); try { c.close(); } catch (e) { } chrome.kill(); process.exit(code); };

  await c.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 2, mobile: true });
  await c.send('Page.navigate', { url: 'file://' + path.resolve(__dirname, '..', 'index.html') + '?cb=' + Date.now() });
  await sleep(5000);

  const reg = await c.eval("JSON.stringify(Array.isArray(window.__CTRLS)?window.__CTRLS.length:null)");
  if (reg === 'null') {
    done(2, 'SAFEAREA: FAIL(2) the game published no control registry (window.__CTRLS missing). Nothing was measured, so nothing can be called clean.');
  }
  console.log('registry: ' + reg + ' control selectors');

  await c.eval("(function(){try{localStorage.clear();}catch(e){};return 1;})()");

  // walk the screens the game actually shows, so a control cannot hide behind a hidden screen
  const states = [
    ['menu', "(function(){try{toMenu();}catch(e){};return 1;})()", 800],
    ['shop', "(function(){var b=document.getElementById('btnShop');if(b)b.click();return 1;})()", 800],
    ['menu2', "(function(){var b=document.getElementById('btnBack');if(b)b.click();return 1;})()", 800],
    ['play', "(function(){var b=document.getElementById('btnPlay');if(b)b.click();return 1;})()", 2500],
    ['paused', "(function(){try{pauseGame();}catch(e){};return 1;})()", 900],
    ['over', "(function(){try{showScreen('over');STATE='dead';syncHUD();}catch(e){};return 1;})()", 900],
    ['shop2', "(function(){var b=document.getElementById('btnShop2');if(b)b.click();return 1;})()", 800]
  ];

  let bad = [], unregAll = [], small = [], rowsAll = 0, measured = 0;
  for (const [name, expr, wait] of states) {
    try { await c.eval(expr); } catch (e) { }
    await sleep(wait);
    if (name === 'play' && SELFTEST) {
      await c.eval("(function(){var s=document.createElement('style');s.id='__selftest';s.textContent='#btnJump{left:12px !important}';document.head.appendChild(s);return 1;})()");
      await sleep(120);
    }
    const raw = await c.eval(MEASURE);
    const d = JSON.parse(raw);
    if (d.noRegistry) done(2, 'SAFEAREA: FAIL(2) registry disappeared mid-run.');
    for (const r of d.rows) {
      measured++;
      const tag = name + '/' + r.name + (r.id ? '#' + r.id : '') + (r.sel.indexOf(' i') > 0 ? '[' + r.idx + ']' : '');
      if (r.bad.length) bad.push({ state: name, name: r.name, id: r.id, idx: r.idx, why: r.bad.join(' '), L: r.L, R: r.R, T: r.T, B: r.B, w: r.w, h: r.h });
      if (r.small) small.push({ state: name, name: r.name, w: r.w, h: r.h });
      if (process.env.SAFEAREA_VERBOSE) console.log('   ' + tag + '  ' + r.w + 'x' + r.h + '  L' + r.L + ' R' + r.R + ' T' + r.T + ' B' + r.B + (r.bad.length ? '  <-- ' + r.bad.join(', ') : ''));
    }
    for (const u of d.unreg) unregAll.push({ state: name, ...u });
  }

  if (SELFTEST) {
    const caught = bad.filter(b => b.name === 'btnJump' && b.L === 12);
    if (caught.length) {
      console.log('SELFTEST: the gate caught a control moved to left 12 px  (' + caught[0].why + ')');
      done(0);
    }
    done(3, 'SELFTEST: FAIL(3) a control at left 12 px was NOT caught. The gate cannot be trusted.');
  }

  console.log('measured ' + measured + ' control placements across 7 screens at 360x800');
  if (bad.length) {
    console.log('SAFEAREA: FAIL(1) ' + bad.length + ' control(s) inside the safe area');
    for (const b of bad) console.log('  ' + b.state + '/' + b.name + (b.id ? '#' + b.id : '') + '  ' + b.w + 'x' + b.h + '  L' + b.L + ' R' + b.R + ' T' + b.T + ' B' + b.B + '   ' + b.why);
  }
  if (unregAll.length) {
    console.log('SAFEAREA: FAIL(1) ' + unregAll.length + ' visible button(s) not in the registry (they would pass unmeasured)');
    for (const u of unregAll) console.log('  ' + u.state + '  ' + u.id + ' "' + u.cls + '"  ' + u.w + 'x' + u.h);
  }
  if (bad.length || unregAll.length) done(1);

  const minB = Math.min(...bad.map(b => b.B).concat([999]));
  if (small.length) {
    console.log('WARN: ' + small.length + ' placement(s) under ' + MIN_TOUCH + 'x' + MIN_TOUCH + ' px (not part of the pass/fail rule):');
    for (const s of small) console.log('  ' + s.state + '/' + s.name + '  ' + s.w + 'x' + s.h);
  }
  console.log('SAFEAREA: PASS  every control is >= ' + BOTTOM_MIN + ' px off the bottom and >= ' + SIDE_MIN + ' px off every other edge');
  done(0);
})().catch(e => { console.error('SAFEAREA: ERROR ' + e.message); process.exit(1); });
