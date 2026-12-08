// How to Play: Tunk, Texas Hold'em, Blackjack, Solitaire — the house rules in services/gamerNet/games/{tunk,poker}.ts
// and services/gamerNet/games/solo/{blackjack,klondike}.ts. Poker and Blackjack use play chips only: no real money.
import type { HowTo } from './types';

export const TUNK: HowTo = {
  id: 'tunk', title: 'Tunk', tagline: 'Fast rummy: spread, hit, and tunk with a low hand.', players: '2 players · vs CPU or online',
  goal: 'Win rounds by going out (emptying your hand) or by tunking with the lowest hand. First to 100 points wins.',
  setup: ['Standard 52-card deck. 7 cards each.', 'The rest is the stock; one card is flipped to start the discard pile.', 'The non-dealer goes first; the deal alternates each round.'],
  sections: [
    { title: 'Card values', points: ['Ace = 1.', '2 through 10 = their number.', 'Jack, Queen, King = 10.', 'Your hand total is what counts when someone tunks — lower is better.'] },
    { title: 'Spreads', points: ['A set: 3 or more cards of the same rank (7♠ 7♥ 7♦).', 'A run: 3 or more cards in a row of one suit (4♥ 5♥ 6♥).', 'Ace is low only: A-2-3 is a run, Q-K-A is not.'] },
    { title: 'Your turn', points: [
      '1. Draw one card — from the stock or the top of the discard pile. (Or tunk instead — see below.)',
      '2. Lay down any spreads you have, and "hit": add a card from your hand to any spread on the table, yours or your opponent\'s.',
      '3. Discard one card to end your turn. You can\'t throw back the card you just took from the discard pile.'] },
    { title: 'Tunking', points: [
      'At the start of your turn, instead of drawing, you may tunk (knock) if you think your hand is lowest.',
      'Your opponent gets one last turn, then both hands are shown. Lowest total wins the round.',
      'You must be strictly lowest — a tie goes to the player who did NOT tunk.',
      'Locked: if your opponent hit one of your spreads, you can\'t tunk on your next turn.'] },
    { title: 'Winning a round', points: [
      'Go out: empty your hand and you win the round right away — that\'s a "tunk out".',
      'If the stock runs out, the lowest hand wins.',
      'The winner scores the loser\'s hand total. Going out scores double.',
      'First to 100 points wins the game.'] },
    { title: 'On Plajah', points: ['Tap the stock or discard pile to draw, or tap TUNK.', 'Select cards and tap "Lay down spread"; tap a card, then a spread, to hit.', 'Tap a card to discard and end your turn.'] },
  ],
  terms: [{ term: 'Tunk', meaning: 'Knock: end the round, betting you have the lowest hand.' }, { term: 'Spread', meaning: 'A set or a run laid on the table.' }, { term: 'Hit', meaning: 'Add a card to a spread already on the table.' }, { term: 'Tunk out', meaning: 'Go out by emptying your hand — scores double.' }],
  tips: ['Throw away high cards (10s and faces) early — they make your total big.', 'Watch the discard pile: don\'t throw a card your opponent just picked a match for.', 'Laying spreads lowers your total fast.', 'Tunk when your total is very low — 5 or under is strong.'],
  lessons: [
    { id: 'values', title: 'Counting your hand', summary: 'Low hands win', steps: [
      { kind: 'read', text: 'Aces count 1, number cards count their number, and J Q K count 10. When the round ends by a tunk, the lowest total wins.' },
      { kind: 'choice', id: 'tk-total', text: 'What is this hand worth?', visual: { kind: 'cards', cards: ['AS', '7H', 'KD', '3C', 'TD'] }, options: ['21', '31', '34', '41'], answer: 1, explain: '1 + 7 + 10 + 3 + 10 = 31.' },
    ] },
    { id: 'spreads', title: 'Spreads and hits', summary: 'Sets, runs and adding on', steps: [
      { kind: 'choice', id: 'tk-spread', text: 'Which of these is a legal spread?', options: ['7♠ 7♥ 7♦', 'Q♠ K♠ A♠', '4♥ 5♥ 6♣', '9♣ 9♦'], answer: 0, explain: 'Three of a kind is a set. Q-K-A isn\'t a run (ace is low only), 4-5-6 must be one suit, and you need at least 3 cards.' },
      { kind: 'pick', id: 'tk-hit', text: 'This run is on the table. Tap a card from your hand that can hit it.', visual: { kind: 'groups', groups: [{ label: 'On the table', cards: ['5H', '6H', '7H'] }] }, choices: { kind: 'cards', cards: ['8H', '4S', 'KC', '5D'], label: 'Your hand' }, answer: ['8H'], explain: 'The 8♥ extends the run. A 4♥ would work too — but you don\'t have it.' },
      { kind: 'choice', text: 'Can you hit your opponent\'s spread?', options: ['Yes — any spread on the table', 'No — only your own'], answer: 0, explain: 'Any spread is fair game. And when you hit theirs, they\'re locked from tunking next turn.' },
    ] },
    { id: 'turn', title: 'A turn, step by step', summary: 'Draw → spread/hit → discard', steps: [
      { kind: 'choice', text: 'What do you do first on a normal turn?', options: ['Discard', 'Draw from the stock or the discard pile', 'Lay a spread', 'Show your hand'], answer: 1, explain: 'Draw (or tunk instead). Then spread and hit, then discard one card to finish.' },
      { kind: 'choice', text: 'You took the 9♣ from the discard pile. Can you discard the 9♣ this turn?', options: ['Yes', 'No — you can\'t throw back the card you just picked up'], answer: 1, explain: 'Pick up from the discard only when you\'ll use the card.' },
    ] },
    { id: 'tunk', title: 'When to tunk', summary: 'Knocking, ties, locks and going out', steps: [
      { kind: 'choice', text: 'You tunk with 6. Your opponent finishes their last turn with 6. Who wins?', options: ['You (you tunked)', 'Your opponent — ties go to the non-tunker', 'Nobody — redeal'], answer: 1, explain: 'The tunker must be strictly lowest.' },
      { kind: 'choice', text: 'Your opponent just hit your spread. Can you tunk this turn?', options: ['Yes', 'No — you\'re locked for one turn'], answer: 1, explain: 'Being hit locks you out of tunking on your next turn.' },
      { kind: 'choice', id: 'tk-score', text: 'You go out (tunk out). Your opponent holds 12 points. What do you score?', options: ['6', '12', '24', '100'], answer: 2, explain: 'The winner scores the loser\'s total — doubled for going out: 24.' },
    ] },
  ],
};

