// How to Play: Chess, Checkers, Dominoes, Tic Tac Toe. Rules match services/gamerNet/games/*; positions in the
// lessons are checked against the real rules in tests/howToPlay.test.ts.
import type { HowTo } from './types';

/** Build a checkers board from { index: piece }. */
export const ck = (pieces: Record<number, string>): string => Array.from({ length: 64 }, (_, i) => pieces[i] ?? '.').join('');
const CK_START = Array.from({ length: 64 }, (_, i) => { const r = Math.floor(i / 8), c = i % 8; return (r + c) % 2 === 1 ? (r < 3 ? 'r' : r > 4 ? 'b' : '.') : '.'; }).join('');
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const CHESS: HowTo = {
  id: 'chess', title: 'Chess', tagline: 'Two armies, one king each — trap the other king.', players: '2 players · White moves first',
  goal: 'Checkmate the other king: attack it so it has no safe square, no block and no capture to escape.',
  setup: ['8×8 board, a light square in each player\'s bottom-right corner.', 'Each side: 1 king, 1 queen, 2 rooks, 2 bishops, 2 knights, 8 pawns.', 'White moves first, then you take turns — one move each.'],
  sections: [
    { title: 'How the pieces move', points: [
      'King: one square any direction.', 'Queen: any distance in a straight line or diagonal.', 'Rook: any distance up, down, left or right.',
      'Bishop: any distance diagonally — it stays on its colour.', 'Knight: an "L" — two squares one way, then one to the side. The only piece that jumps over others.',
      'Pawn: one square forward (two on its first move); it captures one square diagonally forward.',
      'No piece except the knight can pass through another piece. Capture by moving onto an enemy piece.'] },
    { title: 'Check and checkmate', points: [
      'Check: your king is attacked. You must get out at once — move the king, block the attack, or capture the attacker.',
      'You may never make a move that leaves your own king in check.', 'Checkmate: in check with no way out. The game is over.'] },
    { title: 'Special moves', points: [
      'Castling: king moves two squares toward a rook, and the rook jumps to the other side of it. Only if neither has moved, the squares between are empty, and the king is not in check and does not pass through or land on an attacked square.',
      'En passant: if a pawn moves two squares and lands beside your pawn, your pawn may capture it as if it had moved one — only on the very next move.',
      'Promotion: a pawn that reaches the far row becomes a queen, rook, bishop or knight (usually a queen).'] },
    { title: 'Draws', points: [
      'Stalemate: the player to move is NOT in check but has no legal move — draw.', 'The same position three times — draw.',
      '50 moves each with no capture and no pawn move — draw.', 'Not enough pieces left to checkmate (e.g. king vs king) — draw.'] },
    { title: 'On Plajah', points: ['Tap a piece, then a highlighted square.', 'Online matches have a 90-second clock per move; running out loses.', 'Ranked matches move your chess rating on the Gamer Ledger.'] },
  ],
  terms: [{ term: 'Check', meaning: 'The king is under attack.' }, { term: 'Mate', meaning: 'Short for checkmate.' }, { term: 'Develop', meaning: 'Bring knights and bishops off the back row.' }],
  tips: ['Control the centre squares early.', 'Get your knights and bishops out before moving the queen.', 'Castle early to keep your king safe.', 'Before every move, ask: what is my opponent threatening?'],
  lessons: [
    { id: 'pieces', title: 'Meet the pieces', summary: 'The board, the army and the knight\'s jump', steps: [
      { kind: 'read', title: 'The starting position', text: 'White is at the bottom, Black at the top. Rooks in the corners, then knights, bishops, and the queen on her own colour beside the king. Pawns fill the second row.', visual: { kind: 'chess', fen: START_FEN } },
      { kind: 'choice', text: 'Which piece can jump over other pieces?', options: ['Bishop', 'Knight', 'Queen', 'Rook'], answer: 1, explain: 'Only the knight jumps. Everything else is blocked by pieces in the way.' },
      { kind: 'pick', text: 'Tap a square this knight can move to.', choices: { kind: 'chess', fen: '7k/8/8/8/3N4/8/8/K7 w - - 0 1' }, from: 'd4', answer: ['b3', 'b5', 'c2', 'c6', 'e2', 'e6', 'f3', 'f5'], explain: 'A knight moves in an "L": two squares one way, then one square to the side. From d4 it has eight landing squares.', hint: 'Two squares straight, then one to the side.' },
      { kind: 'pick', text: 'Tap a square this bishop can reach in one move.', choices: { kind: 'chess', fen: '8/7k/8/8/8/2B5/8/K7 w - - 0 1' }, from: 'c3', answer: ['b2', 'd2', 'e1', 'b4', 'a5', 'd4', 'e5', 'f6', 'g7', 'h8'], explain: 'Bishops slide any distance diagonally and always stay on the same colour.' },
      { kind: 'choice', text: 'How does a pawn capture?', options: ['One square straight ahead', 'One square diagonally forward', 'Any direction', 'It can\'t capture'], answer: 1, explain: 'Pawns move straight but capture diagonally — one square forward on either side.' },
    ] },
    { id: 'check', title: 'Check and checkmate', summary: 'Escape check, then deliver mate', steps: [
      { kind: 'read', text: 'When your king is attacked it is in check. You must fix it right away: move the king, put a piece in the way, or capture the attacker. If none works, it\'s checkmate.' },
      { kind: 'pick', id: 'backrank', text: 'White to move. The black king is boxed in by its own pawns. Move the rook to deliver checkmate.', choices: { kind: 'chess', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', marks: ['a1'] }, from: 'a1', mate: true, answer: ['a8'], explain: 'Ra8 is checkmate — the "back-rank mate". The king can\'t step forward because its own pawns block it.', hint: 'Look at the row the black king is on.' },
      { kind: 'choice', text: 'Your king is in check. Which of these is NOT allowed?', options: ['Move the king to a safe square', 'Block with another piece', 'Capture the attacking piece', 'Ignore it and move a pawn elsewhere'], answer: 3, explain: 'You must always get out of check. A move that leaves your king attacked is illegal.' },
    ] },
    { id: 'special', title: 'Castling, en passant, promotion', summary: 'The three special moves', steps: [
      { kind: 'pick', text: 'Castle kingside: tap where the white king lands.', choices: { kind: 'chess', fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', marks: ['e1'] }, from: 'e1', answer: ['g1'], explain: 'The king moves two squares toward the rook (e1→g1) and the rook hops over to f1. Castling tucks your king safely in the corner.' },
      { kind: 'choice', text: 'When can you NOT castle?', options: ['After the king has moved', 'When a bishop is still between king and rook', 'While in check', 'All of these'], answer: 3, explain: 'Castling needs an unmoved king and rook, empty squares between them, and no check on the way.' },
      { kind: 'read', title: 'En passant', text: 'If an enemy pawn moves two squares and lands right beside your pawn, you may capture it as if it had moved only one — but only on your very next move.' },
      { kind: 'choice', text: 'Your pawn reaches the last row. What happens?', options: ['It stays a pawn', 'It is promoted to a queen, rook, bishop or knight', 'It goes back to its start', 'You win'], answer: 1, explain: 'Promotion! Almost everyone picks a queen.' },
    ] },
    { id: 'draws', title: 'How games end in a draw', summary: 'Stalemate and friends', steps: [
      { kind: 'choice', id: 'stalemate', text: 'Black to move. The black king is not in check. Is this checkmate, stalemate, or neither?', visual: { kind: 'chess', fen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', marks: ['h8'] }, options: ['Checkmate — White wins', 'Stalemate — a draw', 'Neither — Black has a move'], answer: 1, explain: 'Black is not in check but every square is attacked, so Black has no legal move: stalemate, a draw. When you\'re winning, leave the king a square!' },
      { kind: 'choice', text: 'Which of these is also a draw?', options: ['The same position three times', 'Losing your queen', 'Castling twice', 'Moving a knight backward'], answer: 0, explain: 'Threefold repetition, the 50-move rule and not enough material to mate are draws too.' },
    ] },
  ],
};

export const CHECKERS: HowTo = {
  id: 'checkers', title: 'Checkers', tagline: 'Jump, capture, get crowned.', players: '2 players · Dark moves first',
  goal: 'Capture all your opponent\'s pieces or leave them with no legal move.',
  setup: ['8×8 board; pieces sit on the dark squares only.', '12 pieces each on the three rows nearest you.', 'Dark moves first. You play dark when you play the CPU.'],
  sections: [
    { title: 'Moving', points: ['Pieces move one square diagonally forward onto an empty dark square.', 'Kings move one square diagonally in any direction, forward or back.'] },
    { title: 'Jumping (capturing)', points: [
      'Jump over an enemy piece diagonally next to you into the empty square right behind it — the jumped piece is removed.',
      'Captures are compulsory: if you can jump, you must.', 'If after a jump you can jump again with the same piece, you must keep going — the whole chain is one move.'] },
    { title: 'Kings', points: ['A piece that reaches the far row is crowned a king. Its move ends there.', 'Kings can move and jump backward as well as forward.'] },
    { title: 'Winning and draws', points: ['You win when your opponent has no pieces left or no legal move.', '40 moves each with no capture and no plain piece moving is a draw.'] },
    { title: 'On Plajah', points: ['Tap a piece, then each landing square of the jump.', '60-second clock per move online.'] },
  ],
  tips: ['Keep your back row filled as long as you can — it stops enemy kings.', 'Trade pieces when you are ahead.', 'Pieces in the centre have more options than pieces on the edge.'],
  lessons: [
    { id: 'move', title: 'Moving pieces', summary: 'Diagonal, forward, one square', steps: [
      { kind: 'read', text: 'Your pieces are dark and move up the board. Each move is one square diagonally forward onto an empty dark square.', visual: { kind: 'checkers', board: CK_START } },
      { kind: 'pick', text: 'Tap a square this piece can move to.', choices: { kind: 'checkers', board: ck({ 42: 'b', 19: 'r' }), marks: [42] }, from: '42', answer: ['33', '35'], explain: 'Plain pieces move one square diagonally forward — two choices here.' },
    ] },
    { id: 'jump', title: 'Jumps are a must', summary: 'Forced captures and double jumps', steps: [
      { kind: 'pick', id: 'forced', text: 'An enemy piece is next to you. Tap where your piece lands after the jump you must make.', choices: { kind: 'checkers', board: ck({ 42: 'b', 46: 'b', 35: 'r', 3: 'r' }), marks: [42] }, from: '42', answer: ['28'], explain: 'Jump over the red piece into the empty square behind it. Because a capture is available, it is the only legal move.' },
      { kind: 'pick', id: 'double', text: 'Double jump! Tap the square where this piece finally stops.', choices: { kind: 'checkers', board: ck({ 56: 'b', 49: 'r', 35: 'r', 1: 'r' }), marks: [56] }, from: '56', answer: ['28'], explain: 'Jump the first piece to land in the middle, then you must keep jumping — the second piece too. The whole chain is one move.' },
      { kind: 'choice', text: 'You could jump an enemy piece, but you\'d rather make a different move. Can you?', options: ['Yes, jumping is optional', 'No, captures are compulsory'], answer: 1, explain: 'In American checkers you must take a jump when one is available.' },
    ] },
    { id: 'kings', title: 'Kings', summary: 'Crowning and moving backward', steps: [
      { kind: 'pick', text: 'Tap a square that crowns this piece.', choices: { kind: 'checkers', board: ck({ 10: 'b', 21: 'r' }), marks: [10] }, from: '10', answer: ['1', '3'], explain: 'Reaching the far row makes your piece a king (shown with a crown).' },
      { kind: 'choice', text: 'What can a king do that a plain piece can\'t?', options: ['Move two squares', 'Move and jump backward', 'Jump its own pieces', 'Move straight'], answer: 1, explain: 'Kings move one square diagonally in any direction — forward or back.' },
    ] },
  ],
};

export const DOMINOES: HowTo = {
  id: 'dominoes', title: 'Dominoes', tagline: 'Match the ends, empty your hand.', players: '2 players · Double-six set',
  goal: 'Be first to play all your tiles. Points come from the pips left in your opponent\'s hand — first to 100 wins.',
  setup: ['28 tiles (double-six set). 7 tiles each; the other 14 are the boneyard, face down.', 'The first hand opens with the highest double. Later hands start with the last hand\'s winner.'],
  sections: [
    { title: 'Your turn', points: ['Play one tile whose number matches either open end of the line.', 'If nothing fits, draw from the boneyard one tile at a time until you can play.', 'If the boneyard is empty and you can\'t play, you pass.'] },
    { title: 'Ending a hand', points: ['Going out (playing your last tile) scores the pips left in your opponent\'s hand.', 'Blocked: if neither player can play, the lighter hand wins and scores the other hand\'s pips. Equal hands score nothing.'] },
    { title: 'Winning', points: ['First to 100 points wins the game.'] },
    { title: 'On Plajah', points: ['Tap a tile to play it. If it fits both ends, pick an end.', 'Tap Draw when you can\'t play.'] },
  ],
  terms: [{ term: 'Pips', meaning: 'The dots on a tile.' }, { term: 'Boneyard', meaning: 'The face-down tiles you draw from.' }, { term: 'Double', meaning: 'A tile with the same number on both halves, like 6-6.' }],
  tips: ['Get rid of heavy tiles early — they count against you if you get caught.', 'Keep a variety of numbers so you can always match.', 'Watch which numbers your opponent can\'t play — they\'ll draw on them.'],
  lessons: [
    { id: 'match', title: 'Matching ends', summary: 'Which tiles can you play?', steps: [
      { kind: 'read', text: 'Tiles join end to end. Only the two open ends of the line matter.', visual: { kind: 'tiles', tiles: ['6-6', '6-3'], line: true, label: 'The line — open ends are 6 and 3' } },
      { kind: 'pick', id: 'dom-match', text: 'The open ends are 6 and 3. Tap a tile you can play.', visual: { kind: 'tiles', tiles: ['6-6', '6-3'], line: true, label: 'Line' }, choices: { kind: 'tiles', tiles: ['5-2', '3-1', '4-4', '6-1'], label: 'Your hand' }, answer: ['3-1', '6-1'], explain: '3-1 matches the 3 end, and 6-1 matches the 6 end. The others don\'t share a number with an open end.' },
      { kind: 'choice', text: 'None of your tiles match. What do you do?', options: ['Pass straight away', 'Draw from the boneyard until you can play', 'Play any tile', 'Lose the hand'], answer: 1, explain: 'Draw one at a time until a tile fits. Only when the boneyard is empty do you pass.' },
    ] },
    { id: 'score', title: 'Scoring', summary: 'Going out and blocked games', steps: [
      { kind: 'choice', id: 'dom-score', text: 'You go out. Your opponent still holds 5-4 and 2-0. How many points do you score?', visual: { kind: 'tiles', tiles: ['5-4', '2-0'], label: 'Their hand' }, options: ['2', '9', '11', '20'], answer: 2, explain: '5 + 4 + 2 + 0 = 11 pips.' },
      { kind: 'choice', text: 'Nobody can play and the boneyard is empty. You hold 8 pips, they hold 15. Who scores?', options: ['Nobody', 'You score 15', 'They score 8', 'You score 23'], answer: 1, explain: 'A blocked game goes to the lighter hand, which scores the other hand\'s pips.' },
    ] },
  ],
};

export const TIC_TAC_TOE: HowTo = {
  id: 'ttt', title: 'Tic Tac Toe', tagline: 'Three in a row.', players: '2 players · X goes first',
  goal: 'Get three of your marks in a row — across, down or diagonally.',
  setup: ['A 3×3 grid. X goes first, then O, taking turns.'],
  sections: [
    { title: 'Rules', points: ['On your turn, put your mark in any empty square.', 'Three in a row wins.', 'If all nine squares fill with no winner, it\'s a draw.'] },
  ],
  tips: ['Take the centre if it\'s free.', 'Always check: can I win right now? If not, must I block?', 'Make two threats at once (a "fork") — they can only block one.'],
  lessons: [
    { id: 'basics', title: 'Win and block', summary: 'The two questions every turn', steps: [
      { kind: 'pick', id: 'ttt-win', text: 'You are X. Tap the square that wins.', choices: { kind: 'ttt', board: 'XX-OO----' }, answer: ['2'], explain: 'Finish the top row. Win first — then you don\'t need to block O.' },
      { kind: 'pick', id: 'ttt-block', text: 'You are X. O threatens to win. Tap the square that blocks.', choices: { kind: 'ttt', board: 'O-XXO----' }, answer: ['8'], explain: 'O has the diagonal from the top-left through the centre. Block the bottom-right corner.' },
      { kind: 'choice', text: 'Best first move on an empty board?', options: ['A corner or the centre', 'An edge', 'It doesn\'t matter'], answer: 0, explain: 'The centre and corners are in the most lines, so they create the most chances to win.' },
    ] },
  ],
};
