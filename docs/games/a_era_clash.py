from build_assessments import cards, spots, plans, table, timeline, ul
FILE = 'era-clash-assessment-2026-12-21.html'
LEGEND = ['Era Clash today', 'Genre leaders (Street Fighter 6, Ghost of Tsushima)', 'Astra-built web demos', 'Spawn games']
DATA = dict(
  title='Era Clash, honest assessment', date='21 Dec 2026',
  search='A candid review of Era Clash, Plajah\'s historical-warrior fighting game: the 2D fighter with 15 warriors and the 3D samurai campaign. Quality scores against Street Fighter 6, Ghost of Tsushima and AI game builders, blind spots such as netcode and training mode, market timing, ethical monetization and an open-development plan to Q2 2027.',
  eye='Era Clash: the 2D fighter and the 3D campaign', h1='Two games under one name: a nearly-real fighter and a beautiful first chapter.',
  lead='The <b>2D fighter</b> is closer to finished than anything else in Plajah Games: 15 historical warriors with researched fighting styles, 15 stages, supers, cancels, a 24-chapter campaign, and a single-file build that runs at about 59 fps. What it lacks is what fighting-game players check first: a training mode and good online play. The <b>3D campaign</b> is a different, much bigger bet. Chapter I, Haru\'s story, has a naval battle, a living harbour city and real mocap work, but it is one chapter, it runs at 12–14 fps on an Intel laptop, and the end screen says Act II is still being built.',
  pills=['2D fighter: close', '3D campaign: one chapter', 'Netcode: the gate', 'Roster idea: excellent'],
  note='Scores are my judgement on a 0–100 scale, from the code, tests, memory notes and fidelity scores (Sayo 89.2%, Haru 71.8% against Kenne\'s Flow art). Most 3D visuals and frame rates were checked by bots, not seen live.',
  chart_title='Where Era Clash stands', legend=LEGEND,
  chart=[('2D combat depth', 62, 95, 20, 25), ('Online play', 15, 92, 5, 10), ('3D look', 64, 95, 35, 40), ('3D content', 15, 90, 15, 20), ('Performance', 35, 90, 60, 55), ('Story + canon', 40, 85, 15, 15), ('Uniqueness', 86, 60, 25, 30)],
  nav=[('verdict', 'Verdict'), ('genre', 'Vs the genre'), ('blind', 'Blind spots'), ('market', 'Market + timing'), ('money', 'Monetization'), ('open', 'Open development'), ('q2', 'Q2 2027')],
  sections=[
    dict(id='verdict', eye='The verdict', h2='Ship the 2D fighter properly first. Let the 3D campaign grow in the open behind it.', body=cards([
      ("What's genuinely strong", ul(['A roster nobody else has: Haru, Bjorn, Roland, Itzel, Chen, Maximus, and nine warriors from cultures games leave out: Shaka, Nzinga, Amanirenas, Lapu-Lapu, Hang Tuah, Naresuan, Tecumseh, Lautaro, Zumbi.',
        'Each fights with a style from the Combat Atlas (kendo parry, glima throws, kali echo, ginga dodge), not reskins.',
        'Real fighting-game bones: startup, active and recovery frames, hitstop, an input buffer, cancels, damage scaling, supers.',
        'The Scholar campaign: read the tale, then fight. Nobody in the genre does learning like that.',
        '3D: a naval fight, an explorable harbour city, rescues, climbing and real armour and kata study feeding the mocap.'])),
      ("What's holding it back", ul(['No training mode, no frame data on screen, no replays, no ranked play.',
        'Online is host-runs-everything WebRTC with copy-paste codes and no relay: the guest feels the full round trip. Fighting-game players now expect rollback.',
        'The 2D tale text is placeholder by Kenne\'s own word; Lapu-Lapu fights as a stand-in body.',
        '3D: one chapter, 12–14 fps on Kenne\'s Intel laptop, a 1–2 minute first shader compile, blank in the Windows app, 22 voice lines without audio.',
        'The 2D Muse paintings and the 3D Flow designs make Haru, Chen and Roland look like different people.'])),
      ('The three moves that matter most', ul(['<b>Rollback netcode plus a lobby</b> for the 2D game (a fixed-step sim is already there, which makes rollback feasible).',
        '<b>A training room</b> with frame data and input display, and a balance pass with numbers from bot mirror matches.',
        '<b>One look per character</b> across 2D and 3D, decided now, before more art is made.']))])),
    dict(id='genre', eye='Against the genre', h2='Original where it counts; years behind on the expected basics.', body=table(['', 'Era Clash 2D', 'Street Fighter 6 / Tekken 8', 'Era Clash 3D', 'Ghost of Tsushima'], [
      ['<b>Roster</b>', '15 historical warriors', '20–30+, years of DLC', '14 cast on the rig', 'One hero, many NPCs'],
      ['<b>Online</b>', 'Delay-based, manual codes', 'Rollback, lobbies, ranked', 'None (single-player)', 'Co-op mode'],
      ['<b>Training</b>', 'None', 'Deep labs', 'n/a', 'n/a'],
      ['<b>Content</b>', '24 campaign chapters (placeholder text)', 'Story + arcade + World Tour', '1 chapter', '25–50 hours'],
      ['<b>Runs in a browser</b>', 'Yes, ~59 fps', 'No', 'Yes, but heavy', 'No'],
      ['<b>Learning built in</b>', 'Scholar mode', 'No', 'Chronicle readings', 'No']])),
    dict(id='blind', eye='Blind spots', h2='What a fighting-game player, a reviewer or a parent would find first.', body=spots([
      ('h', 'Netcode', 'Delay-based play with no relay (no TURN) fails for many home networks and feels bad past short distances. One bad online session clip defines a fighter.'),
      ('h', 'No training mode', 'The community judges fighters in the lab. Without it, the depth you built can\'t be seen.'),
      ('h', 'Respect for real people and cultures', 'Shaka, Nzinga, Amanirenas, Tecumseh and others are real ancestors to living communities. A cultural review (names, dress, weapons, tale text) by people from those communities protects the best thing about the game.'),
      ('h', '3D performance and reach', '12–14 fps on an iGPU, 946 MB of assets, a minute-plus first compile, and no WebGPU on Android TV WebView. Most players would never see Chapter I run well.'),
      ('m', 'Balance with no data', '15 fighters, no win-rate data. Bot mirror matches can produce a first table before humans play.'),
      ('m', 'Engine fork', 'The 3D core is a copy of Ravencrest\'s, so fixes in one don\'t reach the other.'),
      ('m', 'Uncommitted work', '106 changed or untracked files under Era Clash paths, and the 12-20 Haru work is not on master.'),
      ('l', 'Elohim tie unconfirmed', 'The time-seam hook into the Legend of Elohim was discussed but is not in the code or canon docs.')])),
    dict(id='market', eye='Market and timing', h2='The 2D fighter has a real date: February 2027. The 3D campaign should not be marketed before summer.', body=cards([
      ('Who it\'s for', '<p>Fighting-game fans who want something original and free to play in a browser; families and schools drawn by the Scholar mode; and communities who rarely see their heroes in games. That last group is the story only Era Clash can tell.</p>'),
      ('The calendar', '<p><b>February 2027</b> is Black History Month in the US: Nzinga, Shaka, Amanirenas and Zumbi are a natural, respectful feature if the cultural review is done. <b>April 2027:</b> Injustice 3 is due, so fighting-game attention is high but crowded. <b>Summer:</b> EVO season (2027 Las Vegas dates not announced yet): a Plajah community tournament fits there, with rollback in place.</p>'),
      ('What limits it', '<p>Fighting games live or die online. Marvel Tokon, Street Fighter 6 and Tekken 8 set the bar, and Virtua Fighter\'s next game is due in 2027. A free browser fighter can win attention, but not keep it with delay-based netcode.</p>')])),
    dict(id='money', eye='Three monetization plans that fit Plajah', h2='Every fighter free to play. Pay for stories and looks, never for power.', body=plans([
      ('Plan 1 · fair roster', 'All fighters free, cosmetics paid', ul(['Every warrior playable by everyone, forever: no character paywall in a competitive game.', 'Historically grounded alternate outfits and stage variants for sale, priced on the item.', 'A share of each culture-themed cosmetic credited to the artist who designed it.'])),
      ('Plan 2 · tales', 'Campaign chapters as owned books', ul(['2D tales free; 3D chapters sold one at a time once each is finished.', 'Bundled with the matching Chronicle reading (the learning layer).', 'Schools and churches get a free classroom licence for the Scholar mode.'])),
      ('Plan 3 · community', 'Sponsored tournaments, no entry fees', ul(['Plajah runs free community tournaments.', 'Local businesses or orgs sponsor the prize pool directly (no money held by Plajah).', 'Streams on Livewire with the creator keeping their share.']))])),
    dict(id='open', eye='Developing in the open', h2='Weekly builds suit a fighter well: the community will tell you what\'s broken.', body=timeline([
      ('Jan 2027', 'Training room, frame data display, TURN relay and a lobby. Weekly "Developer Build" with patch notes in fighting-game style (frame changes listed).'),
      ('Feb 2027', 'The 2D fighter\'s public moment: a Black History Month feature on the African and diaspora warriors, after cultural review; Scholar mode for classrooms. Rollback in testing.'),
      ('Mar–Apr', 'Rollback live, first balance patch from match data, first community bracket. 3D: performance pass (character LOD, compile warm-up), Chapter I playable on mid-range hardware.'),
      ('May–June', 'Community tournament season. A 3D Chapter I reveal trailer made in the real game, labelled as early. Act II build starts in the open.')])),
    dict(id='q2', eye='Where it should be by the end of Q2 2027', h2='Realistic target: a 2D fighter people play online every night, and a 3D chapter that runs.', body=cards([
      ('Achievable', ul(['Rollback online with lobbies.', 'Training room and frame data.', 'Real tale text for all six tales.', 'Lapu-Lapu finished; one look per fighter decided.', '3D Chapter I at 30+ fps on mid-range.'])),
      ('Stretch', ul(['Ranked play.', 'Two new fighters with full cultural review.', 'Act II greybox playable.'])),
      ('Not by Q2', ul(['The full 3D campaign.', '3D versus mode.', 'Console release.']))])),
  ],
  footer='Sources: public/games/era-clash/index.html and rig2d.js, games/era-clash-3d (campaign.ts, chapter1.ts, naval.ts, flowTwins.ts, core/castRig.ts), docs/ERA_CLASH_ROSTER_ART.md, docs/era-clash-3d-*.md, Plajah memory notes on Era Clash, git history to 20 Dec 2026. Market dates as of 21 Dec 2026. Prepared by Claude for Plajah, private draft.',
)
