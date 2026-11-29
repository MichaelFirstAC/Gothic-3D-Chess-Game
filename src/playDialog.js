// The choices behind "Play": two people at this screen, or one against the
// computer at a chosen strength and colour, with or without a clock. The record
// against the computer is shown here too.
import { CLOCKS } from './clock.js';
import { LEVELS } from './computer/levels.js';
import { RECORD_KEY, emptyRecord, readRecord } from './computer/record.js';
import { load, save } from './storage.js';

const KEY = 'gothic-computer';
const TITLES = { mode: 'Play', computer: 'Play the computer', record: 'Your record' };
const $ = (id) => document.getElementById(id);
const chosen = (name) => document.querySelector(`input[name="${name}"]:checked`).value;

const radio = (name, value) => Object.assign(document.createElement('input'), { type: 'radio', name, value });

// onChoose({ computer: null | { level, choice }, clock }).
export function createPlayDialog(onChoose) {
  const dialog = $('play');
  let shown = 'mode';
  let clearing = false;

  $('play-levels').append(...LEVELS.map(({ id, name, about }) => {
    const label = document.createElement('label');
    const title = Object.assign(document.createElement('strong'), { textContent: name });
    const note = Object.assign(document.createElement('span'), { textContent: about });
    label.append(radio('play-level', id), title, note);
    return label;
  }));
  $('play-clock').append(...CLOCKS.map(({ id, name }) => {
    const label = document.createElement('label');
    label.append(radio('play-clock', id), ` ${name}`);
    return label;
  }));

  // The last choices made come up again.
  function recall() {
    const last = load(KEY) ?? {};
    const tick = (name, value, usual) => {
      const radios = [...document.querySelectorAll(`input[name="${name}"]`)];
      (radios.find((r) => r.value === value) ?? radios.find((r) => r.value === usual)).checked = true;
    };
    tick('play-level', last.level, 'casual');
    tick('play-colour', last.choice, 'w');
    tick('play-clock', last.clock, 'none');
  }

  function showRecord() {
    const record = readRecord(load(RECORD_KEY));
    const score = ({ win, loss, draw }) => `${win} – ${loss} – ${draw}`;
    $('play-record-rows').replaceChildren(...LEVELS.map(({ id, name }) => {
      const row = document.createElement('tr');
      row.append(
        Object.assign(document.createElement('th'), { scope: 'row', textContent: name }),
        ...['clean', 'helped'].map((kind) => Object.assign(document.createElement('td'), { textContent: score(record[id][kind]) })),
      );
      return row;
    }));
  }

  function step(next) {
    shown = next;
    clearing = false;
    $('play-clear-record').textContent = 'Clear record';
    $('play-mode').hidden = next !== 'mode';
    $('play-computer').hidden = next !== 'computer';
    $('play-record').hidden = next !== 'record';
    $('play-clock').hidden = next === 'record';
    $('play-back').hidden = next === 'mode';
    $('play-title').textContent = TITLES[next];
    if (next === 'record') showRecord();
    ({ mode: $('play-two'), computer: $('play-start'), record: $('play-back') })[next].focus();
  }

  function finish(computer) {
    const setup = computer ? { level: chosen('play-level'), choice: chosen('play-colour') } : null;
    const clock = chosen('play-clock');
    save(KEY, { level: chosen('play-level'), choice: chosen('play-colour'), clock });
    dialog.close();
    onChoose({ computer: setup, clock });
  }

  $('play-two').addEventListener('click', () => finish(false));
  $('play-versus').addEventListener('click', () => step('computer'));
  $('play-start').addEventListener('click', () => finish(true));
  $('play-show-record').addEventListener('click', () => step('record'));
  $('play-back').addEventListener('click', () => step(shown === 'record' ? 'computer' : 'mode'));
  $('play-cancel').addEventListener('click', () => dialog.close());
  // Asked twice, as it cannot be brought back.
  $('play-clear-record').addEventListener('click', () => {
    clearing = !clearing;
    if (!clearing) {
      save(RECORD_KEY, emptyRecord());
      showRecord();
    }
    $('play-clear-record').textContent = clearing ? 'Click again to clear it all' : 'Clear record';
  });

  return {
    open() {
      if (dialog.open) return;
      recall();
      dialog.showModal();
      step('mode');
    },
  };
}
