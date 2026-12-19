// Takes the game's screenshots (Node 22.18+, standard library only): serves game/, opens each scene
// listed in shots.json in a headless Chromium-family browser at 1280x720, waits for the scene to
// draw, and saves the page as a JPEG in screenshots/, lowering the quality only as far as the
// scorer's 256 KiB cap needs. Run: node shoot.ts   (CHROME_PATH picks the browser.)
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-ignore: a plain ES module beside this script.
import { Browser, sleep } from './tools/cdp.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const shots: { name: string; query: string }[] = JSON.parse(readFileSync(join(here, 'shots.json'), 'utf8'));
const port = 8197;
const server = spawn(process.execPath, [join(here, 'serve.ts'), '--port', String(port)], { stdio: 'ignore' });
await sleep(600);
const browser = await Browser.launch({ width: 1280, height: 720 });
mkdirSync(join(here, 'screenshots'), { recursive: true });
let failed = false;
try {
  for (const shot of shots) {
    await browser.open(`http://localhost:${port}/${shot.query}`);
    await browser.waitFor("document.body.dataset.shot === 'ready'", 60000);
    await sleep(800);
    const errors = browser.console.filter((line: string) => /error|exception/i.test(line));
    if (errors.length) {
      failed = true;
      console.error(`${shot.name}: page errors\n  ${errors.join('\n  ')}`);
    }
    let quality = 90;
    let bytes = await browser.screenshot(quality);
    while (bytes.length > 250 * 1024 && quality > 40) {
      quality -= 5;
      bytes = await browser.screenshot(quality);
    }
    writeFileSync(join(here, 'screenshots', shot.name), bytes);
    console.log(`${shot.name}: ${bytes.length} bytes at quality ${quality}`);
  }
} finally {
  await browser.close();
  server.kill();
}
if (failed) process.exitCode = 1;
