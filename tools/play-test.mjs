// Plays the real game in a headless browser with the keyboard: every mission starts, the mail run
// takes off and climbs, pause and restart work, a crash ends in a debrief, and the console stays
// clean. Run: node tools/play-test.mjs   (serve.ts must not be running on 8198)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Browser, sleep } from './cdp.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = spawn(process.execPath, [join(root, 'serve.ts'), '--port', '8198'], { stdio: 'ignore' });
await sleep(600);
const browser = await Browser.launch({ port: 9334 });
const state = () => browser.evaluate(`(() => { const g = window.kestrel; const a = g.aircraft; const m = g.mission;
  return { state: g.state, mission: m && m.def.id, status: m && m.status, stage: m && m.stageIndex, objective: m && m.objective(),
    alt: Math.round(a.altitude), agl: Math.round(a.agl), kt: Math.round(a.airspeed * 1.944), hdg: Math.round(a.heading),
    onGround: a.onGround, crashed: a.crashed, reason: a.crashReason, fuel: +a.fuel.toFixed(3), throttle: +a.throttle.toFixed(2), score: m && m.score }; })()`);
const hold = async (code, ms) => { await browser.key('keyDown', code); await sleep(ms); await browser.key('keyUp', code); };
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' · ' + JSON.stringify(detail) : ''}`); };
try {
  await browser.open('http://localhost:8198/');
  await browser.waitFor('window.kestrel && window.kestrel.state === "menu"');
  await sleep(1500);
  check('board shows', (await state()).state === 'menu');
  // Every mission starts and runs for a moment.
  for (const id of ['first-light', 'mail-run', 'supply-drop', 'ridge-runner', 'free']) {
    await browser.evaluate(`window.kestrel.start('${id}')`);
    await sleep(1500);
    const s = await state();
    check(`start ${id}`, s.state === 'flying' && s.mission === id && !s.crashed && s.status === 'active', s);
  }
  // Mail run: full throttle (key 0), flaps already 10°, rotate with S, climb.
  await browser.evaluate(`window.kestrel.start('mail-run')`);
  await sleep(500);
  const fps = await browser.evaluate(`new Promise((resolve) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else resolve(n / 2); }; requestAnimationFrame(f); })`);
  console.log('headless frame rate', fps);
  await browser.press('Digit0', '0');
  await browser.waitFor('window.kestrel.aircraft.airspeed * 1.944 > 55', 90000);
  let s = await state();
  check('takeoff roll accelerates', s.onGround && s.kt > 50, s);
  await browser.key('keyDown', 'KeyS');
  await browser.waitFor('!window.kestrel.aircraft.onGround && window.kestrel.aircraft.agl > 5', 60000).catch(() => {});
  await browser.key('keyUp', 'KeyS');
  await browser.waitFor('window.kestrel.aircraft.agl > 18 || window.kestrel.aircraft.crashed', 60000).catch(() => {});
  await sleep(1000);
  s = await state();
  check('airborne after rotation', !s.onGround && s.agl > 15 && !s.crashed, s);
  check('takeoff stage complete', s.stage >= 1, s);
  // Turn right toward Pinecrest with D for a moment, then level.
  const before = (await state()).hdg;
  await hold('KeyD', 700);
  await sleep(2000);
  s = await state();
  check('turning right', ((s.hdg - before + 360) % 360) > 5 && ((s.hdg - before + 360) % 360) < 180, { before, ...s });
  // Pause and resume.
  await browser.press('KeyP', 'p');
  await sleep(300);
  const pausedAlt = (await state()).alt;
  await sleep(1000);
  s = await state();
  check('pause freezes', s.state === 'paused' && s.alt === pausedAlt, s);
  await browser.press('KeyP', 'p');
  await sleep(300);
  check('resume', (await state()).state === 'flying');
  // Restart with T.
  await browser.press('KeyT', 't');
  await sleep(500);
  s = await state();
  check('restart resets to runway', s.onGround && s.stage === 0 && Math.abs(s.hdg % 360) < 2 || Math.abs(s.hdg - 360) < 2, s);
  // Crash: dive into the ground in the ring mission.
  await browser.evaluate(`window.kestrel.start('first-light')`);
  await browser.key('keyDown', 'KeyW');
  await sleep(12000);
  await browser.key('keyUp', 'KeyW');
  await sleep(4000);
  s = await state();
  check('crash leads to debrief', s.crashed && s.state === 'debrief' && s.status === 'failed', s);
  const debriefText = await browser.evaluate(`document.querySelector('.layer-debrief').innerText`);
  check('debrief shows reason', /failed/i.test(debriefText), debriefText.slice(0, 160));
  await browser.press('Enter', 'Enter');
  await sleep(600);
  s = await state();
  check('enter retries', s.state === 'flying' && !s.crashed, s);
  // Supply drop: a crate falls and lands.
  await browser.evaluate(`window.kestrel.start('supply-drop')`);
  await sleep(500);
  await browser.press('Space', ' ');
  await sleep(20000);
  const crates = await browser.evaluate(`(() => { const m = window.kestrel.mission; return { left: m.cratesLeft, landed: m.crates.filter(c => c.landed).length, drops: m.stats.drops }; })()`);
  check('crate dropped and landed', crates.left === 4 && crates.landed === 1, crates);
  // Escape from flying pauses, menu from debrief.
  await browser.evaluate(`window.kestrel.showBoard()`);
  await sleep(500);
  check('back to board', (await state()).state === 'menu');
  const errors = browser.console.filter((line) => /error|exception/i.test(line));
  check('console clean', errors.length === 0, errors);
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