export const HOLDEM: HowTo = {
  id: 'holdem', title: "Texas Hold'em", tagline: 'Heads-up no-limit poker with play chips.', players: '2 players · play chips only — no real money',
  goal: 'Win all of your opponent\'s chips. Make the best five-card hand, or make them fold.',
  setup: ['Play chips only: there is no real money and nothing to buy.', 'Each player starts with 1,000 chips.', 'Blinds start at 10 / 20 and double every 10 hands.'],
  sections: [
    { title: 'A hand', points: [
      'Blinds: the dealer posts the small blind, the other player the big blind.',
      'Each player gets 2 face-down hole cards. Betting round.',
      'The flop: 3 shared cards face up. Betting round.',
      'The turn: a 4th shared card. Betting. The river: a 5th. Last betting round.',
      'Showdown: best five-card hand from your 2 hole cards + the 5 shared cards wins the pot.'] },
    { title: 'Betting', points: [
      'Fold: give up the hand. Check: pass when nobody has bet. Call: match the bet.',
      'Bet / Raise: put in more. A raise must be at least as big as the last bet or raise.',
      'All-in: bet all your chips. If called, the rest of the cards are dealt out.',
      'Heads-up: the dealer acts first before the flop, last after it.'] },
    { title: 'Hand rankings (best to worst)', points: [
      'Straight flush — five in a row, same suit (A K Q J 10 of one suit is a royal flush).',
      'Four of a kind.', 'Full house — three of a kind + a pair.', 'Flush — five of one suit.',
      'Straight — five in a row (A-2-3-4-5 counts; the ace can be low or high).', 'Three of a kind.', 'Two pair.', 'Pair.', 'High card.',
      'Ties split the pot.'] },
    { title: 'On Plajah', points: ['Use the action bar: Fold, Check/Call, or Bet/Raise with the slider (½ pot, pot, all-in shortcuts).', 'Your best hand is shown under your cards.', 'The game ends when one player has all the chips.'] },
  ],
  terms: [{ term: 'Blinds', meaning: 'Forced bets that start the pot.' }, { term: 'Flop / Turn / River', meaning: 'The 3rd–5th shared cards, in order.' }, { term: 'Kicker', meaning: 'A side card that breaks ties.' }, { term: 'Pot odds', meaning: 'Call size compared with what you can win.' }],
  tips: ['Play strong starting hands: pairs, two high cards, suited aces.', 'Bet when you have a strong hand — make them pay to see more cards.', 'To call 40 into a pot of 120, you need to win about 1 time in 4.', 'Position matters: acting last tells you more.'],
  lessons: [
    { id: 'ranks', title: 'Hand rankings', summary: 'What beats what', steps: [
      { kind: 'read', text: 'From best to worst: straight flush, four of a kind, full house, flush, straight, three of a kind, two pair, pair, high card.' },
      { kind: 'choice', id: 'pk-rank1', text: 'Which hand wins?', visual: { kind: 'groups', groups: [{ label: 'Hand A', cards: ['2H', '7H', '9H', 'JH', 'KH'] }, { label: 'Hand B', cards: ['5S', '6D', '7C', '8H', '9S'] }] }, options: ['Hand A — flush', 'Hand B — straight', 'Tie'], answer: 0, explain: 'A flush beats a straight.' },
      { kind: 'choice', id: 'pk-rank2', text: 'Which hand wins?', visual: { kind: 'groups', groups: [{ label: 'Hand A', cards: ['KS', 'KD', '4C', '4H', '9S'] }, { label: 'Hand B', cards: ['QS', 'QH', 'QD', '2C', '7H'] }] }, options: ['Hand A — two pair', 'Hand B — three of a kind', 'Tie'], answer: 1, explain: 'Three of a kind beats two pair.' },
    ] },
    { id: 'board', title: 'Reading the board', summary: 'Best five of seven', steps: [
      { kind: 'read', text: 'You make your best five-card hand from your two hole cards plus the five shared cards. You can use both, one, or none of your hole cards.' },
      { kind: 'choice', id: 'pk-show', text: 'Showdown. Who wins?', visual: { kind: 'groups', groups: [{ label: 'Board', cards: ['AS', 'KS', '7D', '7C', '2H'] }, { label: 'You', cards: ['AH', '3D'] }, { label: 'Them', cards: ['KD', 'KC'] }] }, options: ['You — two pair, aces and sevens', 'Them — full house, kings full of sevens', 'Split pot'], answer: 1, explain: 'They have K K K + 7 7: a full house, which beats your two pair.' },
    ] },
    { id: 'bet', title: 'Betting basics', summary: 'Check, call, raise, fold', steps: [
      { kind: 'choice', text: 'Nobody has bet yet this round. Which actions can you take?', options: ['Check or bet', 'Call or raise', 'Only fold'], answer: 0, explain: 'With no bet to match you may check (pass) or bet.' },
      { kind: 'choice', text: 'They bet 40 into a pot of 80 (pot is now 120). About how often must you win to call?', options: ['1 time in 4', '1 time in 2', '9 times in 10'], answer: 0, explain: 'You risk 40 to win 120 — you need to win about 40 / 160 = 25% of the time.' },
      { kind: 'choice', text: 'The last bet was 20 and they raised to 60. What is the smallest re-raise?', options: ['To 80', 'To 100', 'To 120'], answer: 1, explain: 'A raise must be at least the size of the last raise (40). 60 + 40 = 100.' },
    ] },
  ],
};

