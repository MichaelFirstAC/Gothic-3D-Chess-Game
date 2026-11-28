// The choices behind "Play": two people at this screen, or one against the
// computer at a chosen strength and colour.
import { LEVELS } from './computer/levels.js';

const KEY = 'gothic-computer';
const $ = (id) => document.getElementById(id);
const chosen = (name) => document.querySelector(`input[name="${name}"]:checked`).value;

// onChoose(null) for two players, or onChoose({ level, choice }).
export function createPlayDialog(onChoose) {
  const dialog = $('play');

  $('play-levels').append(...LEVELS.map(({ id, name, about }) => {
    const label = document.createElement('label');
    const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'play-level', value: id });
    const title = Object.assign(document.createElement('strong'), { textContent: name });
    const note = Object.assign(document.createElement('span'), { textContent: about });
    label.append(radio, title, note);
    return label;
  }));

  // The last strength and colour chosen come up again.
  function recall() {
    let last = {};
    try {
      last = JSON.parse(localStorage.getItem(KEY)) ?? {};
    } catch { /* storage can be blocked: the usual choices then stand */ }
    const tick = (name, value, usual) => {
      const radios = [...document.querySelectorAll(`input[name="${name}"]`)];
      (radios.find((r) => r.value === value) ?? radios.find((r) => r.value === usual)).checked = true;
    };
    tick('play-level', last.level, 'casual');
    tick('play-colour', last.choice, 'w');
  }

  function step(computer) {
    $('play-mode').hidden = computer;
    $('play-computer').hidden = !computer;
    $('play-back').hidden = !computer;
    $('play-title').textContent = computer ? 'Play the computer' : 'Play';
    (computer ? $('play-start') : $('play-two')).focus();
  }

  const finish = (setup) => {
    dialog.close();
    onChoose(setup);
  };

  $('play-two').addEventListener('click', () => finish(null));
  $('play-versus').addEventListener('click', () => step(true));
  $('play-back').addEventListener('click', () => step(false));
  $('play-cancel').addEventListener('click', () => dialog.close());
  $('play-start').addEventListener('click', () => {
    const setup = { level: chosen('play-level'), choice: chosen('play-colour') };
    try {
      localStorage.setItem(KEY, JSON.stringify(setup));
    } catch { /* only the remembering is lost */ }
    finish(setup);
  });

  return {
    open() {
      if (dialog.open) return;
      recall();
      dialog.showModal();
      step(false);
    },
  };
}
