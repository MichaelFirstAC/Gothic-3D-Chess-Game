// The list of past matches: go over any of them in the Inquisition or on the
// analysis board, take them away as PGN, or bring games in.
import { levelOf } from './computer/levels.js';
import { MATCHES_KEY, MATCH_LIMIT, addMatch, outcomeText, playersOf, readMatches, removeMatch } from './matches.js';
import { MAX_PGN_BYTES, matchToPgn, pgnToMatch, splitPgn } from './pgn.js';
import { load, save } from './storage.js';

const $ = (id) => document.getElementById(id);

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export const matchPlayers = (match) => playersOf(match, match.level ? levelOf(match.level).name : '');

const when = (date) => new Date(date).toLocaleString(undefined, {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

// view: { review(match), analyse(match), reviewCurrent(), import(),
//         current() => true when an unfinished game can be reviewed }
export function createMatchesDialog(view) {
  const dialog = $('matches');
  let doomed = null; // the match whose Delete has been pressed once

  function say(message, text = null) {
    $('matches-message').textContent = message;
    // Shown to be selected by hand where copying is not allowed.
    $('matches-text').hidden = text === null;
    $('matches-text').value = text ?? '';
    if (text !== null) $('matches-text').select();
  }

  async function copy(match) {
    const pgn = matchToPgn(match, matchPlayers(match));
    try {
      await navigator.clipboard.writeText(pgn);
      say('PGN copied.');
    } catch {
      say('Copying is blocked here. Select the text below and copy it.', pgn);
    }
  }

  // Hands the person a file to keep.
  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/x-chess-pgn' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(`Saving ${name}.`);
  }

  const fileDate = (date) => new Date(date).toISOString().slice(0, 10);

  // Adds the games in a PGN file. One already in the list is brought up to date.
  async function restore(file) {
    if (file.size > MAX_PGN_BYTES) return say('That file is too large (2 MB at most).');
    const games = splitPgn(await file.text()).slice(0, MATCH_LIMIT);
    let list = readMatches(load(MATCHES_KEY));
    let added = 0;
    let skipped = 0;
    // The last in the file goes in first, so that the file keeps its order.
    games.reverse().forEach((text, i) => {
      try {
        list = addMatch(list, pgnToMatch(text, { id: `file-${Date.now().toString(36)}-${i}`, date: Date.now() }));
        added += 1;
      } catch {
        skipped += 1;
      }
    });
    list.sort((a, b) => b.date - a.date);
    save(MATCHES_KEY, list);
    render();
    const left = skipped ? ` ${skipped} could not be read.` : '';
    return say(added ? `Loaded ${added} ${added === 1 ? 'game' : 'games'}.${left}` : 'No games could be read from that file.');
  }

  function row(match) {
    const players = matchPlayers(match);
    const item = element('li');
    const moves = Math.ceil(match.moves.length / 2);
    const about = element('div', 'match-about');
    about.append(
      element('strong', '', `${players.w} vs ${players.b}`),
      element('span', '', outcomeText(match)),
      element('span', 'match-when', `${moves} ${moves === 1 ? 'move' : 'moves'} · ${when(match.date)}`),
    );
    const button = (text, label, action) => {
      const made = element('button', '', text);
      made.type = 'button';
      made.setAttribute('aria-label', `${label}: ${players.w} vs ${players.b}, ${when(match.date)}`);
      made.addEventListener('click', action);
      return made;
    };
    const choose = (action) => () => {
      dialog.close();
      action(match);
    };
    const actions = element('div', 'match-actions');
    actions.append(
      button('Inquisition', 'Review', choose(view.review)),
      button('Analyse', 'Analyse', choose(view.analyse)),
      button('Copy PGN', 'Copy PGN', () => copy(match)),
      button('Download', 'Download PGN', () => download(`gothic-chess-${fileDate(match.date)}-${match.id}.pgn`, matchToPgn(match, players))),
      // Asked twice, as it cannot be brought back.
      button(doomed === match.id ? 'Confirm delete' : 'Delete', 'Delete', () => {
        if (doomed === match.id) {
          save(MATCHES_KEY, removeMatch(load(MATCHES_KEY), match.id));
          doomed = null;
        } else doomed = match.id;
        render();
      }),
    );
    item.append(about, actions);
    return item;
  }

  function render() {
    const matches = readMatches(load(MATCHES_KEY));
    $('matches-list').replaceChildren(...matches.map(row));
    $('matches-none').hidden = matches.length > 0;
    $('matches-download-all').hidden = !matches.length;
    $('matches-current').hidden = !view.current();
  }

  const leave = (action) => () => {
    dialog.close();
    action?.();
  };
  $('matches-current').addEventListener('click', leave(() => view.reviewCurrent()));
  $('matches-import').addEventListener('click', leave(() => view.import()));
  $('matches-download-all').addEventListener('click', () => {
    const text = readMatches(load(MATCHES_KEY)).map((m) => matchToPgn(m, matchPlayers(m))).filter(Boolean).join('\n');
    download(`gothic-chess-matches-${fileDate(Date.now())}.pgn`, text);
  });
  $('matches-load').addEventListener('click', () => $('matches-file').click());
  $('matches-file').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    // So that the same file can be chosen again.
    event.target.value = '';
    if (file) await restore(file);
  });
  $('matches-close').addEventListener('click', leave());

  return {
    open() {
      if (dialog.open) return;
      doomed = null;
      say('');
      render();
      dialog.showModal();
      $('matches-list').scrollTop = 0;
    },
  };
}
