// Online rooms. The server is the referee: it keeps each game, checks every
// move with the same rules engine the browser uses, and tells both players what
// stands. Rooms live in this process's memory. No HTTP here.
import { randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { createClock } from '../src/clock.js';
import { Game, moveToUci, uciToMove } from '../src/engine.js';
import { CODE_ALPHABET, CODE_LENGTH, cleanCode } from '../src/online/code.js';
import { checkName } from '../src/online/names.js';
import { HttpError } from './http.js';

const MINUTE = 60 * 1000;
// A room nobody is connected to is forgotten after this long.
export const IDLE_MS = 30 * MINUTE;
// How long an opponent must be gone before the game can be claimed.
export const ABANDON_MS = MINUTE;
export const MAX_ROOMS = 500;
const MAX_STREAMS = 4; // open at once for one seat
export const MAX_WATCHERS = 20; // looking on at one room
const LOBBY_LIMIT = 50; // rooms shown in the lobby at once

const other = (color) => (color === 'w' ? 'b' : 'w');
const refuse = (status, code, message) => new HttpError(status, code, message);

const randomCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

function sameToken(a, b) {
  const [x, y] = [Buffer.from(String(a)), Buffer.from(String(b))];
  return x.length === y.length && timingSafeEqual(x, y);
}

const newSeat = (token, now, name) => ({ token, name, streams: new Set(), awaySince: now, left: false });

function allowedName(raw) {
  const { name, error } = checkName(raw);
  if (error) throw refuse(400, 'bad_name', error);
  return name;
}

export function createRoomHub({
  now = Date.now, makeCode = randomCode, makeToken = randomUUID, maxRooms = MAX_ROOMS, coin = () => randomInt(2),
} = {}) {
  const rooms = new Map();

  // A room is closed, and anyone looking on is told.
  function remove(room) {
    rooms.delete(room.code);
    if (!room.watchers.size) return;
    const state = { ...snapshot(room, null), status: 'closed' };
    for (const send of room.watchers) send(state);
    room.watchers.clear();
  }

  function sweep() {
    for (const room of rooms.values()) {
      const seats = Object.values(room.seats).filter(Boolean);
      const empty = seats.every((seat) => !seat.streams.size);
      if (empty && now() - Math.max(...seats.map((seat) => seat.awaySince)) > IDLE_MS) remove(room);
    }
  }

  function find(code) {
    const room = rooms.get(cleanCode(code));
    if (!room) throw refuse(404, 'no_room', 'There is no room with that code. It may have closed.');
    return room;
  }

  // The room and the colour that `token` sits at.
  function seated(code, token) {
    const room = find(code);
    const color = ['w', 'b'].find((c) => room.seats[c] && sameToken(room.seats[c].token, token));
    if (!color) throw refuse(403, 'not_seated', 'That seat is not yours.');
    return { room, color, seat: room.seats[color] };
  }

  const status = (room) => {
    if (!room.seats.w || !room.seats.b) return 'waiting';
    return room.game.result ? 'over' : 'playing';
  };

  // Charges the running clock and starts the right one. Clocks start once White
  // has moved, and run on whether or not the player is connected. Returns true
  // if this is when a flag fell.
  function keepTime(room) {
    const { clock, game } = room;
    if (!clock) return false;
    const running = () => (
      status(room) === 'playing' && game.history.length ? game.state.turn : null);
    clock.tick(now(), running());
    const out = clock.flagged();
    if (!out || game.result) return false;
    game.timeout(out);
    room.drawOffer = null;
    clock.tick(now(), null);
    return true;
  }

  const presenceOf = (seat) => (!seat ? 'none' : seat.left ? 'left' : seat.streams.size ? 'here' : 'away');

  // All that a player, or with no colour an onlooker, needs to know. It is sent
  // whole every time, so that nothing is lost when a connection drops.
  function snapshot(room, color) {
    const opponent = color ? room.seats[other(color)] : null;
    const presence = color ? presenceOf(opponent) : 'none';
    return {
      code: room.code,
      you: color,
      round: room.round,
      status: status(room),
      moves: room.game.history.map((entry) => moveToUci(entry.move)),
      result: room.game.result,
      drawOffer: room.drawOffer,
      rematch: [...room.rematch],
      opponent: presence,
      // Milliseconds until the game can be claimed from an opponent who is gone.
      claimIn: presence === 'away' && status(room) === 'playing'
        ? Math.max(0, ABANDON_MS - (now() - opponent.awaySince)) : null,
      players: { w: presenceOf(room.seats.w), b: presenceOf(room.seats.b) },
      // Nicknames, empty where none was given.
      names: { w: room.seats.w?.name ?? '', b: room.seats.b?.name ?? '' },
      watchers: room.watchers.size,
      clock: room.clock && { id: room.clock.id, left: room.clock.left, running: room.clock.running },
    };
  }

  function tell(room) {
    keepTime(room);
    if (room.watchers.size) {
      const seen = snapshot(room, null);
      for (const send of room.watchers) send(seen);
    }
    for (const color of ['w', 'b']) {
      const seat = room.seats[color];
      if (!seat?.streams.size) continue;
      const state = snapshot(room, color);
      for (const send of seat.streams) send(state);
    }
  }

  const actions = {
    move(room, color, { uci, ply }) {
      if (status(room) !== 'playing') throw refuse(409, 'not_playing', 'No game is being played.');
      const { game } = room;
      // `ply` guards against a move meant for a position that has passed.
      if (game.state.turn !== color || ply !== game.history.length) {
        throw refuse(409, 'out_of_turn', 'It is not your turn.');
      }
      const move = typeof uci === 'string' && uciToMove(game.state, uci, game.moves);
      if (!move) throw refuse(400, 'illegal', 'That move is not legal.');
      game.play(move.from, move.to, move.promotion);
      room.clock?.moved(color);
      // Moving on is an answer to the other player's offer.
      if (room.drawOffer === other(color) || game.result) room.drawOffer = null;
    },
    resign(room, color) {
      if (status(room) !== 'playing') throw refuse(409, 'not_playing', 'No game is being played.');
      room.game.resign(color);
      room.drawOffer = null;
    },
    'offer-draw'(room, color) {
      if (status(room) !== 'playing') throw refuse(409, 'not_playing', 'No game is being played.');
      if (room.drawOffer === other(color)) {
        actions['accept-draw'](room, color);
        return;
      }
      // Once for each position, so that an offer cannot be used to pester.
      if (room.drawOffer || room.offered[color] === room.game.history.length) {
        throw refuse(409, 'already_offered', 'You have already offered a draw here.');
      }
      room.offered[color] = room.game.history.length;
      room.drawOffer = color;
    },
    'accept-draw'(room, color) {
      if (status(room) !== 'playing' || room.drawOffer !== other(color)) {
        throw refuse(409, 'no_offer', 'There is no draw offer to answer.');
      }
      room.game.agreeDraw();
      room.drawOffer = null;
    },
    'decline-draw'(room, color) {
      if (room.drawOffer !== other(color)) throw refuse(409, 'no_offer', 'There is no draw offer to answer.');
      room.drawOffer = null;
    },
    'claim-draw'(room, color) {
      const [claim] = status(room) === 'playing' && room.game.state.turn === color ? room.game.drawClaims() : [];
      if (!claim) throw refuse(409, 'no_claim', 'A draw cannot be claimed now.');
      room.game.claimDraw(claim);
      room.drawOffer = null;
    },
    'claim-win'(room, color) {
      const { claimIn } = snapshot(room, color);
      if (claimIn !== 0) throw refuse(409, 'no_claim', 'Your opponent has not been gone long enough.');
      room.game.result = { winner: color, reason: 'abandonment' };
      room.drawOffer = null;
    },
    rematch(room, color) {
      if (status(room) !== 'over') throw refuse(409, 'not_over', 'The game is not over.');
      if (room.seats[other(color)].left) throw refuse(409, 'opponent_left', 'Your opponent has left.');
      room.rematch.add(color);
      if (room.rematch.size < 2) return;
      // Both want another: colours change over.
      room.seats = { w: room.seats.b, b: room.seats.w };
      room.game = new Game();
      room.clock = room.clock && createClock(room.clock.id);
      room.round++;
      room.rematch.clear();
      room.offered = {};
      room.drawOffer = null;
    },
    leave(room, color) {
      const seat = room.seats[color];
      if (status(room) === 'playing') room.game.resign(color);
      seat.left = true;
      seat.streams.clear();
      room.rematch.clear();
      room.drawOffer = null;
      const rest = room.seats[other(color)];
      if (!rest || rest.left) remove(room);
    },
  };

  return {
    // `colour` is the creator's: 'w', 'b' or 'random'. `clock` names the clocks,
    // and a listed room is shown to everyone in the lobby.
    create(colour = 'random', { clock = 'none', listed = false, name } = {}) {
      const nickname = allowedName(name);
      sweep();
      if (rooms.size >= maxRooms) throw refuse(503, 'full', 'The server has no space for another room just now.');
      const color = colour === 'w' || colour === 'b' ? colour : ['w', 'b'][coin()];
      let code = makeCode();
      while (rooms.has(code)) code = makeCode();
      const token = makeToken();
      const seats = { w: null, b: null, [color]: newSeat(token, now(), nickname) };
      rooms.set(code, {
        code, seats, game: new Game(), round: 1, drawOffer: null, offered: {}, rematch: new Set(),
        clock: createClock(clock), listed: listed === true, watchers: new Set(), made: now(),
      });
      return { code, token, color };
    },

    join(code, { name } = {}) {
      const nickname = allowedName(name);
      sweep();
      const room = find(code);
      const color = ['w', 'b'].find((c) => !room.seats[c]);
      if (!color) throw refuse(409, 'room_full', 'That room already has two players.');
      const token = makeToken();
      room.seats[color] = newSeat(token, now(), nickname);
      tell(room);
      return { code: room.code, token, color };
    },

    // Sends the room's state to `send` now and after every change. Returns a
    // function that closes the connection.
    connect(code, token, send) {
      const { room, seat } = seated(code, token);
      if (seat.streams.size >= MAX_STREAMS) throw refuse(429, 'too_many', 'This game is open too many times.');
      seat.left = false;
      seat.streams.add(send);
      tell(room);
      return () => {
        if (!seat.streams.delete(send) || seat.streams.size) return;
        seat.awaySince = now();
        tell(room);
      };
    },

    // Looks on without a seat. Returns a function that stops.
    watch(code, send) {
      const room = find(code);
      if (room.watchers.size >= MAX_WATCHERS) throw refuse(429, 'too_many', 'Too many people are watching that game.');
      room.watchers.add(send);
      tell(room);
      return () => {
        if (room.watchers.delete(send)) tell(room);
      };
    },

    // The listed rooms with something to offer: a seat to take, or a game to
    // watch. Those waiting come first, then the newest.
    lobby() {
      sweep();
      return [...rooms.values()]
        .filter((room) => room.listed && status(room) !== 'over'
          && Object.values(room.seats).some((seat) => seat?.streams.size))
        .sort((a, b) => (status(a) === status(b) ? b.made - a.made : status(a) === 'waiting' ? -1 : 1))
        .slice(0, LOBBY_LIMIT)
        .map((room) => ({
          code: room.code,
          status: status(room),
          // The colour still to be taken, if any.
          open: ['w', 'b'].find((c) => !room.seats[c]) ?? null,
          names: { w: room.seats.w?.name ?? '', b: room.seats.b?.name ?? '' },
          clock: room.clock?.id ?? 'none',
          move: room.game.state.fullmove,
          watchers: room.watchers.size,
        }));
    },

    act(code, token, name, details = {}) {
      const { room, color } = seated(code, token);
      if (!Object.hasOwn(actions, name)) throw refuse(400, 'unknown_action', 'Unknown action.');
      // A move that arrives after the flag has fallen is too late.
      if (keepTime(room)) tell(room);
      actions[name](room, color, details);
      tell(room);
    },

    // Ends the games whose time has run out. Called often.
    flags() {
      for (const room of rooms.values()) if (keepTime(room)) tell(room);
    },

    // Sends everyone the time left to wait, as it passes.
    refresh() {
      sweep();
      for (const room of rooms.values()) {
        if (status(room) === 'playing' && Object.values(room.seats).some((seat) => !seat.streams.size)) tell(room);
      }
    },

    get size() { return rooms.size; },
  };
}
