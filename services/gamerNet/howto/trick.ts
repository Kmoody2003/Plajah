// How to Play: Spades, Euchre, Bid Whist — the house rules in services/gamerNet/games/{spades,euchre,bidWhist}.ts.
// Steps with an `id` are re-checked against those rules modules in tests/howToPlay.test.ts.
import type { HowTo } from './types';

const TRICKS_BASICS = [
  'Four players; partners sit across from each other. On Plajah you play with a CPU partner.',
  'One player leads a card; going clockwise, everyone plays one card. That\'s a trick.',
  'You must follow suit — play the same suit as the first card — if you can. If you can\'t, play anything.',
  'The highest card of the suit led wins the trick, unless someone played trump: then the highest trump wins.',
  'Whoever wins the trick leads the next one.',
];

export const SPADES: HowTo = {
  id: 'spades', title: 'Spades', tagline: 'Partnership trick-taking where spades are always trump.', players: '4 players in 2 teams · you + a CPU partner',
  goal: 'Win the number of tricks your team bids. First team to 500 points wins; a team at −200 or below loses.',
  setup: ['Standard 52-card deck, 13 cards each.', 'Aces are high: A K Q J 10 … 2.', 'Spades are always trump. The deal moves to the left each hand.'],
  sections: [
    { title: 'Tricks', points: TRICKS_BASICS },
    { title: 'Bidding', points: ['After the deal, each player bids how many tricks (0–13) they expect to win.', 'Your bid and your partner\'s bid are added together: that\'s your team\'s contract.', 'Bidding 0 is "Nil": you promise to win no tricks at all.'] },
    { title: 'Spades are trump', points: ['A spade beats any card of another suit.', 'You can\'t lead spades until they are "broken" — someone has played a spade on another suit\'s trick — unless you hold only spades.'] },
    { title: 'Scoring', points: [
      'Make your team\'s contract: 10 points per trick bid, plus 1 point for each extra trick (a "bag").',
      'Miss it ("set"): lose 10 points per trick bid.',
      'Nil: +100 if the nil bidder wins no tricks, −100 if they win any. Those tricks count as bags, not toward the partner\'s bid.',
      'Every 10 bags you collect costs your team 100 points.',
      'First to 500 wins (higher score if both cross). A team at −200 or below loses.'] },
    { title: 'On Plajah', points: ['Bid with the number row (Nil is the purple button).', 'Lit cards are legal — tap one to play it.'] },
  ],
  terms: [{ term: 'Trick', meaning: 'One card from each player; the best one wins all four.' }, { term: 'Bag', meaning: 'A trick won beyond your bid. 1 point now, but 10 bags cost 100.' }, { term: 'Set', meaning: 'Falling short of your bid.' }, { term: 'Broken', meaning: 'Spades have been played, so they may now be led.' }],
  tips: ['Count sure tricks when you bid: aces, kings with another card of the suit, and long spades.', 'If your partner is already winning the trick, throw your lowest card.', 'Don\'t over-win: bags add up.', 'Lead an ace early so it can\'t get trumped later.'],
  lessons: [
    { id: 'tricks', title: 'Tricks and trump', summary: 'Who wins a trick?', steps: [
      { kind: 'read', text: 'One player leads, everyone follows clockwise. The highest card of the suit led wins — unless a spade is played. Spades are trump and beat every other suit.', visual: { kind: 'trick', plays: [{ who: 'Left', c: '9H' }, { who: 'Partner', c: 'KH' }, { who: 'Right', c: 'QH' }, { who: 'You', c: '4H' }], trump: 'S', note: 'Everyone followed hearts — the K♥ wins.' } },
      { kind: 'choice', id: 'sp-trick', text: 'Left led hearts. Right had no hearts and played a spade. Who wins the trick?', visual: { kind: 'trick', plays: [{ who: 'Left', c: '9H' }, { who: 'Partner', c: 'KH' }, { who: 'Right', c: '3S' }, { who: 'You', c: 'AH' }], trump: 'S' }, options: ['Left', 'Partner', 'Right', 'You'], answer: 2, explain: 'Even a tiny 3♠ beats the A♥ — spades are trump.' },
    ] },
    { id: 'follow', title: 'Following suit', summary: 'Which cards may you play?', steps: [
      { kind: 'pick', id: 'sp-follow', text: 'Left led a diamond. Tap a card you are allowed to play.', visual: { kind: 'trick', plays: [{ who: 'Left', c: '7D' }], trump: 'S' }, choices: { kind: 'cards', cards: ['AS', 'KD', '4D', 'QH', '2C'], label: 'Your hand' }, answer: ['KD', '4D'], explain: 'You have diamonds, so you must play one. Only when you are out of the suit led may you play a spade or anything else.' },
      { kind: 'pick', id: 'sp-lead', text: 'You lead, and no spade has been played yet. Tap a card you may lead.', choices: { kind: 'cards', cards: ['AS', 'KS', '9H', '4C', '7D'], label: 'Your hand' }, answer: ['9H', '4C', '7D'], explain: 'Spades can\'t be led until they\'re broken (or you have nothing but spades).' },
    ] },
    { id: 'bid', title: 'Bidding', summary: 'Count your tricks', steps: [
      { kind: 'read', text: 'Count tricks you can expect to win: each ace, a king with at least one other card in its suit, the A K Q of spades, and every spade after your third.' },
      { kind: 'choice', id: 'sp-bid', text: 'About how many tricks should you bid with this hand?', visual: { kind: 'cards', cards: ['AS', 'KS', 'QS', '4S', 'AH', '7H', '3H', 'KD', '9D', '8C', '6C', '5C', '2C'] }, options: ['2', '5 or 6', '9', '13'], answer: 1, explain: 'A♠ K♠ Q♠ (3) + A♥ (1) + K♦ (likely 1) + a long fourth spade (maybe 1) = about 5 or 6.' },
      { kind: 'choice', text: 'What does a Nil bid mean?', options: ['You pass', 'You promise to win no tricks', 'Your partner bids for you', 'Spades aren\'t trump'], answer: 1, explain: 'Nil is worth +100 if you win zero tricks, −100 if you win any.' },
    ] },
    { id: 'score', title: 'Scoring', summary: 'Contracts, bags and sets', steps: [
      { kind: 'choice', id: 'sp-score1', text: 'Your team bid 5 and won 7 tricks. How many points?', options: ['50', '52', '70', '−50'], answer: 1, explain: '10 × 5 = 50, plus 2 bags = 52.' },
      { kind: 'choice', id: 'sp-score2', text: 'Your team bid 6 and won only 4. How many points?', options: ['40', '−40', '−60', '0'], answer: 2, explain: 'Falling short costs 10 per trick bid: −60.' },
      { kind: 'choice', text: 'Your team collects its 10th bag. What happens?', options: ['Nothing', '−100 points', '+100 points', 'You lose the game'], answer: 1, explain: 'Every 10 bags costs 100 points — so don\'t win more tricks than you need.' },
    ] },
  ],
};

