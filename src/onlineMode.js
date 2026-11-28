// Playing a friend through a room code: the lobby dialog, and the match on the
// board. The rules of the room live on the server.
import { moveToUci } from './engine.js';
import { CODE_LENGTH, cleanCode } from './online/code.js';
import { createMatch } from './online/match.js';
import { createSession } from './online/session.js';

const NAMES = { w: 'White', b: 'Black' };
const $ = (id) => document.getElementById(id);

// view: { begin(game, color), show(game, color, newRound), animate(game) => Promise,
//         ended(), render(), confirm(title, text, yes) => Promise<boolean>, end() }
export function createOnlineMode(view, session = createSession()) {
  let match = null;
  let onBoard = false; // the match has taken over the board
  let linked = true;
  let waitingFor = ''; // the code being waited on, in the lobby
  let problem = '';
  const dialog = $('online');

  // ---------------------------------------------------------------- the lobby

  function lobby(step, message = '') {
    $('online-start').hidden = step !== 'start';
    $('online-waiting').hidden = step !== 'waiting';
    $('online-message').textContent = message;
    if (!dialog.open) dialog.showModal();
  }

  const busy = (yes) => {
    for (const id of ['online-create', 'online-join']) $(id).disabled = yes;
  };

  async function enter(ask) {
    busy(true);
    $('online-message').textContent = '';
    try {
      await ask();
      listen();
    } catch (error) {
      $('online-message').textContent = error.message;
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
    const own = match;
    session.listen({
      onState(state) {
        if (match !== own) return;
        if (state.status === 'waiting') {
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
    const playing = match.state?.status === 'playing' && !problem;
    if (playing && !(await view.confirm('Leave match', 'Leaving now resigns the game.', 'Leave'))) return false;
    if (match.state && !problem) await session.act('leave').catch(() => {});
    drop();
    return true;
  }

  // ---------------------------------------------------------------- the board

  // The note under whose turn it is.
  function note() {
    const { state } = match;
    if (problem) return problem;
    if (!linked) return 'Connection lost. Reconnecting…';
    if (state.opponent === 'left') return 'Your opponent has left.';
    if (state.status === 'playing' && state.opponent === 'away') {
      return state.claimIn ? `Your opponent has disconnected. You can claim the game in ${Math.ceil(state.claimIn / 1000)}s.`
        : 'Your opponent has disconnected.';
    }
    if (state.status === 'playing' && state.drawOffer) {
      return state.drawOffer === state.you ? 'Draw offered. Waiting for an answer.' : 'Your opponent offers a draw.';
    }
    if (state.status === 'over' && state.rematch.length) {
      return state.rematch.includes(state.you) ? 'Waiting for your opponent to accept a rematch.' : 'Your opponent wants a rematch.';
    }
    return '';
  }

  // What the match changes about the buttons and words over the board.
  function dress() {
    const active = onBoard && Boolean(match?.state);
    document.body.classList.toggle('online', active);
    $('online-bar').hidden = !active;
    $('online-rematch').hidden = !active;
    $('to-menu').textContent = active ? 'Leave match' : 'Main menu';
    if (!active) return;
    const { state, game } = match;
    const playing = state.status === 'playing' && !game.result && !problem;
    const mine = game.state.turn === state.you;
    if (!game.result) $('turn-main').textContent = mine ? 'Your move' : "Opponent's move";
    const check = $('turn-detail').textContent;
    $('turn-detail').textContent = [check, `You are ${NAMES[state.you]} · Room ${state.code}`].filter(Boolean).join(' · ');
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
    $('review').hidden = !game.history.length;
  }

  // ---------------------------------------------------------------- controls

  $('online-create').addEventListener('click', () => enter(() => session.create(
    document.querySelector('input[name="online-colour"]:checked').value,
  )));
  $('online-join-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const code = cleanCode($('online-code').value);
    if (code.length !== CODE_LENGTH) {
      $('online-message').textContent = `A room code has ${CODE_LENGTH} letters and numbers.`;
      return;
    }
    enter(() => session.join(code));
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
      if (session.resume()) listen();
      else if (invited) this.open(invited);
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
    canMove: () => Boolean(linked && !problem && match?.canMove()),
    get active() { return onBoard; },
    get color() { return match?.state?.you ?? null; },
    get opponentLeft() { return match?.state?.opponent === 'left'; },
    // Development aid.
    get debug() { return { state: match?.state ?? null, linked, problem }; },
  };
}
