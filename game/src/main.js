// Entry point: wires the canvases and the menu to the game, then either runs it or, with
// ?shot=<scene>, stages one screenshot scene and stops. Any start-up failure is shown on screen.
import { Game } from './game.js';
import { Menu } from './menu.js';
import { stageShot } from './shots.js';

function showError(error) {
  const box = document.getElementById('error');
  box.hidden = false;
  box.textContent = `Kestrel Valley could not start: ${error && error.message ? error.message : error}`;
}

window.addEventListener('error', (event) => showError(event.error || event.message));

try {
  const params = new URLSearchParams(location.search);
  let game = null;
  const menu = new Menu(document.getElementById('ui'), {
    start: (id) => game.start(id),
    resume: () => game.resume(),
    restart: () => game.start(game.missionId),
    quit: () => game.showBoard(),
    help: () => game.openHelp(),
    closeHelp: () => game.closeHelp(),
  });
  game = new Game({
    canvas: document.getElementById('view'),
    hudCanvas: document.getElementById('hud'),
    menu,
  });
  window.kestrel = game;
  const shot = params.get('shot');
  if (shot) stageShot(game, shot);
  else game.run();
  document.getElementById('loading').hidden = true;
} catch (error) {
  showError(error);
  throw error;
}