export const EUCHRE: HowTo = {
  id: 'euchre', title: 'Euchre', tagline: 'Fast 5-card trick-taking with bowers.', players: '4 players in 2 teams · you + a CPU partner',
  goal: 'Win at least 3 of the 5 tricks when your team picks trump. First team to 10 points wins.',
  setup: ['24 cards: 9, 10, J, Q, K, A of each suit. 5 cards each.', 'One card is turned face up — the upcard.', 'The deal moves to the left each hand.'],
  sections: [
    { title: 'The bowers', points: [
      'Right bower: the jack of trump — the highest card in the game.',
      'Left bower: the other jack of the same colour — the second highest. It counts as a trump, not its printed suit.',
      'Then trump A, K, Q, 10, 9. Other suits rank A K Q J 10 9.'] },
    { title: 'Picking trump', points: [
      'Round one: starting left of the dealer, each player may "order up" the upcard or pass. If ordered, its suit is trump; the dealer picks it up and discards one card.',
      'Round two: if all pass, each player may name any other suit as trump, or pass.',
      'Stick the dealer: if it comes back to the dealer, the dealer must name trump.',
      'The team that picks trump are the "makers".'] },
    { title: 'Tricks', points: [...TRICKS_BASICS.slice(1), 'Remember: the left bower follows as trump.'] },
    { title: 'Scoring', points: ['Makers win 3 or 4 tricks: 1 point.', 'Makers win all 5 (a "march"): 2 points.', 'Makers win fewer than 3 — they\'re "euchred": the other team scores 2.', 'First to 10 wins.'] },
    { title: 'On Plajah', points: ['Order up, pass, or name trump with the buttons.', 'If you are the dealer and pick up, tap a card to discard.', 'No going alone yet.'] },
  ],
  terms: [{ term: 'Upcard', meaning: 'The face-up card that may become trump.' }, { term: 'Order up', meaning: 'Tell the dealer to pick up the upcard; its suit is trump.' }, { term: 'Euchred', meaning: 'The makers failed to win 3 tricks.' }],
  tips: ['Order up when you hold three or more trumps, especially a bower.', 'Lead trump when your team called it, to pull the other team\'s trumps.', 'Count the bowers — knowing where both jacks are wins hands.'],
  lessons: [
    { id: 'bowers', title: 'The bowers', summary: 'Two jacks rule the hand', steps: [
      { kind: 'read', text: 'When hearts are trump, the J♥ is the right bower (highest card) and the J♦ — the other red jack — is the left bower (second highest). The J♦ is now a heart.' },
      { kind: 'pick', id: 'eu-right', text: 'Hearts are trump. Tap the highest card.', choices: { kind: 'cards', cards: ['JD', 'AH', 'JH', 'KH', 'AS'] }, answer: ['JH'], explain: 'The jack of trump — the right bower — beats everything, even the ace of trump.' },
      { kind: 'pick', id: 'eu-left', text: 'Still hearts trump. Tap the SECOND highest card.', choices: { kind: 'cards', cards: ['JD', 'AH', 'KH', 'AS', 'QH'] }, answer: ['JD'], explain: 'The J♦ is the left bower: the same-colour jack ranks just under the right bower.' },
      { kind: 'choice', text: 'Hearts are trump. Which suit is the J♦ for following suit?', options: ['Diamonds', 'Hearts', 'No suit'], answer: 1, explain: 'The left bower is a trump card — it belongs to hearts this hand.' },
    ] },
    { id: 'call', title: 'Ordering up and naming trump', summary: 'Two rounds and stick the dealer', steps: [
      { kind: 'choice', text: 'The upcard is the 9♠. You hold J♠, J♣, A♠, K♥, 10♦. Order up or pass?', visual: { kind: 'cards', cards: ['JS', 'JC', 'AS', 'KH', 'TD'], label: 'Your hand · upcard 9♠' }, options: ['Order up', 'Pass'], answer: 0, explain: 'Both bowers and the ace of spades — three of the top trumps. Order it up!' },
      { kind: 'choice', text: 'Everyone passed twice and it\'s the dealer\'s turn in round two. What must the dealer do?', options: ['Redeal', 'Pass again', 'Name a trump suit', 'Pick up the upcard'], answer: 2, explain: 'Stick the dealer: the dealer has to call trump (not the upcard\'s suit).' },
    ] },
    { id: 'play', title: 'Following with the left bower', summary: 'The trickiest rule', steps: [
      { kind: 'pick', id: 'eu-follow', text: 'Hearts are trump. Left led the 9♥. Tap the card you must play.', visual: { kind: 'trick', plays: [{ who: 'Left', c: '9H' }], trump: 'H' }, choices: { kind: 'cards', cards: ['JD', 'AS', 'KC', 'QD', 'TS'], label: 'Your hand' }, answer: ['JD'], explain: 'The J♦ is the left bower — a heart this hand — so you must follow with it.' },
    ] },
    { id: 'score', title: 'Scoring', summary: 'Points, marches and euchres', steps: [
      { kind: 'choice', text: 'Your team called trump and won 4 tricks. Points?', options: ['0', '1', '2', '4'], answer: 1, explain: '3 or 4 tricks for the makers is 1 point.' },
      { kind: 'choice', text: 'The other team called trump but won only 2 tricks. What happens?', options: ['They score 1', 'Nobody scores', 'Your team scores 2', 'Your team scores 1'], answer: 2, explain: 'They were euchred — the defenders score 2.' },
    ] },
  ],
};

