// The HTTP face of the online rooms, mounted at /api/room.
//   POST /api/room          { action, ... }   create, join or act in a game
//   GET  /api/room/events   ?code=&token=     a stream of the room's state
//   GET  /api/room/events   ?code=&watch=1    the same, for an onlooker
//   GET  /api/room/lobby                      the rooms open to all
// It needs a process that stays running and keeps its memory, so it is not one
// of the serverless functions in api/.
import { HttpError, clientAddress, createRateLimiter, isCrossSite, readJson, sendError, sendJson } from './http.js';
import { createRoomHub } from './rooms.js';

const MAX_BODY_BYTES = 2048;
const HEARTBEAT_MS = 20000;
const REFRESH_MS = 5000;
const FLAG_MS = 200;

export function createRoomHandler({
  hub = createRoomHub(),
  // Limits on making rooms and on guessing codes, for each address.
  allowCreate = createRateLimiter({ max: 12, windowMs: 10 * 60 * 1000 }),
  allowJoin = createRateLimiter({ max: 30, windowMs: 5 * 60 * 1000 }),
  // Watching also tries a code. A dropped connection tries again by itself.
  allowWatch = createRateLimiter({ max: 90, windowMs: 5 * 60 * 1000 }),
  log = console.error,
} = {}) {
  setInterval(() => hub.refresh(), REFRESH_MS).unref?.();
  setInterval(() => hub.flags(), FLAG_MS).unref?.();

  function stream(req, res, query) {
    let close = null;
    let open = false;
    // Held back until the seat is accepted, so that a refusal is a plain error.
    const waiting = [];
    const write = (state) => res.write(`data: ${JSON.stringify(state)}\n\n`);
    const send = (state) => (open ? write(state) : waiting.push(state));
    if (query.get('watch')) {
      if (!allowWatch(clientAddress(req))) throw new HttpError(429, 'rate_limited', 'Too many tries. Wait a few minutes.');
      close = hub.watch(query.get('code'), send);
    } else close = hub.connect(query.get('code'), query.get('token'), send);
    res.statusCode = 200;
    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    res.setHeader('cache-control', 'no-store, no-transform');
    res.setHeader('x-accel-buffering', 'no');
    // How soon the browser tries again if the connection drops.
    res.write('retry: 2000\n\n');
    open = true;
    waiting.splice(0).forEach(write);
    const beat = setInterval(() => res.write(': still here\n\n'), HEARTBEAT_MS);
    res.on('close', () => {
      clearInterval(beat);
      close();
    });
  }

  async function post(req, res) {
    if (isCrossSite(req)) throw new HttpError(403, 'cross_site', 'Requests from other sites are not allowed.');
    if (!String(req.headers['content-type']).startsWith('application/json')) {
      throw new HttpError(415, 'bad_content_type', 'Send JSON.');
    }
    const body = await readJson(req, MAX_BODY_BYTES);
    const { action } = body ?? {};
    const tooMany = () => new HttpError(429, 'rate_limited', 'Too many tries. Wait a few minutes.');
    if (action === 'create') {
      if (!allowCreate(clientAddress(req))) throw tooMany();
      sendJson(res, 200, hub.create(body.colour, { clock: body.clock, listed: body.listed, name: body.name }));
    } else if (action === 'join') {
      if (!allowJoin(clientAddress(req))) throw tooMany();
      sendJson(res, 200, hub.join(body.code, { name: body.name }));
    } else {
      hub.act(body.code, body.token, action, { uci: body.uci, ply: body.ply });
      sendJson(res, 200, { ok: true });
    }
  }

  return async function handler(req, res) {
    try {
      // The mount point has been taken off the front of the address.
      const url = new URL(req.url, 'http://room');
      if (req.method === 'GET' && url.pathname === '/events') stream(req, res, url.searchParams);
      else if (req.method === 'GET' && url.pathname === '/lobby') sendJson(res, 200, { rooms: hub.lobby() });
      else if (req.method === 'POST' && url.pathname === '/') await post(req, res);
      else sendJson(res, 405, { error: 'method_not_allowed', message: 'Not supported.' });
    } catch (error) {
      if (error instanceof HttpError) sendError(res, error);
      else {
        log('room: unexpected error:', error);
        sendJson(res, 500, { error: 'internal', message: 'The room service failed.' });
      }
    }
  };
}

export default createRoomHandler();
