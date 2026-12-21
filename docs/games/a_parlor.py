from build_assessments import cards, spots, plans, table, timeline, ul
FILE = 'parlor-assessment-2026-12-21.html'
LEGEND = ['Plajah Parlor today', 'Leaders (Chess.com, Board Game Arena, Jackbox)', 'Astra-built web demos', 'Spawn games']
DATA = dict(
  title='Plajah Parlor: card, board and live party games, honest assessment', date='21 Dec 2026',
  search='A candid review of Plajah\'s card, board and live party games: Spades, Bid Whist, Tunk, Dominoes, Euchre, Hearts, Chess, Checkers, play-chip Hold\'em and Blackjack, Solitaire, Rhythm Checkers, tournaments, How to Play lessons, Parlor cosmetics and the live stream party games Sketch Rush, Brain Rush, Crowd Says and Impostor Night. Scores, blind spots, market timing, ethical monetization and an open-development plan to Q2 2027.',
  eye='Plajah Parlor: cards, boards and live party games', h1='Already live, quietly good, and one feature away from a real community: four people at a Spades table.',
  lead='This is the most finished part of Plajah Games, and it\'s already in production. There are 16 titles. The server referees every move and hides each player\'s hand. There are tournaments, lessons that are tested against the real rules, earned deck skins, and Rhythm Checkers, which nobody else has. The live party games are a real Plajah idea: viewers join a creator\'s stream from the feed with one tap. Its niche is clear and valuable. Spades, Bid Whist, Tunk and Dominoes are staples of Black American family life, and the big sites barely serve them. The catch is that partner games put you with a CPU partner, because the engine only seats two humans.',
  pills=['Live in production', 'Niche: real', 'Seats: 2 humans max', 'Moderation: half built'],
  note='Scores are my judgement on a 0–100 scale. The last recorded test runs were 119 passing (table games) and 20 (live games); I did not re-run them. Memory notes say most of the UI was never seen on a real phone.',
  chart_title='Where the Parlor stands', legend=LEGEND,
  chart=[('Rules + fairness', 85, 95, 30, 35), ('Catalog breadth', 35, 95, 15, 25), ('Social play', 40, 90, 10, 30), ('Live / stream play', 62, 75, 5, 20), ('Polish + feel', 50, 85, 25, 30), ('Safety + moderation', 42, 85, 10, 25), ('Uniqueness', 72, 50, 20, 30)],
  nav=[('verdict', 'Verdict'), ('genre', 'Vs the field'), ('blind', 'Blind spots'), ('market', 'Market + timing'), ('money', 'Monetization'), ('open', 'Open development'), ('q2', 'Q2 2027')],
  sections=[
    dict(id='verdict', eye='The verdict', h2='Put four real people at the table, and make the Parlor the home of Spades online.', body=cards([
      ("What's genuinely strong", ul(['Server-refereed play with hidden hands stripped per seat, seeded deals and signed results: fair by design.',
        'The culture: Spades, Bid Whist, Tunk and Dominoes alongside Chess, Checkers, Euchre, Hearts and Solitaire.',
        'How to Play lessons and an in-game coach for 11 games, proven by tests that replay each lesson against the real rules.',
        'Live party games (Sketch Rush, Brain Rush, Crowd Says, Impostor Night) played inside a creator\'s stream; child accounts never put on a stream.',
        'Rhythm Checkers, earned Gilded and Living deck tiers, and tournaments from 2 to 128 players with no entry fees.'])),
      ("What's holding it back", ul(['Two human seats per table: in Spades, Euchre and Bid Whist your partner is a CPU. That is not how anyone plays Spades.',
        'Weak chess CPU, no difficulty levels.',
        'Chat reports are stored but nobody can read them in an admin view; no block or mute found.',
        'Lesson progress and equipped cosmetics are saved only on one device, against Plajah\'s sync-everywhere rule.',
        'No daily deal or daily puzzle to bring people back.'])),
      ('The three moves that matter most', ul(['<b>Four-seat tables</b> with invites and "fill with CPU" only when nobody joins.', '<b>Moderation that works:</b> a review queue for reports, block and mute.', '<b>A daily Spades hand</b> everyone plays, with a shared leaderboard: the habit loop.']))])),
    dict(id='genre', eye='Against the field', h2='Small catalog, strong niche, one idea nobody else has.', body=table(['', 'Plajah Parlor', 'Chess.com / Lichess', 'Board Game Arena / Pogo', 'Jackbox'], [
      ['<b>Spades, Bid Whist, Tunk, Dominoes</b>', 'Yes', 'No', 'Some, thin', 'No'],
      ['<b>Catalog</b>', '16 titles + 4 live', 'Chess only, very deep', '900+ (BGA)', '50+ party games'],
      ['<b>Four humans at a table</b>', 'Not yet', 'n/a', 'Yes', 'Up to 8–10'],
      ['<b>Inside a live stream</b>', 'Yes, one tap from the feed', 'Watch only', 'No', 'Streamer plays, viewers on phones'],
      ['<b>Lessons</b>', 'Tested lessons + coach', 'Excellent', 'Rules pages', 'n/a'],
      ['<b>Money</b>', 'Play chips, earned cosmetics', 'Subscription', 'Subscription / ads', 'Paid packs']])),
    dict(id='blind', eye='Blind spots', h2='The risks that grow with players.', body=spots([
      ('h', 'Simulated gambling within reach of kids', 'Hold\'em and Blackjack use play chips only, which is right, but child accounts can reach them. Age-gate both, and never sell chips, refill them for money or make skins tradeable: that turns the Parlor into a social casino and breaks the no-held-money rule.'),
      ('h', 'Moderation is half built', 'Reports go into a collection nobody reads; drawings and nicknames in live games are not moderated; no block or mute. Fix before inviting strangers at scale.'),
      ('m', 'Never seen on a phone', 'Invites, the touch layout and the rail cards were checked in emulation only. Live party games were not tested on the real Go Live path.'),
      ('m', 'Cheating at scale', 'The referee stops illegal moves, but there is no engine detection in chess and no collusion detection in Hold\'em or Hearts. Fine while small; plan for it before rankings matter.'),
      ('m', 'Progress lost between devices', 'Lessons and cosmetics on one device only.'),
      ('l', 'No game-show channel', 'The live party games could be a FAST channel (a hosted nightly show) and aren\'t yet.')])),
    dict(id='market', eye='Market and timing', h2='This one doesn\'t need a launch. It needs the right nights.', body=cards([
      ('Who it\'s for', '<p>Families and friends who already play these games at kitchen tables, cookouts and reunions; church fellowship nights; creators who want interactive streams. This is Plajah\'s core audience, already here.</p>'),
      ('The calendar', '<p><b>Now through February:</b> four-seat Spades and a Black History Month Spades and Bid Whist tournament. <b>Juneteenth and family reunion season (June–August 2027):</b> the Parlor\'s biggest natural moment. <b>Thanksgiving to New Year:</b> family game nights, paired with Project Grace.</p>'),
      ('What limits it', '<p>Not competition but empty tables. A card room with nobody in it feels dead. Scheduled game nights and invites from chat beat open matchmaking at this size.</p>')])),
    dict(id='money', eye='Three monetization plans that fit Plajah', h2='Never chips for money. Earned looks, venues, and hosted nights.', body=plans([
      ('Plan 1 · Parlor+', 'Venues and skins, priced plainly', ul(['Deck skins and table venues: earned by play, with some also for sale at a shown price.', 'No random packs, no chip sales, no refills for money.', 'Included in Plajah+.'])),
      ('Plan 2 · hosted nights', 'Creators and orgs run game nights', ul(['A creator or church hosts a live Parlor night on stream.', 'Viewers can tip the host directly (no money held by Plajah).', 'Plajah takes only its standard fee.'])),
      ('Plan 3 · sponsored tournaments', 'Free entry, sponsored prizes', ul(['Local businesses sponsor Spades and Dominoes tournaments.', 'Prizes paid by the sponsor straight to the winner; never entry fees.', 'Adults-only brackets for any prize of value.']))])),
    dict(id='open', eye='Developing in the open', h2='The Parlor is live, so build in public with the players already there.', body=timeline([
      ('Jan 2027', 'Four-seat tables and invites; moderation review queue, block and mute; age gate on Hold\'em and Blackjack; sync lessons and cosmetics.'),
      ('Feb 2027', 'Black History Month Spades and Bid Whist tournament with a live stream; a real-phone pass on every table.'),
      ('Mar–Apr', 'Daily hand and daily puzzle; better chess CPU with levels; piece sets for board games.'),
      ('May–June', 'Weekly hosted game-show night (a FAST channel slot); Juneteenth and reunion season events.')])),
    dict(id='q2', eye='Where it should be by the end of Q2 2027', h2='Realistic target: full tables every evening, safely moderated.', body=cards([
      ('Achievable', ul(['Four humans at Spades, Euchre and Bid Whist.', 'Working reports, block and mute.', 'Daily hand with a leaderboard.', 'Progress synced everywhere.'])),
      ('Stretch', ul(['A weekly game-show channel.', 'Ranked ladders.'])),
      ('Not by Q2', ul(['A 100-game catalog: depth beats breadth here.', 'Anything involving real-money prizes from players.']))])),
  ],
  footer='Sources: services/gamerNet (table.ts, registry.ts, games/, rhythm/, howto/, tourney/, cosmetics/), services/liveGames, components/games/table, components/liveGames, routes/gamerSocial.ts and gamerRealtime.ts, docs/GAMER_NETWORK.md, GAMER_SOCIAL.md, GAMER_TOGETHER.md, LIVE_PARTY_GAMES.md. Prepared by Claude for Plajah, private draft.',
)
