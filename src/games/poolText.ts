import { tr } from '../lib/i18n';
import { left, type PoolState } from './pool';

/** What happened and what to do now, for the line under the table. */
export function poolNote(s: PoolState, names: string[], turn: number, me: number): string {
  const mine = turn === me;
  const now = mine ? tr('Your turn') : tr('{0}’s turn', names[turn]);
  if (s.n === 0) return mine ? tr('Your turn: break!') : now;
  const by = s.last ? names[s.last.by] : '';
  if (s.foul) {
    const why = s.foul === 'scratch' ? tr('the white ball went in') : s.foul === 'none' ? tr('no ball was hit') : tr('wrong ball hit first');
    return `${tr('Foul by {0}: {1}.', by, why)} ${mine ? tr('Place the white ball where you like.') : now}`;
  }
  const own = s.groups[turn];
  if (mine && own) {
    if (left(s, own) === 0) return tr('Your turn: now the 8!');
    return own === 's' ? tr('Your turn: hit a solid ball (1–7).') : tr('Your turn: hit a striped ball (9–15).');
  }
  return mine ? tr('Your turn: hit any ball but the 8.') : now;
}