export const BID_WHIST: HowTo = {
  id: 'bidwhist', title: 'Bid Whist', tagline: 'Detroit-style whist: jokers, uptown, downtown, no trump.', players: '4 players in 2 teams · you + a CPU partner',
  goal: 'Win the bid and take the books you promised. First team to 7 wins; −7 loses; taking every book ("Boston") wins outright.',
  setup: ['54 cards — the deck plus a big and a little joker.', '12 cards each; 6 go face down to the kitty.', 'Books: every trick is a book. The first six books are "the book" — bids count the books you take over six.'],
  sections: [
    { title: 'Bidding', points: [
      'Starting left of the dealer, each player bids once or passes.',
      'A bid is a number from 3 to 7 (books over six) and a direction: Uptown (high cards win), Downtown (low cards win: A 2 3 … K), or No trump.',
      'Each bid must beat the last: a higher number, or the same number in No trump (No trump outranks a suit bid of the same number).',
      'If the first three pass, the dealer must bid.'] },
    { title: 'The kitty', points: ['The winning bidder takes the 6 kitty cards, names trump (except in No trump) and lays away 6 cards.', 'The laid-away cards count as the bidding team\'s first book.', 'The bidder leads the first trick.'] },
    { title: 'Jokers and ranks', points: [
      'With a trump suit, the big joker is the highest trump, then the little joker, then the trump suit.',
      'Uptown ranks A K Q J … 2. Downtown ranks A 2 3 … K — the ace is best both ways.',
      'In No trump the jokers follow no suit and can\'t win a trick; they may only be led when you have nothing else.'] },
    { title: 'Tricks', points: TRICKS_BASICS.slice(1) },
    { title: 'Scoring', points: ['Make your bid: score books won − 6 (doubled in No trump).', 'Fall short: lose the amount you bid (doubled in No trump).', 'Win all 13 books — Boston — and you win the game.', 'First team to 7 wins; a team at −7 loses.'] },
    { title: 'On Plajah', points: ['Pick a number on the Uptown, Downtown or No trump row, or Pass.', 'When you win the bid, tap 6 cards to lay away, pick trump, then Lay away.'] },
  ],
  terms: [{ term: 'Book', meaning: 'A trick. The first six are "the book".' }, { term: 'Uptown', meaning: 'High cards win.' }, { term: 'Downtown', meaning: 'Low cards win (ace still best).' }, { term: 'Boston', meaning: 'Taking all 13 books.' }, { term: 'Kitty', meaning: 'The 6 extra cards the bid winner gets.' }],
  tips: ['Lots of high cards? Think uptown. Lots of low cards? Think downtown.', 'Lay away cards from short side suits so you can trump them later.', 'No trump scores double, but only bid it with strong cards in every suit.'],
  lessons: [
    { id: 'books', title: 'Books and bids', summary: 'What does "bid 4" mean?', steps: [
      { kind: 'read', text: 'Every trick is a book. The first six books don\'t count — they\'re "the book". A bid of 4 means you promise 6 + 4 = 10 books. The kitty you lay away counts as your first book.' },
      { kind: 'choice', text: 'You bid 5. How many books must your team take in all (kitty included)?', options: ['5', '6', '11', '13'], answer: 2, explain: 'Six for the book plus your five: 11 books.' },
      { kind: 'choice', id: 'bw-outbid', text: 'The bid so far is 4 Uptown. Which bid beats it?', options: ['4 Downtown', '4 No trump', '3 No trump', 'Pass'], answer: 1, explain: 'No trump outranks a suit bid of the same number. 4 Downtown is only equal, so it doesn\'t beat 4 Uptown.' },
    ] },
    { id: 'direction', title: 'Uptown and downtown', summary: 'High wins, or low wins', steps: [
      { kind: 'read', text: 'Uptown is normal: A K Q … 2. Downtown flips it — A 2 3 … K — so low cards win, and the ace is the best card both ways.' },
      { kind: 'choice', id: 'bw-down', text: 'Downtown, spades trump. Everyone followed diamonds. Who wins?', visual: { kind: 'trick', plays: [{ who: 'Left', c: 'KD' }, { who: 'Partner', c: '5D' }, { who: 'Right', c: 'AD' }, { who: 'You', c: '2D' }], trump: 'S', note: 'Downtown' }, options: ['Left (K♦)', 'Partner (5♦)', 'Right (A♦)', 'You (2♦)'], answer: 2, explain: 'Downtown the ace is still the best, then 2, 3, 4… So the A♦ wins.' },
      { kind: 'pick', id: 'bw-joker', text: 'Uptown with hearts as trump. Tap the highest card.', choices: { kind: 'cards', cards: ['LJ', 'AH', 'BJ', 'KH', 'AS'] }, answer: ['BJ'], explain: 'The big joker is the top trump, then the little joker, then the A♥.' },
    ] },
    { id: 'score', title: 'Scoring and Boston', summary: 'Make it, miss it, or sweep', steps: [
      { kind: 'choice', text: 'You bid 4 Uptown and took 11 books. Points?', options: ['4', '5', '10', '11'], answer: 1, explain: '11 books − 6 = 5 points. (Taking more than you bid still counts.)' },
      { kind: 'choice', text: 'You bid 4 No trump and took 10 books. Points?', options: ['4', '8', '10', '−8'], answer: 1, explain: '10 − 6 = 4, doubled in No trump = 8.' },
      { kind: 'choice', text: 'Your team takes all 13 books. What happens?', options: ['+7 points', 'Boston — you win the game', 'Nothing special', 'Redeal'], answer: 1, explain: 'A Boston wins the game outright.' },
    ] },
  ],
};

