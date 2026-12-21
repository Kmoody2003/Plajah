from build_assessments import cards, spots, plans, table, timeline, ul
FILE = 'kith-assessment-2026-12-21.html'
LEGEND = ['Kith today', 'Genre leaders (Mario Kart, Mario Tennis, Rayman)', 'Astra-built web demos', 'Spawn games']
DATA = dict(
  title='Kith party games, honest assessment', date='21 Dec 2026',
  search='A candid review of the Kith party games on Plajah: Kith Racing, Kart Kombat, Kith Tennis, Kith Quest (a 12-stage platformer), Crystal Scramble and Chora\'s Beat Garden. Quality scores against Nintendo party games and AI game builders, blind spots such as no online play and unfinished art, market timing for families, ethical monetization and an open-development plan to Q2 2027.',
  eye='Kith Party: Racing, Kart Kombat, Tennis, Quest and the minigames', h1='A real family collection, missing the one thing a party game needs: other people.',
  lead='Kith has more finished game design than its looks suggest. <b>Kith Racing</b> has six courses, drifting, tricks, gliders, seven items and ten specials. <b>Kith Tennis</b> has real scoring, spin and doubles. <b>Kith Quest</b> has 12 stages over two worlds, four bosses, 11 playable characters, three difficulty levels and an assist mode. The tests make bots clear every stage. But it is a "party" brand with no online play, no phone controllers and a two-player limit. Art is finished on one of the six courses, and 8 of the 10 Kith are still procedural drawings.',
  pills=['Design: strong', 'Art: 1 of 6 courses', 'Multiplayer: couch, 2 max', 'Mascot: unclear'],
  note='Scores are my judgement on a 0–100 scale, from the code and tests (39 Kith Party, 33 Quest, 11 Tennis, 9 Kombat test cases). Nobody has measured frame rate on real hardware, and Kenne hasn\'t heard the new scores yet.',
  chart_title='Where Kith stands', legend=LEGEND,
  chart=[('Game design', 68, 95, 25, 35), ('Look + art', 40, 95, 35, 40), ('Content', 55, 90, 15, 20), ('Multiplayer', 18, 95, 10, 30), ('Music + sound', 55, 90, 20, 20), ('Brand clarity', 35, 98, 15, 20), ('Uniqueness', 60, 70, 25, 30)],
  nav=[('verdict', 'Verdict'), ('genre', 'Vs the genre'), ('blind', 'Blind spots'), ('market', 'Market + timing'), ('money', 'Monetization'), ('open', 'Open development'), ('q2', 'Q2 2027')],
  sections=[
    dict(id='verdict', eye='The verdict', h2='Make Kith playable together from phones, then finish the art on what people actually play.', body=cards([
      ("What's genuinely strong", ul(['Kith Quest: two worlds, routes, chests, lore, bosses, an adaptive score and an assist mode. A complete game shape.',
        'Voca Word Boost: say a word aloud for a boost. Reading practice inside a kart racer is a family hook no competitor has.',
        'One cast (Reello, Chora, Moki, Zippi, Nori, Pippa, Bram, Luma, Tavi, Fenn) across six genres, with ads already cut for all six games.',
        'Gamepad and touch support, a Party Cup, and a TV shelf that calls it living-room multiplayer.'])),
      ("What's holding it back", ul(['No online play, no matchmaking, no phone-as-controller, two humans at most; Kith Quest is single-player.',
        'Art pass done for Crestfall only; the other five courses and eight Kith are placeholders by the benchmark\'s standard.',
        'Tutto, the intended mascot, appears only in Quest and on the kids channel; the Tutto model and rename sit on an unmerged branch.',
        'Three names for the same games in code and UI (Kith Circuit vs Kith Racing, Kith Kombat vs Kart Kombat vs Kith Kart).',
        'Placeholder sound effects in Quest; Lyria music depends on an experimental outside service.'])),
      ('The three moves that matter most', ul(['<b>Phones as controllers:</b> join a TV or laptop game by code, up to 8 players. That is what makes it a party game, and Plajah already has join-by-code for live games.',
        '<b>Art where people look:</b> finish two more courses and the four most-played Kith; hide the rest until done.',
        '<b>One brand:</b> decide whether Tutto fronts Kith, merge or drop the branch, and fix the names.']))])),
    dict(id='genre', eye='Against the genre', h2='Nintendo sets the bar, so play the angle Nintendo can\'t: free, any device, together.', body=table(['', 'Kith', 'Mario Kart / Mario Party', 'Jackbox', 'Astra / Spawn web games'], [
      ['<b>Price to start</b>', 'Free, browser', 'Console + game', 'Paid packs', 'Free'],
      ['<b>Players</b>', '2 local', 'Up to 4 local, 24 online', 'Up to 8 on phones', 'Usually 1'],
      ['<b>Content</b>', '6 courses, 12 stages, tennis, battle', 'Huge', 'Many party games', 'Small'],
      ['<b>Learning</b>', 'Voca read-aloud boost', 'None', 'None', 'None'],
      ['<b>Art</b>', '1 course finished', 'Best in class', 'Stylised, finished', 'Varies']])),
    dict(id='blind', eye='Blind spots', h2='What a parent, a kid or a reviewer would hit first.', body=spots([
      ('h', 'Party without the party', 'The concourse says "couch and phone party games", but the code has no phone play and caps at two players. That promise needs to be true or changed.'),
      ('h', 'Children\'s speech consent', 'Voca listens to kids\' voices. The consent check exists but GamesView doesn\'t pass the child profile yet, so it is unclear what happens for a child account today.'),
      ('h', 'Nintendo comparison', 'Positioning as "Mario Kart in a browser" invites a comparison Kith will lose. Lead with the read-aloud boost, the cast and free play together.'),
      ('m', 'Unmeasured performance', 'No real-device frame rates; 66 MB of assets for the collection.'),
      ('m', 'Not on master', 'The Kith work is on the feature branch; whether it is live in production is unverified.'),
      ('l', 'Two fidelity tiers', 'The older 2D minigames look a generation behind the 3D games beside them.')])),
    dict(id='market', eye='Market and timing', h2='Families play together in school holidays. Plan for summer and the holidays.', body=cards([
      ('Who it\'s for', '<p>Families, church youth groups, classrooms on a Friday afternoon, and kids on cheap laptops and tablets. Free and no install is the real advantage over consoles.</p>'),
      ('The calendar', '<p><b>Spring break (March–April)</b> for a first "play together" weekend once phones work. <b>Summer (June–August)</b> for the main family push, paired with Lexicon summer reading. <b>Holidays 2027</b> for the full collection, alongside Project Grace.</p>'),
      ('What limits it', '<p>Kids\' games carry the strictest rules: no open chat, consent for voice, no pushy spending. Get these right first and Kith becomes something parents recommend.</p>')])),
    dict(id='money', eye='Three monetization plans that fit Plajah', h2='Kids are never sold to. Parents buy, once, clearly.', body=plans([
      ('Plan 1 · free collection', 'Everything playable, cosmetics earned', ul(['All games free, no ads in kids\' modes.', 'Kart and outfit cosmetics earned by play only for child accounts.', 'No purchases at all from a child account.'])),
      ('Plan 2 · family pass', 'One-time expansion packs', ul(['New courses and Quest worlds sold to parents as one-time packs.', 'Family sharing included; no subscription needed.', 'Plajah+ households get them included.'])),
      ('Plan 3 · groups', 'Free for churches and classrooms', ul(['Youth groups and classes play free, with a leader view for party nights.', 'Optional donation to the org, paid directly to it.', 'Voca reading progress shown to teachers.']))])),
    dict(id='open', eye='Developing in the open', h2='Families are good testers if the build is honest about being early.', body=timeline([
      ('Jan 2027', 'Phones as controllers (join by code) for Racing and Tennis, up to 8. Fix names, decide on Tutto. Weekly build with a family-friendly changelog.'),
      ('Feb–Mar', 'Art pass on two more courses and four Kith; real sound effects in Quest; device frame-rate check on a cheap laptop and a tablet. First "family game night" test with church groups.'),
      ('Apr–May', 'Kith Quest two-player co-op; online racing with friends by code; child voice consent wired end to end.'),
      ('June', 'Summer family launch with Lexicon summer reading.')])),
    dict(id='q2', eye='Where it should be by the end of Q2 2027', h2='Realistic target: 8 people on phones racing on one screen, on three finished courses.', body=cards([
      ('Achievable', ul(['Phone controllers, 8 players.', '3 of 6 courses with finished art.', 'Kith Quest polished with real SFX.', 'One brand and one set of names.'])),
      ('Stretch', ul(['Online with friends by code.', 'Quest co-op.'])),
      ('Not by Q2', ul(['Public matchmaking for kids (needs moderation first).', 'All 10 Kith fully modelled.']))])),
  ],
  footer='Sources: components/kithParty (KithParty.tsx, catalog.ts, race.ts, circuit3d.ts, tennis.ts, kombat.ts, quest/), docs/KITH_QUEST.md, docs/kith-party, tests/kith*, services/gamerNet/registry.ts, Plajah memory notes on Kith. Prepared by Claude for Plajah, private draft.',
)
