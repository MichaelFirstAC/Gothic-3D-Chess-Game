import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ABANDON_MS, IDLE_MS, createRoomHub } from '../server/rooms.js';
import { createRoomHandler } from '../server/roomRoutes.js';
import { createGameServer } from '../server/serve.js';
import { CODE_ALPHABET, CODE_LENGTH, cleanCode } from '../src/online/code.js';

// A room with both players connected. `seen` holds what each has been told.
function match({ hub = createRoomHub(), colour = 'w' } = {}) {
  const host = hub.create(colour);
  const seen = { host: [], guest: [] };
  const closeHost = hub.connect(host.code, host.token, (s) => seen.host.push(s));
  const guest = hub.join(host.code);
  const closeGuest = hub.connect(guest.code, guest.token, (s) => seen.guest.push(s));
  const last = (who) => seen[who].at(-1);
  const act = (player, name, details) => hub.act(player.code, player.token, name, details);
  // Moves by whoever's turn it is.
  const play = (...moves) => {
    for (const uci of moves) {
      const ply = last('host').moves.length;
      const mover = (ply % 2 ? 'b' : 'w') === last('host').you ? host : guest;
      act(mover, 'move', { uci, ply });
    }
  };
  return { hub, host, guest, last, act, play, closeHost, closeGuest };
}

const refused = (code) => (error) => error.code === code;

test('codes are short, plainly readable and forgiving to type', () => {
  const { code } = createRoomHub().create();
  assert.equal(code.length, CODE_LENGTH);
  assert.ok([...code].every((ch) => CODE_ALPHABET.includes(ch)));
  assert.doesNotMatch(CODE_ALPHABET, /[01OIL]/);
  assert.equal(cleanCode(' k7m-2qd '), 'K7M2QD');
});

test('a room waits for one friend, who takes the other colour, and then is full', () => {
  const hub = createRoomHub();
  const host = hub.create('b');
  const seen = [];
  hub.connect(host.code, host.token, (s) => seen.push(s));
  assert.equal(seen.at(-1).status, 'waiting');
  assert.equal(seen.at(-1).opponent, 'none');
  const guest = hub.join(host.code.toLowerCase());
  assert.equal(guest.color, 'w');
  assert.notEqual(guest.token, host.token);
  assert.equal(seen.at(-1).status, 'playing');
  assert.throws(() => hub.join(host.code), refused('room_full'));
  assert.throws(() => hub.join('ZZZZZZ'), refused('no_room'));
  assert.throws(() => hub.connect(host.code, 'guess', () => {}), refused('not_seated'));
});

test('what a player is sent never holds either secret', () => {
  const { host, guest, last } = match();
  const sent = JSON.stringify([last('host'), last('guest')]);
  assert.ok(!sent.includes(host.token) && !sent.includes(guest.token));
});

test('the server allows only legal moves, each by its own player in turn', () => {
  const { host, guest, last, act } = match();
  assert.throws(() => act(guest, 'move', { uci: 'e7e5', ply: 0 }), refused('out_of_turn'));
  assert.throws(() => act(host, 'move', { uci: 'e2e5', ply: 0 }), refused('illegal'));
  assert.throws(() => act(host, 'move', { uci: null, ply: 0 }), refused('illegal'));
  act(host, 'move', { uci: 'e2e4', ply: 0 });
  assert.deepEqual(last('guest').moves, ['e2e4']);
  assert.throws(() => act(host, 'move', { uci: 'd2d4', ply: 1 }), refused('out_of_turn'));
  // A move meant for an earlier position is not played now.
  assert.throws(() => act(guest, 'move', { uci: 'e7e5', ply: 0 }), refused('out_of_turn'));
  assert.throws(() => act(host, 'constructor'), refused('unknown_action'));
});

test('checkmate ends the game, and nothing more can be played', () => {
  const { last, play, host, act } = match();
  play('f2f3', 'e7e5', 'g2g4', 'd8h4');
  assert.equal(last('host').status, 'over');
  assert.deepEqual(last('guest').result, { winner: 'b', reason: 'checkmate' });
  assert.throws(() => act(host, 'resign'), refused('not_playing'));
});

test('a draw can be offered once per position, accepted, declined or moved past', () => {
  const { host, guest, last, act } = match();
  act(host, 'offer-draw');
  assert.equal(last('guest').drawOffer, 'w');
  assert.throws(() => act(host, 'accept-draw'), refused('no_offer'), 'not your own offer');
  act(guest, 'decline-draw');
  assert.equal(last('host').drawOffer, null);
  assert.throws(() => act(host, 'offer-draw'), refused('already_offered'));
  act(host, 'move', { uci: 'e2e4', ply: 0 });
  act(host, 'offer-draw');
  act(guest, 'move', { uci: 'e7e5', ply: 1 });
  assert.equal(last('host').drawOffer, null, 'moving declines');
  act(host, 'offer-draw');
  act(guest, 'offer-draw');
  assert.equal(last('host').result.reason, 'mutual agreement', 'two offers agree');
});

test('repetition can be claimed by the player to move', () => {
  const { host, guest, act, play, last } = match();
  assert.throws(() => act(host, 'claim-draw'), refused('no_claim'));
  for (let i = 0; i < 2; i++) play('g1f3', 'g8f6', 'f3g1', 'f6g8');
  assert.throws(() => act(guest, 'claim-draw'), refused('no_claim'));
  act(host, 'claim-draw');
  assert.equal(last('guest').result.reason, 'threefold repetition');
});

