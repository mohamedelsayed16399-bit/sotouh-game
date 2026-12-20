/* qa/fixedstep.js — the time gate.

   The game used to clamp the frame time and feed the clamped value straight to the clock and the
   physics. On a slow device that meant slow motion (measured: game time over real time 0.07 at 6x CPU
   throttle) and, at 20 fps, a 50 ms step in which the runner could pass through a thin roof.

   This gate drives the game's own accumulator with a synthetic clock and checks three things:
     1. a 60 Hz frame advances exactly 1/60 s of game time - 60 frames make 1.000 s;
     2. a 20 Hz frame advances 3/60 s, and 20 such frames still make 1.000 s (real time is kept);
     3. a stalled frame (500 ms) advances at most 4 steps = 66.7 ms and drops the rest, and the runner
        never moves more than one step of travel in a single step.

   Exit 0 clean, 1 a rule is broken, 2 the page did not publish the accumulator (nothing measured).
   Run: node qa/fixedstep.js
*/
process.env.CDP_PORT = '9993';
const { spawn } = require('child_process');
const path = require('path');
const { connect, chromePath } = require('./cdp');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const chrome = spawn(chromePath(), ['--headless=new', '--remote-debugging-port=9993',
    '--user-data-dir=/tmp/chr-fs', '--no-sandbox', '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    '--window-size=360,800', '--hide-scrollbars', '--mute-audio', 'about:blank'],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 80; i++) { try { const r = await fetch('http://127.0.0.1:9993/json/version'); if (r.ok) break; } catch (e) { } await sleep(250); }
  const c = await connect();
  const done = (code, msg) => { if (msg) console.log(msg); try { c.close(); } catch (e) { } chrome.kill(); process.exit(code); };

  await c.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await c.send('Page.navigate', { url: 'file://' + path.resolve(__dirname, '..', 'index.html') + '?cb=' + Date.now() });
  await sleep(5000);
  if (await c.eval('typeof window.__ADVANCE') !== 'function') {
    done(2, 'FIXEDSTEP: FAIL(2) the page published no accumulator hook (window.__ADVANCE). Nothing was measured.');
  }
  await c.eval("(function(){try{localStorage.clear();}catch(e){};document.getElementById('btnPlay').click();return 1;})()");
  for (let k = 0; k < 80; k++) { if (await c.eval("STATE==='play'")) break; await sleep(100); }
  await c.eval("(function(){PAUSED=true;return 1;})()");     // the real rAF loop parks here

  const probe = `(function(){
    var g0=GAME_T, maxdz=0, dzStall=0, i;
    function run(ms,n,track){var s=0;for(i=0;i<n;i++){var zz=P.z;var st=__ADVANCE(ms);s+=st;
      var dz=Math.abs(P.z-zz); if(track&&dz>maxdz)maxdz=dz;}
      return {steps:s, game:+(GAME_T-g0).toFixed(4)};}
    var out={};
    g0=GAME_T; out.hz60=run(1000/60,60,true); g0=GAME_T;
    out.hz20=run(1000/20,20,false); g0=GAME_T;
    var zz=P.z; out.stall=run(500,1,false); dzStall=Math.abs(P.z-zz); g0=GAME_T;
    out.accAfterStall=+__ACC().toFixed(4);
    out.maxdz=+maxdz.toFixed(3);
    out.dzStall=+dzStall.toFixed(3);
    out.speed=+speedAt(P.dist).toFixed(2);
    return JSON.stringify(out);
  })()`;
  const d = JSON.parse(await c.eval(probe));
  console.log('60 frames at 16.7 ms: ' + d.hz60.game + ' s of game time');
  console.log('20 frames at 50 ms:    ' + d.hz20.game + ' s of game time');
  console.log('one stalled frame:     ' + d.stall.game + ' s advanced, accumulator left at ' + d.accAfterStall);
  console.log('largest move in one step: ' + d.maxdz + ' m (speed ' + d.speed + ' m/s, one step is ' + (d.speed / 60).toFixed(3) + ' m)');
  console.log('a stalled frame moved the runner ' + d.dzStall + ' m (four steps at most)');

  const bad = [];
  if (Math.abs(d.hz60.game - 1) > 0.002) bad.push('60 frames at 60 Hz advanced ' + d.hz60.game + ' s, not 1.000');
  if (Math.abs(d.hz20.game - 1) > 0.002) bad.push('20 frames at 20 Hz advanced ' + d.hz20.game + ' s, not 1.000 (slow motion is back)');
  if (d.stall.game > 0.0668) bad.push('a stalled frame advanced ' + d.stall.game + ' s, more than the 4-step ceiling');
  if (d.accAfterStall > 0.0001) bad.push('the accumulator kept ' + d.accAfterStall + ' s of backlog after the ceiling');
  if (d.maxdz > d.speed / 60 + 0.02) bad.push('one step moved the runner ' + d.maxdz + ' m, more than one step of travel');
  if (d.dzStall > 4 * d.speed / 60 + 0.02) bad.push('a stalled frame moved the runner ' + d.dzStall + ' m, more than four steps of travel');

  if (bad.length) {
    console.log('FIXEDSTEP: FAIL(1)');
    for (const b of bad) console.log('  ' + b);
    done(1);
  }
  done(0, 'FIXEDSTEP: PASS  the clock keeps real time at 60 Hz and at 20 Hz, a stall advances at most 4 steps and drops the rest, and no step moves the runner further than one step of travel');
})().catch(e => { console.error('FIXEDSTEP: ERROR ' + e.message); process.exit(1); });
