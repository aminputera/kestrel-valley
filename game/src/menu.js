// The screens around the flying: the title with its mission board, the briefing, the pause card,
// the controls card and the debrief with its score breakdown and stars. Plain DOM over the canvas;
// the game hands in callbacks for the buttons. Best scores live in localStorage when it is allowed.
import { MISSIONS } from './missions.js';

const STORE_KEY = 'kestrel-valley-best-v1';

function readBest() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
  } catch {
    return {};
  }
}

function writeBest(best) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(best));
  } catch {
    // Storage blocked: best scores last only this visit.
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function starsText(count) {
  return '★'.repeat(count) + '☆'.repeat(3 - count);
}

export const CONTROLS = [
  ['W / S  or  ↑ / ↓', 'Pitch: nose down / nose up'],
  ['A / D  or  ← / →', 'Roll left / right'],
  ['Q / E', 'Rudder left / right (steers on the ground)'],
  ['R / F, Shift, wheel, 1–0', 'Throttle up / down / set'],
  ['V', 'Flaps: up, 10°, 25°'],
  ['B', 'Wheel brakes'],
  ['Space or left click', 'Release a supply crate'],
  ['Mouse (click to capture)', 'Fly with a virtual stick'],
  ['C or right click', 'Chase / cockpit view'],
  ['Esc or P', 'Pause    T  Restart    M  Mute    I  Invert pitch'],
];

export class Menu {
  constructor(root, handlers) {
    this.root = root;
    this.handlers = handlers;
    this.best = readBest();
    this.selected = MISSIONS[0].id;
    this.layers = {};
    for (const name of ['title', 'pause', 'debrief', 'help']) {
      const layer = el('div', `layer layer-${name}`);
      layer.hidden = true;
      root.appendChild(layer);
      this.layers[name] = layer;
    }
    this.buildTitle();
    this.buildHelp();
  }

  hideAll() {
    for (const layer of Object.values(this.layers)) layer.hidden = true;
  }

  show(name) {
    this.hideAll();
    this.layers[name].hidden = false;
  }

  isOpen(name) {
    return !this.layers[name].hidden;
  }

  buildTitle() {
    const layer = this.layers.title;
    layer.replaceChildren();
    const header = el('header', 'title-head');
    header.append(el('h1', 'logo', 'KESTREL VALLEY'), el('p', 'subtitle', 'Bush flying in a hand-built mountain valley · fly the KV-2 through rings, mail runs and supply drops'));
    const board = el('div', 'board');
    const list = el('ol', 'missions');
    const detail = el('section', 'detail');
    MISSIONS.forEach((mission, index) => {
      const item = el('li', 'mission');
      item.dataset.id = mission.id;
      const best = this.best[mission.id];
      item.append(
        el('span', 'mission-number', String(index + 1).padStart(2, '0')),
        el('span', 'mission-title', mission.title),
        el('span', 'mission-stars', mission.free ? 'practice' : best ? starsText(best.stars) : '☆☆☆'),
        el('span', 'mission-tagline', mission.tagline),
      );
      item.addEventListener('click', () => {
        this.selected = mission.id;
        this.refreshSelection(list, detail);
      });
      item.addEventListener('dblclick', () => this.handlers.start(mission.id));
      list.appendChild(item);
    });
    board.append(list, detail);
    const footer = el('footer', 'title-foot');
    const help = el('button', 'ghost', 'Controls (H)');
    help.addEventListener('click', () => this.handlers.help());
    footer.append(help, el('span', 'hint', 'Click a mission, then Fly · Enter also starts'));
    layer.append(header, board, footer);
    this.refreshSelection(list, detail);
  }

  refreshSelection(list, detail) {
    for (const item of list.children) item.classList.toggle('selected', item.dataset.id === this.selected);
    const mission = MISSIONS.find((m) => m.id === this.selected);
    detail.replaceChildren();
    detail.append(el('h2', null, mission.title), el('p', 'brief', mission.brief));
    const facts = el('ul', 'facts');
    const fuel = Math.round(mission.start.fuel * 100);
    const wind = `${String(mission.wind.from).padStart(3, '0')}° at ${Math.round(mission.wind.speed * 1.944)} kt${mission.wind.gust > 1 ? ', gusty' : ''}`;
    const facts1 = [
      ['Start', mission.start.onGround ? 'On the runway, engine idling' : 'Airborne'],
      ['Fuel', `${fuel}%`],
      ['Wind', wind],
    ];
    if (mission.timeLimit) facts1.push(['Time limit', `${Math.floor(mission.timeLimit / 60)} min`]);
    const best = this.best[mission.id];
    if (best) facts1.push(['Best', `${best.score.toLocaleString('en-US')} ${starsText(best.stars)}`]);
    for (const [k, v] of facts1) {
      const li = el('li');
      li.append(el('b', null, k), el('span', null, v));
      facts.appendChild(li);
    }
    const steps = el('ol', 'stages');
    for (const stage of mission.stages) steps.appendChild(el('li', null, stage.label));
    const fly = el('button', 'primary', 'Fly ▸');
    fly.addEventListener('click', () => this.handlers.start(mission.id));
    detail.append(facts);
    if (mission.stages.length) detail.append(steps);
    detail.append(fly);
  }

  buildHelp() {
    const layer = this.layers.help;
    const card = el('div', 'card');
    card.append(el('h2', null, 'Flying the KV-2'));
    const table = el('dl', 'controls');
    for (const [keys, what] of CONTROLS) table.append(el('dt', null, keys), el('dd', null, what));
    const tips = el('p', 'tips', 'Take off: flaps 10°, full throttle, ease back at 55 kt. Land: slow to 65 kt with flaps 25°, aim for the threshold bars, close the throttle just above the runway and raise the nose a touch. Under 2 m/s of sink is a smooth landing. Land, then stop on a runway with the throttle closed to refuel.');
    const close = el('button', 'primary', 'Back');
    close.addEventListener('click', () => this.handlers.closeHelp());
    card.append(table, tips, close);
    layer.appendChild(card);
  }

  showPause() {
    const layer = this.layers.pause;
    layer.replaceChildren();
    const card = el('div', 'card');
    card.append(el('h2', null, 'Paused'));
    const row = el('div', 'buttons');
    const resume = el('button', 'primary', 'Resume');
    resume.addEventListener('click', () => this.handlers.resume());
    const restart = el('button', null, 'Restart (T)');
    restart.addEventListener('click', () => this.handlers.restart());
    const help = el('button', null, 'Controls');
    help.addEventListener('click', () => this.handlers.help());
    const quit = el('button', 'ghost', 'Mission board');
    quit.addEventListener('click', () => this.handlers.quit());
    row.append(resume, restart, help, quit);
    card.append(row);
    layer.appendChild(card);
    this.show('pause');
  }

  /** Records the result and shows the debrief. */
  showDebrief(result) {
    const { mission, success, reason, aircraft } = result;
    const def = mission.def;
    let record = false;
    if (success && !def.free) {
      const best = this.best[def.id];
      if (!best || mission.score > best.score) {
        this.best[def.id] = { score: mission.score, stars: mission.stars() };
        writeBest(this.best);
        record = true;
      }
    }
    const layer = this.layers.debrief;
    layer.replaceChildren();
    const card = el('div', `card debrief ${success ? 'won' : 'lost'}`);
    card.append(el('p', 'kicker', def.title.toUpperCase()));
    card.append(el('h2', null, success ? 'Mission complete' : def.free ? 'Flight over' : 'Mission failed'));
    if (reason) card.append(el('p', 'reason', reason));
    if (success && !def.free) {
      card.append(el('p', 'stars', starsText(mission.stars())));
      card.append(el('p', 'score', `${mission.score.toLocaleString('en-US')} points${record ? ' · new best!' : ''}`));
    }
    const rows = el('ul', 'tally');
    for (const entry of mission.log) {
      const li = el('li');
      li.append(el('span', null, entry.why), el('b', null, `+${entry.points}`));
      rows.appendChild(li);
    }
    const stats = el('ul', 'stats');
    const t = mission.time;
    const facts = [
      ['Time', `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`],
      ['Fuel left', `${Math.round(aircraft.fuel * 100)}%`],
      ['Damage', `${Math.round(aircraft.damage * 100)}%`],
    ];
    if (mission.stats.ringsTotal) facts.push(['Rings', `${mission.stats.ringsPassed}/${mission.stats.ringsTotal}${mission.stats.ringsClipped ? ` (${mission.stats.ringsClipped} clipped)` : ''}`]);
    if (mission.stats.landing) facts.push(['Landing', `${mission.stats.landing.grade}, ${mission.stats.landing.sink.toFixed(1)} m/s at ${mission.stats.landing.field}`]);
    for (const drop of mission.stats.drops) facts.push(['Drop', drop.zone ? `${drop.zone}, ${Math.round(drop.distance)} m off` : 'lost']);
    for (const [k, v] of facts) {
      const li = el('li');
      li.append(el('b', null, k), el('span', null, v));
      stats.appendChild(li);
    }
    const body = el('div', 'debrief-body');
    body.append(stats);
    if (mission.log.length) body.append(rows);
    card.append(body);
    const row = el('div', 'buttons');
    const retry = el('button', success ? null : 'primary', 'Fly again (Enter)');
    retry.addEventListener('click', () => this.handlers.restart());
    row.append(retry);
    const index = MISSIONS.indexOf(def);
    const next = MISSIONS[index + 1];
    if (success && next) {
      const go = el('button', 'primary', `Next: ${next.title}`);
      go.addEventListener('click', () => this.handlers.start(next.id));
      row.prepend(go);
    }
    const board = el('button', 'ghost', 'Mission board');
    board.addEventListener('click', () => this.handlers.quit());
    row.append(board);
    card.append(row);
    layer.appendChild(card);
    this.show('debrief');
  }

  showTitle() {
    this.buildTitle();
    this.show('title');
  }
}
