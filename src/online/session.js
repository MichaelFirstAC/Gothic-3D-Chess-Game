// The page's end of an online room: asking the server, listening to it, and
// remembering the seat so that a reload or a dropped connection can take it up
// again. No DOM here.

const KEY = 'gothic-seat';
const CLOSED = 2; // EventSource.CLOSED: it will not try again by itself

export function createSession({
  fetchImpl = (...args) => fetch(...args),
  makeSource = (url) => new EventSource(url),
  // Kept for this tab only, so that two tabs can be two players.
  storage = globalThis.sessionStorage,
} = {}) {
  let seat = null; // { code, token }
  let source = null;

  const remember = (next) => {
    seat = next;
    try {
      if (next) storage.setItem(KEY, JSON.stringify(next));
      else storage.removeItem(KEY);
    } catch { /* storage can be blocked: only reloading is then lost */ }
  };

  async function post(body) {
    let response;
    try {
      response = await fetchImpl('/api/room', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
    } catch {
      throw new Error('The game server could not be reached.');
    }
    const reply = await response.json().catch(() => null);
    if (!reply || (response.ok && !reply.ok && !reply.token)) {
      throw new Error('Online play is not available on this server.');
    }
    if (!response.ok) throw Object.assign(new Error(reply.message || 'The server refused.'), { code: reply.error });
    return reply;
  }

  async function enter(body) {
    const { code, token, color } = await post(body);
    remember({ code, token });
    return { code, color };
  }

  const stopListening = () => {
    source?.close();
    source = null;
  };

  return {
    create: (colour, options = {}) => enter({ ...options, action: 'create', colour }),
    join: (code, options = {}) => enter({ ...options, action: 'join', code }),
    // The seat held before a reload, if any.
    resume() {
      try {
        const saved = JSON.parse(storage.getItem(KEY));
        if (saved?.code && (saved.token || saved.watch)) seat = saved;
      } catch { /* nothing usable was kept */ }
      return Boolean(seat);
    },
    // Takes no seat: only looks on.
    watch(code) {
      remember({ code, watch: 1 });
    },
    // The rooms open to all.
    async lobby() {
      let response;
      try {
        response = await fetchImpl('/api/room/lobby');
      } catch {
        throw new Error('The game server could not be reached.');
      }
      const reply = await response.json().catch(() => null);
      if (!Array.isArray(reply?.rooms)) throw new Error('Online play is not available on this server.');
      return reply.rooms;
    },
    // onState(state), onLink(isUp), and onGone() when the seat no longer exists.
    listen({ onState, onLink, onGone }) {
      stopListening();
      const own = source = makeSource(`/api/room/events?${new URLSearchParams(seat)}`);
      own.onopen = () => onLink(true);
      own.onmessage = ({ data }) => {
        if (source !== own) return;
        onLink(true);
        onState(JSON.parse(data));
      };
      own.onerror = () => {
        if (source !== own) return;
        onLink(false);
        if (own.readyState === CLOSED) onGone();
      };
    },
    act: (action, details = {}) => post({ ...details, ...seat, action }),
    close() {
      stopListening();
      remember(null);
    },
    get code() { return seat?.code ?? ''; },
    get watching() { return Boolean(seat?.watch); },
  };
}
