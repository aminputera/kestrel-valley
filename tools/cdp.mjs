// A tiny Chrome DevTools Protocol driver (Node 22+, standard library only): launches a
// Chromium-family browser headless, opens pages, reports console errors, evaluates script, sends
// keys and captures screenshots. Used by shoot.ts and tools/play-test.mjs.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

export function findBrowser() {
  const found = CANDIDATES.find((path) => existsSync(path));
  if (!found) throw new Error('No Chromium-family browser found: set CHROME_PATH');
  return found;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Browser {
  static async launch({ width = 1280, height = 720, port = 9333 } = {}) {
    const profile = mkdtempSync(join(tmpdir(), 'kestrel-cdp-'));
    const proc = spawn(findBrowser(), [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      `--window-size=${width},${height}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--mute-audio',
      '--enable-unsafe-swiftshader',
      'about:blank',
    ], { stdio: 'ignore' });
    const browser = new Browser(proc, profile, port, width, height);
    await browser.connect();
    return browser;
  }

  constructor(proc, profile, port, width, height) {
    this.proc = proc;
    this.profile = profile;
    this.port = port;
    this.width = width;
    this.height = height;
    this.nextId = 1;
    this.pending = new Map();
    this.console = [];
    this.listeners = [];
  }

  async connect() {
    let targets = null;
    for (let attempt = 0; attempt < 60 && !targets; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${this.port}/json/list`);
        const list = await response.json();
        targets = list.filter((t) => t.type === 'page');
        if (targets.length === 0) targets = null;
      } catch {
        await sleep(250);
      }
    }
    if (!targets) throw new Error('browser did not open a debugging port');
    this.ws = new WebSocket(targets[0].webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (message) => {
      const data = JSON.parse(message.data);
      if (data.id && this.pending.has(data.id)) {
        const { resolve, reject } = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.error) reject(new Error(data.error.message));
        else resolve(data.result);
      } else if (data.method) {
        if (data.method === 'Runtime.consoleAPICalled') {
          this.console.push(`${data.params.type}: ${data.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
        } else if (data.method === 'Runtime.exceptionThrown') {
          const d = data.params.exceptionDetails;
          this.console.push(`exception: ${d.exception?.description ?? d.text} at ${d.url}:${d.lineNumber}`);
        } else if (data.method === 'Log.entryAdded') {
          this.console.push(`log ${data.params.entry.level}: ${data.params.entry.text} ${data.params.entry.url ?? ''}`);
        }
        for (const listener of this.listeners) listener(data);
      }
    };
    await this.send('Runtime.enable');
    await this.send('Log.enable');
    await this.send('Page.enable');
    await this.send('Emulation.setDeviceMetricsOverride', { width: this.width, height: this.height, deviceScaleFactor: 1, mobile: false });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  async open(url) {
    this.console.length = 0;
    const loaded = new Promise((resolve) => {
      const listener = (data) => {
        if (data.method === 'Page.loadEventFired') {
          this.listeners = this.listeners.filter((l) => l !== listener);
          resolve();
        }
      };
      this.listeners.push(listener);
    });
    await this.send('Page.navigate', { url });
    await loaded;
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }

  /** Waits until `expression` is truthy in the page. */
  async waitFor(expression, timeout = 30000) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      if (await this.evaluate(expression).catch(() => false)) return true;
      await sleep(100);
    }
    throw new Error(`timed out waiting for ${expression}`);
  }

  async key(type, code, key) {
    await this.send('Input.dispatchKeyEvent', { type, code, key: key ?? code, windowsVirtualKeyCode: 0 });
  }

  async press(code, key) {
    await this.key('keyDown', code, key);
    await this.key('keyUp', code, key);
  }

  /** A screenshot of the page as JPEG bytes at `quality`. */
  async screenshot(quality = 88) {
    const result = await this.send('Page.captureScreenshot', { format: 'jpeg', quality, captureBeyondViewport: false });
    return Buffer.from(result.data, 'base64');
  }

  async close() {
    try {
      await this.send('Browser.close');
    } catch {
      // Already gone.
    }
    this.proc.kill();
    await sleep(300);
    rmSync(this.profile, { recursive: true, force: true });
  }
}

export { sleep };
