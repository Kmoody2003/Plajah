from build_assessments import cards, spots, plans, table, timeline, ul
FILE = 'vesselbound-assessment-2026-12-21.html'
LEGEND = ['Vesselbound today', 'Genre leaders (Destiny 2, Warframe, Returnal)', 'Astra-built web demos', 'Spawn games']
DATA = dict(
  title='Vesselbound, honest assessment', date='21 Dec 2026',
  search='A candid review of Vesselbound (Rift Realm), Plajah\'s rhythm-graded third-person shooter set in the Legend of Elohim: quality scores against Destiny 2, Warframe and AI game builders, blind spots such as a 2.1 GB download and long loads, market timing, ethical monetization and an open-development plan to Q2 2027.',
  eye='Vesselbound (the Rift Realm)', h1='The strongest premise in Plajah Games, buried under four games\' worth of scope.',
  lead='A banished archangel, still loyal to God, holds a yearly tournament where souls fight for one second life. That is a premise with real pull, and Vesselbound pairs it with a genuinely unusual mix: a shooter where shots on the beat hit harder, a fighting-game melee layer with parries, and a living forest with predators, foraging and prayer. But today it is four games in one build (arena shooter, survival forest, story campaign, rhythm game), about 90% of the campaign is placeholder, and the web build weighs 2.1 GB with a cold load measured at 274 seconds.',
  pills=['Premise: excellent', 'Scope: far too wide', 'Load + size: the gate', 'Campaign: ~2 chapters'],
  note='Scores are my judgement on a 0–100 scale, from the code, the look-gap document and fidelity scores (characters 0.82–0.84 against sheets, gate 0.95). Current frame rate is unknown; the last numbers are from November.',
  chart_title='Where Vesselbound stands', legend=LEGEND,
  chart=[('Premise + canon', 88, 80, 20, 25), ('Moment-to-moment feel', 50, 92, 30, 35), ('Rendered look', 52, 92, 35, 40), ('Content', 15, 95, 15, 20), ('Load + performance', 12, 85, 60, 55), ('Multiplayer', 0, 95, 10, 25), ('Uniqueness', 82, 55, 25, 30)],
  nav=[('verdict', 'Verdict'), ('genre', 'Vs the genre'), ('blind', 'Blind spots'), ('market', 'Market + timing'), ('money', 'Monetization'), ('open', 'Open development'), ('q2', 'Q2 2027')],
  sections=[
    dict(id='verdict', eye='The verdict', h2='Pick one game inside Vesselbound and finish it. The rest waits.', body=cards([
      ("What's genuinely strong", ul(['The canon: the angel\'s tournament for souls, three tries then judgment, Lucifer\'s demons corrupting the light, titans at every level\'s end. It ties straight into the Legend of Elohim.',
        'Movement Kenne asked for: fast, nimble, double jump, dashes, grapple, bat wings and glide.',
        'Rhythm-graded shooting and a parry-based melee layer: a combination I have not seen in a shipped shooter.',
        'Elderwood: a 2 km living forest with predators that see, hear and smell, foraging with lookalike plants, prey herds and a soul meter.'])),
      ("What's holding it back", ul(['2.1 GB of assets, a 274 s cold load on an RTX 4070 and a forest that ran about 10 fps with ~50k draw calls in November.',
        'Of three defined campaigns, only Aegis chapter 1 and Stalker chapter 1 are playable; the rest are placeholder cards.',
        'PvP and co-op fall back to free roam; the design bible\'s 3v3 to 20v20 arenas don\'t exist.',
        'The public page sells "10-minute Domination", which is not where the work went, and its control text contradicts Kenne\'s decision (left mouse fires).',
        'Art Kenne rejected (moth, bat, Grovewarden pass 1) and replacements owned by another tool, not yet landed.'])),
      ('The three moves that matter most', ul(['<b>Choose the core:</b> I\'d choose the campaign run (Elderwood plus Stalker chapter 1, ending in a titan). It is the story only Plajah has.',
        '<b>Make it load:</b> a first playable slice under 300 MB and under 30 seconds, streaming the rest.',
        '<b>Fix the public page:</b> correct the controls and describe what is really there.']))])),
    dict(id='genre', eye='Against the genre', h2='Rich ideas, no multiplayer, and a footprint the web can\'t carry yet.', body=table(['', 'Vesselbound', 'Destiny 2 / Warframe', 'Returnal / Hades', 'Astra / Spawn web shooters'], [
      ['<b>Hook</b>', 'Souls fight for a second life', 'Space magic loot', 'Death loop story', 'Usually none'],
      ['<b>Combat</b>', 'Rhythm-graded guns + parry melee', 'Gunplay gold standard', 'Bullet-hell precision', 'Basic'],
      ['<b>Content</b>', '~2 chapters', 'Hundreds of hours', '15–30 hours', 'Minutes'],
      ['<b>Multiplayer</b>', 'None', 'Core', 'Co-op (Returnal)', 'Some'],
      ['<b>Install / load</b>', '2.1 GB web, ~4.5 min cold', '100 GB+ install', '50 GB install', 'Instant']])),
    dict(id='blind', eye='Blind spots', h2='What would stop a player before the first fight.', body=spots([
      ('h', 'Download and load time', 'A web player gives a game about 10–20 seconds. A 4-minute cold load on a high-end card means almost nobody reaches the forest.'),
      ('h', 'Identity drift', 'Arena shooter, survival forest, story campaign and rhythm game are each a full game. Splitting effort four ways is why each is thin.'),
      ('h', 'Faith content handled with care', 'Angels, demons, judgment and prayer are central. Done well, it is a rare game for faith audiences; done carelessly, it offends the same people. A small faith-reader panel from Plajah\'s churches should read the canon.'),
      ('m', 'No outside players yet', 'Telemetry and the playthrough coach exist, but nobody outside has played. The first weekly build will surprise you.'),
      ('m', 'Name not checked', 'No trademark or store search for "Vesselbound" has been done.'),
      ('m', 'Split art pipeline', 'Characters are locked to another tool\'s sessions; uncommitted soul-core and surface files from 19 Dec sit outside git.'),
      ('l', 'Public page mismatch', 'The catalog text gives the old mouse controls.')])),
    dict(id='market', eye='Market and timing', h2='Don\'t race the shooters in 2027. Use the story moments instead.', body=cards([
      ('Who it\'s for', '<p>Players who want a story-led action game with meaning, including faith audiences who rarely get one made with respect, and fans of the Legend of Elohim films and universe.</p>'),
      ('The calendar', '<p>The shooter market is the most crowded in games, and GTA VI and the annual shooters own the holidays. Vesselbound\'s moments are its own: <b>Easter 2027 (28 March)</b> for a canon and story reveal, and <b>summer</b> for a first playable slice. A broad launch belongs in late 2027 or 2028, not before the load problem is solved.</p>'),
      ('What limits it', '<p>Web reach versus asset weight. Until the first slice fits in a normal download, the native desktop build (Plajah HQ tier) is the realistic home for the full forest.</p>')])),
    dict(id='money', eye='Three monetization plans that fit Plajah', h2='No loot boxes in a game about souls.', body=plans([
      ('Plan 1 · story', 'Free first chapter, owned campaigns', ul(['Stalker chapter 1 free.', 'Each vessel\'s full campaign sold once, owned forever.', 'Price stated plainly; no time-limited pressure.'])),
      ('Plan 2 · universe', 'Legend of Elohim bundle', ul(['Campaigns, the films and the soundtrack in one Plajah bundle.', 'The music credited to its composers in the in-game player.', 'Churches can gift codes to youth groups.'])),
      ('Plan 3 · cosmetics', 'Vessel finishes only', ul(['Earned and paid looks for vessels; never weapons or stats.', 'No random packs: you see exactly what you buy.', 'Seasonal tournament cosmetics earned by play.']))])),
    dict(id='open', eye='Developing in the open', h2='Open the forest slowly: a small, fast build first.', body=timeline([
      ('Jan 2027', 'Decide the core. Fix the public page. Asset diet: compressed textures, impostors, stream by zone. Target first slice under 300 MB.'),
      ('Feb–Mar', 'Weekly "Developer Build" of the campaign slice to 50–100 invited players, half of them from faith communities. Story reveal at Easter.'),
      ('Apr–May', 'Stalker chapter 1 end to end with a modelled titan boss; Grovewardens rebuilt; first outside telemetry read.'),
      ('June', 'Public slice, clearly labelled early. Multiplayer stays on the roadmap, not in the build.')])),
    dict(id='q2', eye='Where it should be by the end of Q2 2027', h2='Realistic target: one excellent 30-minute chapter that loads fast.', body=cards([
      ('Achievable', ul(['Slice loads in under 30 s on a mid-range PC.', 'Stalker chapter 1 complete with a titan.', '30 fps on Intel at the low tier.', 'Canon read by a faith panel.'])),
      ('Stretch', ul(['Aegis chapter 1 polished too.', 'Two-player co-op prototype.'])),
      ('Not by Q2', ul(['PvP arenas.', 'All five vessel campaigns.', 'The full survival layer in the public build.']))])),
  ],
  footer='Sources: games/rift-realm/src (modes/index.ts, campaign/data.ts, weapons.ts, vessels.ts, danger/, ents/, world/), docs/rift-realm-*.md, data/plajahGamesCatalog.ts, Plajah memory notes on Rift Realm and the Vesselbound canon, git history to 19 Dec 2026. Prepared by Claude for Plajah, private draft.',
)