export const BLACKJACK: HowTo = {
  id: 'blackjack', title: 'Blackjack', tagline: 'Beat the dealer to 21 — play chips only.', players: '1 player vs the dealer · play chips only',
  goal: 'Finish closer to 21 than the dealer without going over.',
  setup: ['Play chips only: there is no real money and nothing to buy. You start with 1,000.', '6 decks, shuffled when three quarters have been dealt.', 'Bet 10 to 500 per hand.'],
  sections: [
    { title: 'Card values', points: ['2–10 = their number.', 'J, Q, K = 10.', 'Ace = 1 or 11, whichever helps. A hand counting an ace as 11 is "soft" (A-6 is soft 17).'] },
    { title: 'Playing a hand', points: [
      'You and the dealer get two cards. One dealer card stays face down.',
      'Hit: take a card. Stand: stop. Go over 21 and you bust — you lose.',
      'Double: on your first two cards, double your bet and take exactly one more card.',
      'Split: with two cards of the same value, split them into two hands (once). Split aces get one card each.'] },
    { title: 'The dealer', points: ['The dealer hits 16 or less and stands on every 17 (including soft 17).', 'If the dealer shows an ace or a 10 they peek for blackjack first.'] },
    { title: 'Payouts', points: ['Win: paid 1 to 1.', 'Blackjack (ace + a 10-value card as your first two cards): paid 3 to 2.', 'Tie ("push"): your bet comes back.', 'No insurance and no surrender at this table.'] },
  ],
  terms: [{ term: 'Bust', meaning: 'Going over 21.' }, { term: 'Soft hand', meaning: 'An ace counted as 11.' }, { term: 'Push', meaning: 'A tie — your bet is returned.' }, { term: 'Basic strategy', meaning: 'The mathematically best play for every hand.' }],
  tips: ['Always split aces and 8s. Never split 10s or 5s.', 'Double on 11 against anything but an ace.', 'Stand on 12–16 when the dealer shows 2–6 (on 12, only against 4–6) — let the dealer bust.', 'Hit 12–16 against a dealer 7 or higher.'],
  lessons: [
    { id: 'count', title: 'Counting a hand', summary: 'Hard, soft and blackjack', steps: [
      { kind: 'choice', id: 'bj-v1', text: 'What is this hand worth?', visual: { kind: 'cards', cards: ['KH', '7S'] }, options: ['17', '18', '27'], answer: 0, explain: 'K = 10, plus 7 = 17.' },
      { kind: 'choice', id: 'bj-v2', text: 'What is this hand worth?', visual: { kind: 'cards', cards: ['AD', '6C'] }, options: ['7 only', 'Soft 17 (7 or 17)', '16'], answer: 1, explain: 'The ace counts 11 unless that would bust you — so it\'s soft 17.' },
      { kind: 'choice', id: 'bj-v3', text: 'You hold A-6 and draw a 9. Total?', visual: { kind: 'cards', cards: ['AD', '6C', '9H'] }, options: ['26 — bust', '16', 'Soft 16'], answer: 1, explain: 'Counting the ace as 11 would make 26, so it drops to 1: hard 16.' },
    ] },
    { id: 'dealer', title: 'How the dealer plays', summary: 'No choices for the dealer', steps: [
      { kind: 'choice', text: 'The dealer has soft 17 (A-6). What does the dealer do here?', options: ['Hit', 'Stand'], answer: 1, explain: 'At this table the dealer stands on all 17s.' },
      { kind: 'choice', text: 'You bet 20 and get a blackjack. The dealer doesn\'t. How much do you win?', options: ['20', '30', '40'], answer: 1, explain: 'Blackjack pays 3 to 2: 20 × 1.5 = 30.' },
    ] },
    { id: 'strategy', title: 'Basic strategy', summary: 'Hit, stand, double or split?', steps: [
      { kind: 'choice', id: 'bj-s1', text: 'You have 16. The dealer shows a 10.', visual: { kind: 'groups', groups: [{ label: 'Dealer', cards: ['TS'] }, { label: 'You', cards: ['9H', '7C'] }] }, options: ['Hit', 'Stand', 'Double'], answer: 0, explain: 'Against a 10 the dealer likely makes 17+. 16 loses if you stand, so take the risk and hit.' },
      { kind: 'choice', id: 'bj-s2', text: 'You have 12. The dealer shows a 5.', visual: { kind: 'groups', groups: [{ label: 'Dealer', cards: ['5D'] }, { label: 'You', cards: ['TH', '2S'] }] }, options: ['Hit', 'Stand'], answer: 1, explain: 'A dealer 5 is weak and busts often. Don\'t risk busting yourself.' },
      { kind: 'choice', id: 'bj-s3', text: 'You have 11. The dealer shows a 6.', visual: { kind: 'groups', groups: [{ label: 'Dealer', cards: ['6C'] }, { label: 'You', cards: ['6H', '5S'] }] }, options: ['Hit', 'Stand', 'Double'], answer: 2, explain: 'Any 10-value card gives you 21, and the dealer is weak. Double the bet.' },
      { kind: 'choice', id: 'bj-s4', text: 'You have a pair of 8s. The dealer shows a 9.', visual: { kind: 'groups', groups: [{ label: 'Dealer', cards: ['9S'] }, { label: 'You', cards: ['8H', '8D'] }] }, options: ['Hit', 'Stand', 'Split'], answer: 2, explain: '16 is the worst total. Split 8s into two hands that each start at 8.' },
    ] },
  ],
};