export const HEARTS: HowTo = {
  id: 'hearts', title: 'Hearts', tagline: 'Every player for themselves — the trick game where you try NOT to win points.', players: '4 players · you against three (CPUs fill empty seats)',
  goal: 'Take as few points as possible. When anyone reaches 100, the game ends and the lowest score wins.',
  setup: ['Standard 52-card deck, 13 cards each. Aces are high. There is no trump suit.', 'Every heart is worth 1 point. The queen of spades is worth 13.'],
  sections: [
    { title: 'Passing', points: ['Before each hand, choose 3 cards to pass.', 'The direction rotates: left, then right, then across, then a "hold" hand with no pass.', 'Pass your dangerous cards: the Q♠, the A♠ and K♠, and high hearts.'] },
    { title: 'Tricks', points: [
      'Whoever holds the 2♣ leads it to the first trick.',
      'You must follow suit if you can. If you can\'t, play anything — the perfect time to dump hearts or the Q♠.',
      'The highest card of the suit led wins the trick and leads the next one.',
      'First trick: nobody may play a heart or the Q♠ (unless they have nothing else).',
      'Hearts can\'t be led until a heart has been played ("hearts broken"), unless you hold only hearts.'] },
    { title: 'Scoring', points: ['Each heart you take: 1 point. The Q♠: 13 points.', 'Shoot the moon: take ALL 13 hearts and the Q♠, and you score 0 while everyone else scores 26.', 'At the end of a hand, if anyone has 100 or more, the game ends — lowest score wins.'] },
    { title: 'On Plajah', points: ['Tap 3 cards, then Pass. Lit cards are legal to play.', 'Online, you play another person with two CPUs at the table. You win the match if you finish lower than them.'] },
  ],
  terms: [{ term: 'Points', meaning: 'Hearts (1 each) and the Q♠ (13) — you want to avoid them.' }, { term: 'Broken', meaning: 'A heart has been played, so hearts may now be led.' }, { term: 'Shoot the moon', meaning: 'Take every point card: you get 0, everyone else 26.' }, { term: 'Void', meaning: 'Having no cards left in a suit.' }],
  tips: ['Pass the Q♠ unless you have lots of low spades to protect it.', 'Get void in a suit early so you can dump points on others.', 'Play your highest card that still loses the trick.', 'Watch out when one player is taking every heart — they may be shooting the moon.'],
  lessons: [
    { id: 'points', title: 'Points are bad', summary: 'Hearts and the queen of spades', steps: [
      { kind: 'read', text: 'In Hearts you want to take as few points as you can. Every heart is 1 point. The queen of spades is 13 — the most dangerous card in the deck.', visual: { kind: 'cards', cards: ['QS', 'AH', '7H', '2H'], label: 'Point cards' } },
      { kind: 'choice', id: 'ht-points', text: 'You took this trick. How many points?', visual: { kind: 'trick', plays: [{ who: 'Left', c: 'KS' }, { who: 'Across', c: 'QS' }, { who: 'Right', c: '5H' }, { who: 'You', c: 'AS' }], note: 'No trump' }, options: ['1', '13', '14', '0'], answer: 2, explain: 'Your A♠ won, so you take the Q♠ (13) plus the 5♥ (1) = 14 points. Ouch!' },
    ] },
    { id: 'pass', title: 'Passing cards', summary: 'Get rid of trouble', steps: [
      { kind: 'pick', id: 'ht-pass', text: 'Tap the most dangerous card in your hand to pass.', choices: { kind: 'cards', cards: ['QS', '3S', '9D', '4C', '2H'], label: 'Your hand' }, answer: ['QS'], explain: 'With only one low spade to protect it, the Q♠ is a 13-point bomb. Pass it!' },
      { kind: 'choice', text: 'Which way do you pass on the 4th hand?', options: ['Left', 'Right', 'Across', 'No pass — it\'s a hold hand'], answer: 3, explain: 'Left, right, across, hold — then it repeats.' },
    ] },
    { id: 'play', title: 'Following and ducking', summary: 'Lose tricks on purpose', steps: [
      { kind: 'pick', id: 'ht-first', text: 'First trick: clubs were led and you have no clubs. Tap a card you are allowed to play.', visual: { kind: 'trick', plays: [{ who: 'Left', c: '2C' }, { who: 'Across', c: 'KC' }] }, choices: { kind: 'cards', cards: ['QS', 'AH', '9H', 'JD'], label: 'Your hand' }, answer: ['JD'], explain: 'No points on the first trick: hearts and the Q♠ are off-limits while you have another card.' },
      { kind: 'pick', id: 'ht-duck', text: 'Diamonds were led and the K♦ is winning. Tap your best card — the highest one that still loses.', visual: { kind: 'trick', plays: [{ who: 'Left', c: '8D' }, { who: 'Across', c: 'KD' }] }, choices: { kind: 'cards', cards: ['AD', 'QD', '4D', '7S'], label: 'Your hand' }, answer: ['QD'], explain: 'The Q♦ loses to the K♦ and gets rid of a high card. Save the 4♦ for later.' },
      { kind: 'pick', id: 'ht-lead', text: 'You\'re leading and no heart has been played yet. Tap a card you may lead.', choices: { kind: 'cards', cards: ['2H', 'TH', '5C', '6D'], label: 'Your hand' }, answer: ['5C', '6D'], explain: 'Hearts can\'t be led until they\'re broken.' },
    ] },
    { id: 'moon', title: 'Shooting the moon', summary: 'The big gamble', steps: [
      { kind: 'choice', text: 'You took all 13 hearts AND the Q♠ this hand. What happens?', options: ['You score 26', 'You score 0 and everyone else scores 26', 'Nobody scores', 'You win the game'], answer: 1, explain: 'That\'s shooting the moon — a huge swing if you pull it off.' },
      { kind: 'choice', text: 'Scores: you 82, others 95, 99, 104. The game just ended. Who won?', options: ['The player with 104', 'You, with 82', 'The player with 99', 'Nobody'], answer: 1, explain: 'Someone reached 100, so the game ends — and the lowest score wins.' },
    ] },
  ],
};
