import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_WATCHERS, createRoomHub } from '../server/rooms.js';
import { createRoomHandler } from '../server/roomRoutes.js';
import { createMatch } from '../src/online/match.js';

const refused = (code) => (error) => error.code === code;

// A hub whose time is set by hand, with two players seated and connected.
function match({ clock = '5+3', listed = false } = {}) {
  const time = { now: 1000 };
  const hub = createRoomHub({ now: () => time.now });
  const host = hub.create('w', { clock, listed });
  const seen = [];
  hub.connect(host.code, host.token, (s) => seen.push(s));
  const guest = hub.join(host.code);
  const leave = hub.connect(guest.code, guest.token, () => {});
  const act = (player, name, details) => hub.act(player.code, player.token, name, details);
  const play = (player, uci) => act(player, 'move', { uci, ply: seen.at(-1).moves.length });
  const wait = (seconds) => {
    time.now += seconds * 1000;
    hub.flags();
  };
  return { hub, host, guest, act, play, wait, leave, last: () => seen.at(-1) };
}

// ------------------------------------------------ clocks

test('online clocks start after White\'s move, add the increment and swap', () => {
  const { host, guest, play, wait, last } = match();
  assert.deepEqual(last().clock, { id: '5+3', left: { w: 300000, b: 300000 }, running: null });
  wait(60);
  play(host, 'e2e4');
  assert.equal(last().clock.running, 'b');
  assert.deepEqual(last().clock.left, { w: 303000, b: 300000 });
  wait(10);
  play(guest, 'e7e5');
  assert.deepEqual(last().clock.left, { w: 303000, b: 293000 });
  assert.equal(last().clock.running, 'w');
});

test('the server ends a game when a flag falls, and takes no late move', () => {
  const { host, guest, act, play, wait, last } = match({ clock: '5+0' });
  play(host, 'e2e4');
  wait(299);
  assert.equal(last().status, 'playing');
  wait(2);
  assert.equal(last().status, 'over');
  assert.deepEqual(last().result, { winner: 'w', reason: 'time' });
  assert.equal(last().clock.left.b, 0);
  assert.equal(last().clock.running, null);
  assert.throws(() => play(guest, 'e7e5'), refused('not_playing'));
  // A rematch starts with full clocks.
  act(host, 'rematch');
  act(guest, 'rematch');
  assert.deepEqual(last().clock, { id: '5+0', left: { w: 300000, b: 300000 }, running: null });
});

test('a move sent after time is up is too late, even before anyone has looked', () => {
  const time = { now: 0 };
  const hub = createRoomHub({ now: () => time.now });
  const host = hub.create('w', { clock: '5+0' });
  const guest = hub.join(host.code);
  hub.act(host.code, host.token, 'move', { uci: 'e2e4', ply: 0 });
  time.now = 301000;
  assert.throws(() => hub.act(guest.code, guest.token, 'move', { uci: 'e7e5', ply: 1 }), refused('not_playing'));
});

test('the clock runs on while a player is away, and a game may have no clock', () => {
  const timed = match({ clock: '5+0' });
  timed.play(timed.host, 'e2e4');
  timed.leave();
  timed.wait(100);
  assert.equal(timed.last().clock.running, 'b');
  timed.hub.refresh();
  assert.equal(timed.last().clock.left.b, 200000);
  assert.equal(match({ clock: 'none' }).last().clock, null);
  assert.equal(match({ clock: 'nonsense' }).last().clock, null);
});

// ------------------------------------------------ the lobby

test('only listed rooms with someone there are in the lobby, with no secrets', () => {
  const hub = createRoomHub();
  const hidden = hub.create('w');
  hub.connect(hidden.code, hidden.token, () => {});
  const open = hub.create('w', { listed: true, clock: '10+0' });
  assert.deepEqual(hub.lobby(), [], 'nobody is connected yet');
  const leave = hub.connect(open.code, open.token, () => {});
  assert.deepEqual(hub.lobby(), [{
    code: open.code, status: 'waiting', open: 'b', names: { w: '', b: '' }, clock: '10+0', move: 1, watchers: 0,
  }]);
  assert.ok(!JSON.stringify(hub.lobby()).includes(open.token));
  const guest = hub.join(open.code);
  assert.equal(hub.lobby()[0].status, 'playing');
  assert.equal(hub.lobby()[0].open, null);
  hub.act(guest.code, guest.token, 'resign');
  assert.deepEqual(hub.lobby(), [], 'a finished game is not offered');
  leave();
});

test('"listed" has to be said outright', () => {
  const hub = createRoomHub();
  const room = hub.create('w', { listed: 'yes' });
  hub.connect(room.code, room.token, () => {});
  assert.deepEqual(hub.lobby(), []);
});

// ------------------------------------------------ onlookers

test('an onlooker sees the game as it goes, and can do nothing to it', () => {
  const { hub, host, play, last } = match();
  const seen = [];
  const stop = hub.watch(host.code.toLowerCase(), (s) => seen.push(s));
  assert.equal(seen.at(-1).you, null);
  assert.equal(last().watchers, 1);
  play(host, 'd2d4');
  assert.deepEqual(seen.at(-1).moves, ['d2d4']);
  assert.deepEqual(seen.at(-1).players, { w: 'here', b: 'here' });
  assert.throws(() => hub.act(host.code, undefined, 'resign'), refused('not_seated'));
  assert.throws(() => hub.act(host.code, 'guess', 'resign'), refused('not_seated'));
  stop();
  assert.equal(last().watchers, 0);
});

test('onlookers are limited, and told when the room closes', () => {
  const { hub, host, guest, act } = match();
  const seen = [];
  for (let i = 0; i < MAX_WATCHERS; i++) hub.watch(host.code, (s) => seen.push(s));
  assert.throws(() => hub.watch(host.code, () => {}), refused('too_many'));
  assert.throws(() => hub.watch('ZZZZZZ', () => {}), refused('no_room'));
  act(host, 'leave');
  act(guest, 'leave');
  assert.equal(seen.at(-1).status, 'closed');
  assert.equal(hub.size, 0);
});

test('the page of an onlooker follows along and never has a move', async () => {
  const shown = [];
  const view = createMatch({ show: () => shown.push('show'), animate: async () => shown.push('move'), ended: () => {}, changed: () => {} });
  const state = (moves) => ({ round: 1, you: null, status: 'playing', moves, result: null });
  await view.receive(state([]));
  assert.ok(!view.canMove());
  await view.receive(state(['e2e4']));
  assert.ok(!view.canMove());
  assert.deepEqual(shown, ['show', 'move']);
});

test('the lobby is served, and watching is limited like joining', async () => {
  const hub = createRoomHub();
  const handler = createRoomHandler({ hub, allowWatch: () => false });
  const ask = async (url) => {
    const res = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
    await handler({ method: 'GET', url, headers: {}, socket: {} }, res);
    return res;
  };
  assert.deepEqual((await ask('/lobby')).body, { rooms: [] });
  assert.equal((await ask('/events?code=ABCDEF&watch=1')).statusCode, 429);
});
