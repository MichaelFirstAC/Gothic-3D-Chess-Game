// The list of past matches: go over any of them in the Inquisition or on the
// analysis board, or bring in a game from elsewhere.
import { levelOf } from './computer/levels.js';
import { MATCHES_KEY, outcomeText, playersOf, readMatches, removeMatch } from './matches.js';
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
    $('matches-current').hidden = !view.current();
  }

  const leave = (action) => () => {
    dialog.close();
    action?.();
  };
  $('matches-current').addEventListener('click', leave(() => view.reviewCurrent()));
  $('matches-import').addEventListener('click', leave(() => view.import()));
  $('matches-close').addEventListener('click', leave());

  return {
    open() {
      if (dialog.open) return;
      doomed = null;
      render();
      dialog.showModal();
      $('matches-list').scrollTop = 0;
    },
  };
}
