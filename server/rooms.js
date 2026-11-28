// Online rooms. The server is the referee: it keeps each game, checks every
// move with the same rules engine the browser uses, and tells both players what
// stands. Rooms live in this process's memory. No HTTP here.
import { randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Game, moveToUci, uciToMove } from '../src/engine.js';
import { CODE_ALPHABET, CODE_LENGTH, cleanCode } from '../src/online/code.js';
import { HttpError } from './http.js';

const MINUTE = 60 * 1000;
// A room nobody is connected to is forgotten after this long.
export const IDLE_MS = 30 * MINUTE;
// How long an opponent must be gone before the game can be claimed.
export const ABANDON_MS = MINUTE;
export const MAX_ROOMS = 500;
const MAX_STREAMS = 4; // open at once for one seat

const other = (color) => (color === 'w' ? 'b' : 'w');
const refuse = (status, code, message) => new HttpError(status, code, message);

const randomCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

function sameToken(a, b) {
  const [x, y] = [Buffer.from(String(a)), Buffer.from(String(b))];
  return x.length === y.length && timingSafeEqual(x, y);
}

const newSeat = (token, now) => ({ token, streams: new Set(), awaySince: now, left: false });

export function createRoomHub({
  now = Date.now, makeCode = randomCode, makeToken = randomUUID, maxRooms = MAX_ROOMS, coin = () => randomInt(2),
} = {}) {
  const rooms = new Map();

  function sweep() {
    for (const [code, room] of rooms) {
      const seats = Object.values(room.seats).filter(Boolean);
      const empty = seats.every((seat) => !seat.streams.size);
      if (empty && now() - Math.max(...seats.map((seat) => seat.awaySince)) > IDLE_MS) rooms.delete(code);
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

  // All a player needs to know. It is sent whole every time, so that nothing is
  // lost when a connection drops.
  function snapshot(room, color) {
    const opponent = room.seats[other(color)];
    let presence = 'none';
    if (opponent) presence = opponent.left ? 'left' : opponent.streams.size ? 'here' : 'away';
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
    };
  }

  function tell(room) {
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
      if (!rest || rest.left) rooms.delete(room.code);
    },
  };

  return {
    // `colour` is the creator's: 'w', 'b' or 'random'.
    create(colour = 'random') {
      sweep();
      if (rooms.size >= maxRooms) throw refuse(503, 'full', 'The server has no space for another room just now.');
      const color = colour === 'w' || colour === 'b' ? colour : ['w', 'b'][coin()];
      let code = makeCode();
      while (rooms.has(code)) code = makeCode();
      const token = makeToken();
      const seats = { w: null, b: null, [color]: newSeat(token, now()) };
      rooms.set(code, { code, seats, game: new Game(), round: 1, drawOffer: null, offered: {}, rematch: new Set() });
      return { code, token, color };
    },

    join(code) {
      sweep();
      const room = find(code);
      const color = ['w', 'b'].find((c) => !room.seats[c]);
      if (!color) throw refuse(409, 'room_full', 'That room already has two players.');
      const token = makeToken();
      room.seats[color] = newSeat(token, now());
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

    act(code, token, name, details = {}) {
      const { room, color } = seated(code, token);
      if (!Object.hasOwn(actions, name)) throw refuse(400, 'unknown_action', 'Unknown action.');
      actions[name](room, color, details);
      tell(room);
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