export const SOLITAIRE: HowTo = {
  id: 'solitaire', title: 'Solitaire', tagline: 'Klondike — the classic patience game.', players: '1 player',
  goal: 'Move all 52 cards to the four foundations, each built up by suit from Ace to King.',
  setup: ['7 tableau piles: 1 to 7 cards, only the top card face up.', 'The other 24 cards are the stock.', 'Four empty foundations at the top.'],
  sections: [
    { title: 'The tableau', points: ['Build down in alternating colours: a red 6 on a black 7.', 'You can move a face-up card, or a whole face-up run, onto another pile.', 'When a face-down card is uncovered it turns over.', 'Only a King (or a run starting with a King) can fill an empty pile.'] },
    { title: 'The foundations', points: ['Start each with an Ace, then build up in the same suit: A, 2, 3 … K.'] },
    { title: 'The stock', points: ['Tap the stock to turn cards onto the waste: one at a time (Draw 1) or three (Draw 3).', 'The top waste card can be played. When the stock is empty, tap it to turn the waste back over.'] },
    { title: 'On Plajah', points: ['Tap a card and it jumps to its best spot. If there isn\'t one, tap a destination.', 'Undo as often as you like; Hint shows a good move.', 'When every card is face up, Auto-finish plays the rest.'] },
  ],
  tips: ['Uncover face-down cards first — they\'re what blocks you.', 'Don\'t empty a pile unless you have a King to put there.', 'Play Aces and Twos to the foundations right away.', 'Turn the stock when you\'re stuck — not before you\'ve checked the tableau.'],
  lessons: [
    { id: 'build', title: 'Building the tableau', summary: 'Down and alternating colours', steps: [
      { kind: 'read', text: 'On the tableau, cards go down one rank at a time and switch colour: a red 7 goes on a black 8, a black 7 on a red 8.' },
      { kind: 'pick', id: 'sol-build', text: 'Where can the 7♥ go? Tap the pile top it can be placed on.', visual: { kind: 'cards', cards: ['7H'], label: 'The card to move' }, choices: { kind: 'cards', cards: ['8D', '8S', '6C', '9H'], label: 'Pile tops' }, answer: ['8S'], explain: 'One rank higher (8) and the opposite colour (black): the 8♠.' },
      { kind: 'choice', text: 'A tableau pile is empty. What can go there?', options: ['Any card', 'Only a King (or a run starting with one)', 'Only an Ace'], answer: 1, explain: 'Empty piles take Kings only — so think before emptying one.' },
    ] },
    { id: 'foundations', title: 'Foundations', summary: 'Up by suit, Ace to King', steps: [
      { kind: 'pick', id: 'sol-found', text: 'The hearts foundation shows the 4♥. Tap the card that can go on it next.', visual: { kind: 'cards', cards: ['4H'], label: 'Hearts foundation' }, choices: { kind: 'cards', cards: ['5D', '3H', '5H', '6H'], label: 'Cards you can reach' }, answer: ['5H'], explain: 'Foundations go up in one suit: after 4♥ comes 5♥.' },
      { kind: 'choice', text: 'Draw 3 is harder than Draw 1 because…', options: ['You can only play the top of the three cards turned', 'There are more cards', 'Kings can\'t move'], answer: 0, explain: 'You turn three and only the top one is playable, so some cards stay buried longer.' },
    ] },
  ],
};
