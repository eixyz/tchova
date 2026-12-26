import { Modal } from '../components/Modal';
import { tr } from '../lib/i18n';
import { GAMES, type GameKind } from './logic';

const RULES: Record<GameKind, { goal: string; steps: string[]; tip?: string }> = {
  tictactoe: {
    goal: 'Get three of your marks in a row.',
    steps: ['Take turns. On your turn, tap an empty square.', 'Three in a row wins: across, down or diagonal.', 'If the board fills up first, it is a draw.'],
    tip: 'Taking the middle square first gives you the most ways to win.',
  },
  connect4: {
    goal: 'Get four of your discs in a row.',
    steps: ['On your turn, tap a column. Your disc falls to the lowest free place.', 'Four in a row wins: across, down or diagonal.', 'If the board fills up first, it is a draw.'],
    tip: 'Watch for rows of three: block them before your friend finishes them.',
  },
  dots: {
    goal: 'Close more boxes than the others.',
    steps: ['On your turn, tap between two dots to draw a line.', 'If your line closes a box, the box is yours and you play again.', 'When all boxes are closed, whoever has the most wins.'],
    tip: 'Don’t draw the third side of a box: the next player closes it.',
  },
  word: {
    goal: 'One person hides a word. The others find it, letter by letter.',
    steps: [
      'Whoever starts the game types a secret word and can add a hint.',
      'The others see one empty box per letter and tap letters they think are in the word.',
      'A right letter shows up everywhere it appears. A wrong letter costs a heart ❤️.',
      'Find the whole word before the 6 hearts are gone and the guessers win. If not, the word chooser wins.',
    ],
    tip: 'Start with vowels: A, E, O. Accents don’t count: Ç is C, Ã is A.',
  },
  pool: {
    goal: 'Pot all your balls, then the black 8.',
    steps: [
      'Drag on the table to aim, set the power, then tap Shoot. The arrows turn the aim a little at a time.',
      'The first ball potted after the break decides: solids (1–7) or stripes (9–15). The other player gets the rest.',
      'Pot one of yours and you shoot again. Miss, and it is the other player’s turn.',
      'It is a foul if the white ball goes in, hits nothing, or hits the other player’s ball first. Then the other player may place the white ball anywhere.',
      'When all yours are gone, pot the 8 to win. Pot it too early, or with a foul, and you lose. Potting the 8 straight from the break wins.',
    ],
    tip: 'The yellow line shows where the ball you hit will go.',
  },
};

export function HowToPlay({ kind, onClose }: { kind: GameKind; onClose: () => void }) {
  const g = GAMES.find((x) => x.kind === kind)!;
  const r = RULES[kind];
  return (
    <Modal title={`${g.emoji} ${tr('How to play')}: ${tr(g.title)}`} onClose={onClose}
      footer={<button className="btn-primary" onClick={onClose}>{tr('Got it')}</button>}>
      <p className="font-semibold">{tr(r.goal)}</p>
      <ol className="mt-3 space-y-3">
        {r.steps.map((s, i) => (
          <li key={i} className="flex gap-3 text-sm">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-800 dark:bg-brand-950 dark:text-brand-200">{i + 1}</span>
            <span className="pt-0.5">{tr(s)}</span>
          </li>
        ))}
      </ol>
      {r.tip && <p className="mt-4 rounded-xl bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800">💡 {tr(r.tip)}</p>}
    </Modal>
  );
}