test('a rematch needs both players, and they change colours', () => {
  const { host, guest, act, last, play } = match();
  assert.throws(() => act(host, 'rematch'), refused('not_over'));
  act(guest, 'resign');
  act(host, 'rematch');
  assert.deepEqual(last('guest').rematch, ['w']);
  assert.equal(last('host').round, 1);
  act(guest, 'rematch');
  assert.equal(last('host').round, 2);
  assert.equal(last('host').you, 'b');
  assert.equal(last('guest').you, 'w');
  assert.deepEqual(last('host').moves, []);
  play('e2e4');
  assert.deepEqual(last('host').moves, ['e2e4']);
});

test('leaving gives up the game, and an empty room is closed', () => {
  const { hub, host, guest, act, last } = match();
  act(guest, 'leave');
  assert.deepEqual(last('host').result, { winner: 'w', reason: 'resignation' });
  assert.equal(last('host').opponent, 'left');
  assert.throws(() => act(host, 'rematch'), refused('opponent_left'));
  act(host, 'leave');
  assert.equal(hub.size, 0);
});

test('a dropped player can return; one gone too long can be claimed against', () => {
  let time = 1000;
  const hub = createRoomHub({ now: () => time });
  const game = match({ hub });
  game.play('e2e4');
  game.closeGuest();
  assert.equal(game.last('host').opponent, 'away');
  assert.equal(game.last('host').claimIn, ABANDON_MS);
  assert.throws(() => game.act(game.host, 'claim-win'), refused('no_claim'));
  const again = [];
  const close = hub.connect(game.guest.code, game.guest.token, (s) => again.push(s));
  assert.deepEqual(again.at(-1).moves, ['e2e4'], 'the game is as it was left');
  assert.equal(game.last('host').opponent, 'here');
  close();
  time += ABANDON_MS;
  hub.refresh();
  assert.equal(game.last('host').claimIn, 0);
  game.act(game.host, 'claim-win');
  assert.deepEqual(game.last('host').result, { winner: 'w', reason: 'abandonment' });
});

test('forgotten rooms are cleared away, and the number of rooms is limited', () => {
  let time = 0;
  const hub = createRoomHub({ now: () => time, maxRooms: 2 });
  const kept = hub.create();
  const close = hub.connect(kept.code, kept.token, () => {});
  hub.create();
  assert.throws(() => hub.create(), refused('full'));
  time += IDLE_MS + 1;
  hub.refresh();
  assert.equal(hub.size, 1, 'a room someone is in is not cleared');
  close();
  time += IDLE_MS + 1;
  hub.refresh();
  assert.equal(hub.size, 0);
});

// ------------------------------------------------ over a real connection

async function serving(work) {
  const server = createGameServer({ root: process.cwd() });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await work(base);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const send = async (base, body, headers = {}) => {
  const response = await fetch(`${base}/api/room`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
};

// Reads the room's stream one state at a time.
async function listen(base, { code, token }) {
  const stop = new AbortController();
  const response = await fetch(`${base}/api/room/events?code=${code}&token=${token}`, { signal: stop.signal });
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  return {
    async until(wanted) {
      for (;;) {
        const events = text.split('\n\n');
        text = events.pop();
        for (let i = 0; i < events.length; i++) {
          if (!events[i].startsWith('data: ')) continue;
          const state = JSON.parse(events[i].slice(6));
          if (wanted(state)) {
            text = [...events.slice(i + 1), text].join('\n\n');
            return state;
          }
        }
        const { value, done } = await reader.read();
        assert.ok(!done, 'the stream ended early');
        text += value;
      }
    },
    close: () => stop.abort(),
  };
}

test('two players can meet and move through the running server', async () => {
  await serving(async (base) => {
    const { body: host } = await send(base, { action: 'create', colour: 'w' });
    const watching = await listen(base, host);
    const { body: guest } = await send(base, { action: 'join', code: host.code });
    await watching.until((s) => s.status === 'playing');
    const other = await listen(base, guest);
    await watching.until((s) => s.opponent === 'here');
    assert.equal((await send(base, { ...host, action: 'move', uci: 'e2e4', ply: 0 })).status, 200);
    assert.deepEqual((await other.until((s) => s.moves.length === 1)).moves, ['e2e4']);
    const bad = await send(base, { ...guest, action: 'move', uci: 'e7e4', ply: 1 });
    assert.deepEqual([bad.status, bad.body.error], [400, 'illegal']);
    other.close();
    await watching.until((s) => s.opponent === 'away');
    watching.close();
  });
});

test('calls from other sites and strangers are refused', async () => {
  await serving(async (base) => {
    assert.equal((await send(base, { action: 'create' }, { origin: 'https://elsewhere.example' })).status, 403);
    assert.equal((await send(base, { action: 'join', code: 'ABCDEF' })).status, 404);
    assert.equal((await fetch(`${base}/api/room/events?code=ABCDEF&token=x`)).status, 404);
    assert.equal((await fetch(`${base}/api/room`)).status, 405);
    // Nothing outside the served folder can be asked for.
    assert.equal((await fetch(`${base}/..%2f..%2fWindows%2fwin.ini`)).status, 404);
  });
});

test('making rooms over and over is slowed down', async () => {
  const handler = createRoomHandler({ allowCreate: () => false });
  const res = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
  await handler({
    method: 'POST', url: '/', body: { action: 'create' }, headers: { 'content-type': 'application/json' }, socket: {},
  }, res);
  assert.equal(res.statusCode, 429);
});
