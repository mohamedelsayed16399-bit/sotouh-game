/* qa/buildid.js — the build-id gate.

   GitHub Pages serves every file with cache-control max-age=600 and no version in the URL, so a
   player can take a new index.html together with a ten-minute-old three.min.js or GLTFLoader.js.
   The game then runs and misbehaves and prints nothing. Two things have to hold:

     1. everything the page loads (lib/three.min.js, lib/GLTFLoader.js, models/*.glb) carries
        ?v=<the build id the page itself shows>;
     2. the build id changed since the last commit — a push that leaves the id alone is exactly the
        push that hands a new page to a stale cache.

   Exit: 0 clean, 1 a rule is broken, 2 the page published no build stamp (nothing measured).
   Run: node qa/buildid.js
*/
process.env.CDP_PORT = '9994';
const { spawn, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const { connect, chromePath } = require('./cdp');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT = path.resolve(__dirname, '..');

function stampOf(html) {
  const m = /data-stamp="([^"]*)"/.exec(html || '');
  return m ? m[1].trim().split(/\s+/)[0] : null;
}

(async () => {
  const file = path.join(ROOT, 'index.html');
  const local = stampOf(fs.readFileSync(file, 'utf8'));
  if (!local) { console.log('BUILDID: FAIL(2) index.html carries no data-stamp: nothing to compare.'); process.exit(2); }
  console.log('build id in the working tree: ' + local);

  // 1. the id has to be new since the last commit
  let prev = null, gitNote = '';
  try {
    prev = stampOf(execFileSync('git', ['show', 'HEAD:index.html'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    gitNote = execFileSync('git', ['log', '-1', '--format=%h %s', '--', 'index.html'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch (e) {
    console.log('BUILDID: FAIL(2) cannot read the last committed index.html from git, so "the build changed" cannot be checked.');
    process.exit(2);
  }
  console.log('build id in HEAD: ' + (prev || '(none)') + '   [' + gitNote + ']');
  if (prev === local) {
    console.log('BUILDID: FAIL(1) the build id did not change since the last commit: this push would hand a new page to a cached library.');
    process.exit(1);
  }

  // 2. everything the page loads has to carry that id
  const chrome = spawn(chromePath(), ['--headless=new', '--remote-debugging-port=9994',
    '--user-data-dir=/tmp/chr-bid', '--no-sandbox', '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-gl=angle',
    '--window-size=360,800', '--hide-scrollbars', '--mute-audio', 'about:blank'],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 80; i++) { try { const r = await fetch('http://127.0.0.1:9994/json/version'); if (r.ok) break; } catch (e) { } await sleep(250); }
  const c = await connect();
  const done = (code, msg) => { if (msg) console.log(msg); try { c.close(); } catch (e) { } chrome.kill(); process.exit(code); };

  // served over http, like the real page: a file:// run cannot show the cache behaviour this gate exists for
  const port = 9700 + (process.pid % 200);
  const srv = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await sleep(900);
  await c.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 2, mobile: true });
  await c.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/index.html?cb=' + Date.now() });
  await sleep(6000);

  const res = await c.eval(`(function(){
    var stamp=(document.getElementById('build')||{}).getAttribute?document.getElementById('build').getAttribute('data-stamp'):'';
    var id=(stamp||'').trim().split(/\\s+/)[0];
    var scripts=[].slice.call(document.querySelectorAll('script[src]')).map(function(s){return s.getAttribute('src');});
    var res=performance.getEntriesByType('resource').map(function(e){return e.name;});
    return JSON.stringify({id:id,scripts:scripts,res:res});
  })()`);
  srv.kill();
  const d = JSON.parse(res);
  if (!d.id) done(2, 'BUILDID: FAIL(2) the page published no build stamp at runtime.');

  const bad = [];
  const libs = d.res.filter(u => /\/lib\//.test(u)).concat(d.scripts.filter(u => /lib\//.test(u)));
  const models = d.res.filter(u => /\/models\//.test(u));
  for (const u of Array.from(new Set(libs))) {
    const m = /[?&]v=([^&]+)/.exec(u);
    if (!m) bad.push('no ?v= : ' + u);
    else if (m[1] !== d.id) bad.push('v=' + m[1] + ' but the page is ' + d.id + ' : ' + u);
  }
  for (const u of Array.from(new Set(models))) {
    const m = /[?&]v=([^&]+)/.exec(u);
    if (!m) bad.push('model without ?v= : ' + u);
    else if (m[1] !== d.id) bad.push('model v=' + m[1] + ' but the page is ' + d.id + ' : ' + u);
  }
  console.log('checked ' + new Set(libs).size + ' library request(s) and ' + new Set(models).size + ' model request(s) against build ' + d.id);
  if (bad.length) {
    console.log('BUILDID: FAIL(1) ' + bad.length + ' request(s) are not pinned to the build id');
    for (const b of bad) console.log('  ' + b);
    done(1);
  }
  if (!libs.length) done(1, 'BUILDID: FAIL(1) no library request was seen at all: the page did not load three at this build.');
  done(0, 'BUILDID: PASS  every library and model request carries ?v=' + d.id + ', and the id moved since the last commit');
})().catch(e => { console.error('BUILDID: ERROR ' + e.message); process.exit(1); });
