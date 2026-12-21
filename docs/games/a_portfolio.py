from build_assessments import cards, spots, plans, table, timeline, ul
FILE = 'plajah-games-assessment-2026-12-21.html'
L = {
  'apex': 'https://claude.ai/artifact/BbgxbGLzbaquGZLXYvkKQa', 'era': 'https://claude.ai/artifact/M29Rr45TNqYyfkW5AHRnZc',
  'vessel': 'https://claude.ai/artifact/JexkwgAMjBSfRsojYTqrUm', 'lex': 'https://claude.ai/artifact/XwBseUZeuV7PJDGfs3tTnR',
  'kith': 'https://claude.ai/artifact/YKf5dkjwP21vf6SWS7Ljpy', 'parlor': 'https://claude.ai/artifact/SStQDBcY8KKQCsd2UnYn7S',
}
a = lambda k, t: f'<a href="{L[k]}">{t}</a>'
DATA = dict(
  title='Plajah Games: honest assessment of the whole line-up', date='21 Dec 2026',
  search='A candid portfolio review of Plajah Games: Plajah Motorsport Apex, Era Clash (2D fighter and 3D campaign), Vesselbound, Lexicon, the Kith party games and the Plajah Parlor card, board and live party games. Readiness today against a realistic Q2 2027 target, focus tiers, shared risks, a 2027 calendar, an open-development model with weekly builds like Chromium, and ethical monetization rules.',
  eye='Plajah Games, the whole line-up', h1='Seven games, all early, all original. Q2 2027 is realistic for three of them.',
  lead='Every Plajah game has something nobody else has. Apex has the venues that are the real version of the TV channels. Era Clash has heroes from cultures games leave out. Vesselbound has the angel\'s tournament for souls. Lexicon saves the world by saving its words. Kith reads aloud mid-race. The Parlor brings Spades and Bid Whist to a live stream. The ideas aren\'t the problem. The problem is that seven fronts are open at once, most of them have never been played by anyone outside, and work stalls for weeks on whichever one isn\'t in front of you: Lexicon and Vesselbound have both been quiet for three weeks. Developing in the open fixes some of that, but only if each game has a clear next build and a clear gate.',
  pills=['Originality: high', 'Fronts open: 7', 'Outside players: none yet', 'Q2 2027: three can be strong'],
  note='Readiness is my judgement of how close each game is to being something a stranger would enjoy and come back to (0–100), today and at a realistic end of Q2 2027 if the plans in each assessment are followed.',
  chart_title='Readiness: today and realistic by end of Q2 2027', legend=['Ready today', 'Realistic by end of Q2 2027'],
  chart=[('Parlor', 60, 82, None, None), ('Era Clash 2D', 50, 76, None, None), ('Apex', 38, 66, None, None), ('Kith', 40, 64, None, None), ('Lexicon', 25, 55, None, None), ('Era Clash 3D', 25, 45, None, None), ('Vesselbound', 18, 40, None, None)],
  nav=[('lineup', 'Line-up'), ('focus', 'Focus'), ('open', 'Open development'), ('calendar', '2027 calendar'), ('risks', 'Shared risks'), ('money', 'Money rules'), ('q2', 'Q2 scorecard')],
  sections=[
    dict(id='lineup', eye='The line-up', h2='Where each game stands, its gate, and its own assessment.', body=table(['Game', 'Strongest asset', 'The gate', 'Q2 2027 target', 'Assessment'], [
      ['<b>Plajah Parlor</b>', 'Live, fair, Spades and Bid Whist niche, live-stream party games', 'Four humans at a table; moderation', 'Full tables nightly, safely moderated', a('parlor', 'Parlor')],
      ['<b>Era Clash 2D</b>', '15 historical warriors with real styles; Scholar mode', 'Rollback netcode and a training room', 'Played online every night', a('era', 'Era Clash')],
      ['<b>Plajah Motorsport Apex</b>', 'The world, the venues, festival + career', 'Frame rate and the first 20 minutes', 'Public moment late May–June', a('apex', 'Apex')],
      ['<b>Kith</b>', 'Quest, Racing and Tennis already designed; Voca read-aloud', 'Phones as controllers; art', '8 people on phones, one screen', a('kith', 'Kith')],
      ['<b>Lexicon</b>', 'Learning as the rescue mechanic', 'Accessibility, content, teacher view', 'One accessible chapter in classrooms', a('lex', 'Lexicon')],
      ['<b>Era Clash 3D</b>', 'Chapter I: naval battle, harbour city, real mocap', 'Performance; one look per character', 'Chapter I runs on mid-range', a('era', 'Era Clash')],
      ['<b>Vesselbound</b>', 'The angel\'s tournament; rhythm shooting', '2.1 GB, long loads, four games in one', 'A 30-minute slice that loads fast', a('vessel', 'Vesselbound')]])),
    dict(id='focus', eye='Focus', h2='Three tiers. Everything stays open, but not everything gets marketing.', body=cards([
      ('Lead (market these by Q2)', ul(['<b>Parlor:</b> already live, cheapest to finish, Plajah\'s core audience.', '<b>Era Clash 2D:</b> closest to a real competitive game; February is its month.', '<b>Apex:</b> the flagship; the June moment.'])),
      ('Build (weekly builds, small invites)', ul(['<b>Kith:</b> phones first, then a summer family push.', '<b>Lexicon:</b> classroom pilots in spring, summer reading for families.'])),
      ('Incubate (open, not promoted)', ul(['<b>Era Clash 3D:</b> grows behind the 2D fighter.', '<b>Vesselbound:</b> diet the assets, pick the core, story reveal at Easter.']))]) + '<p class="small dim" style="margin-top:14px">Why this order: the first three are the closest to done and each has a natural date in H1 2027. Spreading launch energy across seven would leave all seven half-seen.</p>'),
    dict(id='open', eye='Developing in the open, Chromium-style', h2='Release channels, a public changelog and a lab where players help shape each build.', body=cards([
      ('Channels per game', ul(['<b>Dev (weekly):</b> every Friday, labelled "Developer Build N". Anyone can opt in.', '<b>Beta (monthly):</b> the best weekly build, after a smoke test on a cheap laptop and a phone.', '<b>Stable:</b> what the catalog and TV shelf show by default.', 'Kids\' accounts only ever see Stable.'])),
      ('The Plajah Games Lab', ul(['One page on Plajah: every game\'s next build, its changelog and what feedback is wanted this week.', 'In-game "send feedback" with a screenshot, and opt-in telemetry (the playthrough coach already exists).', 'Contributors credited in the game and the changelog; top testers get early-tester cosmetics, never paid perks.'])),
      ('Rules that keep it honest', ul(['Every build says what it is and what is broken.', 'Clips are real gameplay, labelled with the build number.', 'A build that fails the smoke test doesn\'t ship that week; say so.', 'Commit and push each week: today a lot of work sits uncommitted on one branch.']))])),
    dict(id='calendar', eye='The 2027 calendar', h2='Each game has its own natural date. Use them instead of one big launch.', body=timeline([
      ('January', 'Weekly Dev builds start for Apex, Era Clash 2D and the Parlor. Forza Horizon 6 arrives on PS5 on 26 January.'),
      ('February', 'Black History Month: the Era Clash 2D warriors feature (after cultural review) and a Spades and Bid Whist tournament in the Parlor. Steam Next Fest February is cancelled.'),
      ('March–April', 'Vesselbound story reveal at Easter (28 March). Kith "play together" weekend over spring break. Apex Season 0 playtest in April. Lexicon classroom pilots. Injustice 3 lands in April.'),
      ('May–June', 'Apex\'s big moment: Forza Horizon 6\'s first anniversary (19 May), Summer Game Fest (expected early June), Steam Next Fest 14–21 June. Era Clash community tournament season begins. Kith and Lexicon summer family launch. Juneteenth Parlor events.'),
      ('H2 2027', 'October Next Fest as the fallback for anything that slips. Holidays: Project Grace and free festival and Parlor seasons for players you already have, not new launches.')])),
    dict(id='risks', eye='Shared risks', h2='The same five problems show up in every assessment.', body=spots([
      ('h', 'Performance on ordinary hardware', 'Apex, Era Clash 3D, Vesselbound and Lexicon are all WebGPU-first and all struggle on Intel laptops. A shared performance budget and a shared low tier (the playkit level) would help every game at once.'),
      ('h', 'Never played by outsiders', 'Most systems were checked by bots in hidden windows. The first weekly builds will find problems no test can. That is the point of building in the open, so start in January.'),
      ('h', 'Children\'s safety', 'Kith, Lexicon and the Parlor reach kids: voice consent, play-chip casino games, unmoderated drawings and names. Fix these before inviting strangers.'),
      ('m', 'Respect for real cultures and faith', 'Era Clash\'s real historical figures and Vesselbound\'s angels and judgment both need small reader panels from the communities involved.'),
      ('m', 'Uncommitted and forked work', 'Over a hundred uncommitted files on the Era Clash paths, untracked Vesselbound files, Kith only on a feature branch, and the Era Clash 3D engine a copy of Ravencrest\'s.'),
      ('m', 'One developer, many fronts', 'With AI sessions the output is huge, but attention is still one person\'s. The focus tiers exist to protect that.')])),
    dict(id='money', eye='Money rules for every game', h2='The same ethics everywhere, so players can trust every Plajah game.', body=plans([
      ('Always', 'What every game does', ul(['Free to start, with a real game, not a demo wall.', 'Prices shown plainly; owned purchases stay owned.', 'Money goes straight to the creator, artist, team or org it is for; Plajah never holds it.'])),
      ('Never', 'What no game does', ul(['No loot boxes or random paid packs.', 'No selling power in competitive games.', 'No chips for money, no paid refills, no tradeable items with cash value.', 'No purchases from child accounts.'])),
      ('One pass', 'Plajah+ for games', ul(['Plajah+ includes cosmetics and expansions across all games, a simple household price.', 'Single purchases always available for people who don\'t subscribe.', 'Schools and churches get group access free.']))])),
    dict(id='q2', eye='Q2 2027 scorecard', h2='What "going well" should mean by 30 June 2027, game by game.', body=table(['Game', 'Going well means', 'Watch for'], [
      ['<b>Parlor</b>', 'Four-seat tables full every evening; reports reviewed within a day', 'Empty tables; any push toward chip sales'],
      ['<b>Era Clash 2D</b>', 'Rollback online, training room, a community bracket', 'Online complaints about lag'],
      ['<b>Apex</b>', 'Steady frame rate on mid-range; the June moment landed', 'Freezes in clips; going wide too early'],
      ['<b>Kith</b>', 'Phone controllers, three finished courses, summer launch', 'Promises of "party" without online'],
      ['<b>Lexicon</b>', 'Read-aloud, hundreds of words, classes using the teacher view', 'Hardware in classrooms'],
      ['<b>Era Clash 3D</b>', 'Chapter I at 30+ fps on mid-range', 'Starting Act II before Chapter I runs'],
      ['<b>Vesselbound</b>', 'A slice under 300 MB that loads in 30 s', 'Adding systems before cutting scope']])),
  ],
  footer='This overview draws on six assessments written the same day: ' + ', '.join(a(k, t) for k, t in [('apex', 'Apex'), ('era', 'Era Clash'), ('vessel', 'Vesselbound'), ('lex', 'Lexicon'), ('kith', 'Kith'), ('parlor', 'Parlor')]) + '. Market dates as of 21 Dec 2026 (Forza Horizon 6 PS5 26 Jan 2027; Steam Next Fest Feb 2027 cancelled and June 14–21 listed; Summer Game Fest 2027 not yet officially dated). Prepared by Claude for Plajah, private draft.',
)
