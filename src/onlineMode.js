// Playing and watching online: the lobby dialog, and the match on the board.
// The rules of the room live on the server.
import { CLOCKS } from './clock.js';
import { moveToUci } from './engine.js';
import { CODE_LENGTH, cleanCode } from './online/code.js';
import { createMatch } from './online/match.js';
import { createSession } from './online/session.js';
import { checkName } from './online/names.js';
import { load, save } from './storage.js';

const NAMES = { w: 'White', b: 'Black' };
const LOBBY_MS = 3000; // how often the open rooms are asked after
const NAME_KEY = 'gothic-name';
const $ = (id) => document.getElementById(id);

// view: { begin(game, color), show(game, color, newRound), animate(game) => Promise,
//         ended(), render(), confirm(title, text, yes) => Promise<boolean>, end() }
export function createOnlineMode(view, session = createSession()) {
  let match = null;
  let onBoard = false; // the match has taken over the board
  let linked = true;
  let waitingFor = ''; // the code being waited on, in the lobby
  let problem = '';
  let watching = false; // looking on, without a seat
  let clock = null; // the server's latest word on the clocks, and when it came
  let poll = 0;
  const dialog = $('online');

  // ---------------------------------------------------------------- the lobby

  function lobby(step, message = '') {
    $('online-start').hidden = step !== 'start';
    $('online-waiting').hidden = step !== 'waiting';
    $('online-message').textContent = message;
    $('online-watch-code').hidden = true;
    if (!dialog.open) dialog.showModal();
    clearInterval(poll);
    if (step === 'start') {
      showRooms();
      poll = setInterval(showRooms, LOBBY_MS);
    }
  }

  const clockName = (id) => CLOCKS.find((c) => c.id === id)?.name ?? 'No clock';

  // The nickname typed, checked before it is sent. Throws if it will not do.
  function ownName() {
    const { name, error } = checkName($('online-name').value);
    if (error) throw new Error(error);
    save(NAME_KEY, name);
    return name;
  }

  function lobbyRow(room) {
    const item = document.createElement('li');
    const about = document.createElement('span');
    const title = document.createElement('strong');
    const detail = document.createElement('small');
    const waiting = room.status === 'waiting';
    const taken = room.open === 'w' ? 'b' : 'w';
    title.textContent = waiting
      ? `${room.names[taken] || 'Someone'} is waiting: play ${NAMES[room.open]}`
      : `${room.names.w || 'White'} vs ${room.names.b || 'Black'} · move ${room.move}`;
    const onlookers = room.watchers ? ` · ${room.watchers} watching` : '';
    detail.textContent = `${clockName(room.clock)} · Room ${room.code}${onlookers}`;
    about.append(title, detail);
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = waiting ? 'Play' : 'Watch';
    button.dataset.code = room.code;
    button.setAttribute('aria-label', `${button.textContent} room ${room.code}`);
    button.addEventListener('click', () => enter(waiting
      ? () => session.join(room.code, { name: ownName() }) : () => session.watch(room.code), !waiting));
    item.append(about, button);
    return item;
  }

  let listed = ''; // what the lobby shows, so that it is only redrawn on change
  async function showRooms() {
    if (!dialog.open || $('online-start').hidden) return;
    try {
      const rooms = await session.lobby();
      const next = JSON.stringify(rooms);
      // A row being pointed at or focused must not be swapped out for nothing.
      if (next !== listed || !$('lobby-list').childElementCount) $('lobby-list').replaceChildren(...rooms.map(lobbyRow));
      listed = next;
      $('lobby-note').textContent = rooms.length ? '' : 'No open games just now. Create a room to start one.';
    } catch (error) {
      $('lobby-list').replaceChildren();
      $('lobby-note').textContent = error.message;
    }
  }

  $('online-clock').append(...CLOCKS.map(({ id, name }) => {
    const label = document.createElement('label');
    const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'online-clock', value: id, checked: id === 'none' });
    label.append(radio, ` ${name}`);
    return label;
  }));

  const busy = (yes) => {
    for (const id of ['online-create', 'online-join']) $(id).disabled = yes;
  };

  async function enter(ask, onlooker = false) {
    busy(true);
    $('online-message').textContent = '';
    $('online-watch-code').hidden = true;
    try {
      await ask();
      watching = onlooker;
      listen();
    } catch (error) {
      $('online-message').textContent = error.message;
      $('online-watch-code').hidden = error.code !== 'room_full';
    } finally {
      busy(false);
    }
  }

  function listen() {
    match = createMatch({
      show(game, { color, newRound }) {
        if (onBoard) view.show(game, color, newRound);
        else {
          onBoard = true;
          view.begin(game, color);
        }
      },
      animate: (game) => view.animate(game),
      ended: () => view.ended(),
      changed: () => view.render(),
    });
    linked = true;
    problem = '';
    clock = null;
    const own = match;
    session.listen({
      onState(state) {
        if (match !== own) return;
        if (state.status === 'closed') {
          problem = 'That room has closed.';
          if (onBoard) view.render();
          else {
            drop();
            lobby('start', 'That room has closed.');
          }
          return;
        }
        clock = state.clock && { ...state.clock, at: performance.now() };
        if (state.status === 'waiting' && state.you) {
          waitingFor = state.code;
          $('online-room-code').textContent = state.code;
          const here = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
          $('online-local').hidden = !here;
          lobby('waiting');
          return;
        }
        waitingFor = '';
        if (dialog.open) dialog.close();
        own.receive(state);
      },
      onLink(up) {
        if (match !== own || linked === up) return;
        linked = up;
        if (onBoard) view.render();
      },
      onGone() {
        if (match !== own) return;
        const message = 'That room has closed. The server may have restarted.';
        if (onBoard) {
          // The board stays, to be looked at and then left.
          problem = message;
          view.render();
        } else {
          drop();
          lobby('start', message);
        }
      },
    });
  }

  // Forgets the room and gives the board back.
  function drop() {
    session.close();
    match = null;
    waitingFor = '';
    problem = '';
    watching = false;
    clock = null;
    if (onBoard) {
      onBoard = false;
      view.end();
    }
  }

  async function act(name, details) {
    try {
      await session.act(name, details);
      return true;
    } catch (error) {
      problem = error.message;
      if (onBoard) view.render();
      // The note about a refusal does not stay for ever.
      setTimeout(() => {
        if (problem === error.message) {
          problem = '';
          if (onBoard) view.render();
        }
      }, 6000);
      return false;
    }
  }

  async function leave() {
    if (!match) return true;
    const playing = !watching && match.state?.status === 'playing' && !problem;
    if (playing && !(await view.confirm('Leave match', 'Leaving now resigns the game.', 'Leave'))) return false;
    if (!watching && match.state && !problem) await session.act('leave').catch(() => {});
    drop();
    return true;
  }

  // ---------------------------------------------------------------- the board

  // A player's nickname, or their colour.
  const called = (color) => match.state.names?.[color] || NAMES[color];
  const rival = () => match.state.names?.[match.state.you === 'w' ? 'b' : 'w'] || 'Your opponent';

  // The note under whose turn it is.
  function note() {
    const { state } = match;
    if (problem) return problem;
    if (!linked) return 'Connection lost. Reconnecting…';
    if (watching) {
      const gone = ['w', 'b'].filter((c) => ['away', 'left'].includes(state.players[c]))
        .map((c) => `${called(c)} ${state.players[c] === 'left' ? 'has left' : 'has disconnected'}.`);
      if (state.status === 'playing' && state.drawOffer) gone.push(`${called(state.drawOffer)} offers a draw.`);
      return gone.join(' ');
    }
    if (state.opponent === 'left') return `${rival()} has left.`;
    if (state.status === 'playing' && state.opponent === 'away') {
      return state.claimIn ? `${rival()} has disconnected. You can claim the game in ${Math.ceil(state.claimIn / 1000)}s.`
        : `${rival()} has disconnected.`;
    }
    if (state.status === 'playing' && state.drawOffer) {
      return state.drawOffer === state.you ? 'Draw offered. Waiting for an answer.' : `${rival()} offers a draw.`;
    }
    if (state.status === 'over' && state.rematch.length) {
      return state.rematch.includes(state.you) ? `Waiting for ${rival().replace('Your', 'your')} to accept a rematch.` : `${rival()} wants a rematch.`;
    }
    return '';
  }

  // What the match changes about the buttons and words over the board.
  function dress() {
    const active = onBoard && Boolean(match?.state);
    document.body.classList.toggle('online', active);
    $('online-bar').hidden = !active;
    $('online-rematch').hidden = !active;
    $('to-menu').textContent = !active ? 'Main menu' : watching ? 'Stop watching' : 'Leave match';
    document.body.classList.toggle('watching', active && watching);
    if (!active) return;
    const { state, game } = match;
    const playing = state.status === 'playing' && !game.result && !problem;
    const mine = game.state.turn === state.you;
    if (!game.result) {
      const theirs = state.names?.[game.state.turn] ? `${state.names[game.state.turn]}'s move` : "Opponent's move";
      $('turn-main').textContent = watching ? `${called(game.state.turn)} to move` : mine ? 'Your move' : theirs;
    }
    const check = $('turn-detail').textContent;
    const who = watching ? `Watching ${called('w')} vs ${called('b')}` : `You are ${NAMES[state.you]}`;
    const onlookers = state.watchers ? ` · ${state.watchers} watching` : '';
    $('turn-detail').textContent = [check, `${who} · Room ${state.code}${onlookers}`].filter(Boolean).join(' · ');
    $('online-note').textContent = note();
    $('online-offer').hidden = !(playing && state.drawOffer && state.drawOffer !== state.you);
    $('online-claim-win').hidden = !(playing && state.opponent === 'away' && state.claimIn === 0);
    $('online-rematch').disabled = state.rematch.includes(state.you) || state.opponent === 'left' || Boolean(problem);
    // Only a claim that stands now can be sent: not one for a move still to come.
    $('claim').hidden = !(playing && mine && game.drawClaims().length);
    $('offer').hidden = !playing || Boolean(state.drawOffer);
    $('resign').hidden = !playing;
    $('after-game').hidden = !(game.result || problem);
    $('online-rematch').hidden = !game.result;
    $('review').hidden = $('analyse').hidden = !game.history.length;
    // Someone looking on has nothing to do but look, and until the game is over
    // no engine is at hand.
    if (watching) {
      for (const id of ['online-offer', 'online-claim-win', 'online-rematch', 'claim', 'offer', 'resign']) $(id).hidden = true;
      $('after-game').hidden = !(game.result || problem);
    }
  }

  // ---------------------------------------------------------------- controls

  $('online-create').addEventListener('click', () => enter(() => session.create(
    document.querySelector('input[name="online-colour"]:checked').value,
    {
      clock: document.querySelector('input[name="online-clock"]:checked').value,
      listed: $('online-listed').checked,
      name: ownName(),
    },
  )));
  $('online-watch-code').addEventListener('click', () => {
    const code = cleanCode($('online-code').value);
    enter(() => session.watch(code), true);
  });
  $('online-join-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const code = cleanCode($('online-code').value);
    if (code.length !== CODE_LENGTH) {
      $('online-message').textContent = `A room code has ${CODE_LENGTH} letters and numbers.`;
      return;
    }
    enter(() => session.join(code, { name: ownName() }));
  });
  const copy = async (text, done) => {
    try {
      await navigator.clipboard.writeText(text);
      $('online-message').textContent = done;
    } catch {
      // Browsers only allow copying on secure addresses.
      $('online-message').textContent = `Copying is blocked here. Send this: ${text}`;
    }
  };
  $('online-copy-code').addEventListener('click', () => copy(waitingFor, 'Code copied.'));
  $('online-copy-link').addEventListener('click', () => copy(
    `${window.location.origin}/?room=${waitingFor}`, 'Invite link copied.',
  ));
  $('online-close').addEventListener('click', () => dialog.close());
  // Closing the lobby while still waiting gives the room up.
  dialog.addEventListener('close', () => {
    clearInterval(poll);
    if (waitingFor) {
      session.act('leave').catch(() => {});
      drop();
    }
  });
  $('online-accept').addEventListener('click', () => act('accept-draw'));
  $('online-decline').addEventListener('click', () => act('decline-draw'));
  $('online-claim-win').addEventListener('click', () => act('claim-win'));
  $('online-rematch').addEventListener('click', () => act('rematch'));

  return {
    open(code = '') {
      $('online-code').value = cleanCode(code);
      if (!$('online-name').value) $('online-name').value = checkName(load(NAME_KEY)).name ?? '';
      lobby('start');
      if (code) $('online-join').focus();
    },
    // After a reload, or from an invitation in the address.
    arrive() {
      const invited = new URLSearchParams(window.location.search).get('room');
      if (invited) {
        const url = new URL(window.location.href);
        url.searchParams.delete('room');
        window.history.replaceState(null, '', url);
      }
      if (session.resume()) {
        watching = session.watching;
        listen();
      } else if (invited) this.open(invited);
    },
    leave,
    dress,
    // Our own move, already made on the board.
    async moved(entry) {
      match.sent();
      const ply = match.game.history.length - 1;
      const own = match;
      if (!(await act('move', { uci: moveToUci(entry.move), ply })) && match === own) own.refused();
    },
    resign: () => act('resign'),
    offerDraw: () => act('offer-draw'),
    claimDraw: () => act('claim-draw'),
    rematch: () => act('rematch'),
    canMove: () => Boolean(linked && !problem && !watching && match?.canMove()),
    get watching() { return watching; },
    get names() { return match?.state?.names ?? null; },
    // Which game this is, among all that have been played.
    get matchId() { return `online-${match?.state?.code}-${match?.state?.round}`; },
    // The clocks as they stand at this moment, or null. The running one is
    // counted down from the server's latest word.
    get clock() {
      if (!onBoard || !clock) return null;
      const left = { ...clock.left };
      if (clock.running) left[clock.running] = Math.max(0, left[clock.running] - (performance.now() - clock.at));
      return { id: clock.id, left, running: clock.running };
    },
    get active() { return onBoard; },
    get color() { return match?.state?.you ?? null; },
    get opponentLeft() { return match?.state?.opponent === 'left'; },
    // Development aid.
    get debug() { return { state: match?.state ?? null, linked, problem }; },
  };
}
