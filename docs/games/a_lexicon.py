from build_assessments import cards, spots, plans, table, timeline, ul
FILE = 'lexicon-assessment-2026-12-21.html'
LEGEND = ['Lexicon today', 'Learning-game leaders (Prodigy, Duolingo ABC)', 'Astra-built web demos', 'Spawn games']
DATA = dict(
  title='Lexicon: The Unwriting, honest assessment', date='21 Dec 2026',
  search='A candid review of Lexicon: The Unwriting, a 3D word and math action-adventure on Plajah: quality scores against learning-game leaders and AI game builders, blind spots, classroom readiness, market timing for schools and families, ethical monetization and an open-development plan to Q2 2027.',
  eye='Lexicon: The Unwriting', h1='The best idea in Plajah Games, with the least finished school side.',
  lead='Learning is the <em>rescue mechanic</em> inside a real 3D action-adventure: you strike an Unwritten creature, then save its word by spelling, weighing or solving it, and the world repaints. No big learning game does that. But under the idea sits a thin game: 46 words, regions never played end to end, no accessibility features, and nothing a teacher can use. It is a beautiful seed that has had no design attention for three weeks.',
  pills=['Idea: excellent', 'Content: thin', 'Classroom: not ready', 'Accessibility: missing'],
  note='Scores are my judgement on a 0–100 scale, from the code, tests and review shots. Nobody has played Lexicon end to end, so "gameplay" is an estimate.',
  chart_title='Where Lexicon stands', legend=LEGEND,
  chart=[('Core idea', 90, 70, 35, 40), ('Rendered look', 62, 70, 40, 45), ('Gameplay depth', 35, 75, 30, 35), ('Learning content', 18, 90, 10, 10), ('Classroom tools', 5, 85, 0, 0), ('Accessibility', 8, 70, 10, 10), ('Uniqueness', 88, 45, 30, 35)],
  nav=[('verdict', 'Verdict'), ('genre', 'Vs the genre'), ('blind', 'Blind spots'), ('market', 'Market + timing'), ('money', 'Monetization'), ('open', 'Open development'), ('q2', 'Q2 2027')],
  sections=[
    dict(id='verdict', eye='The verdict', h2='Finish one temple, make it readable for a 7-year-old, then let teachers in.', body=cards([
      ("What's genuinely strong", ul(['A learning loop that is the game, not a quiz in front of it: lock on, strike, then save the word in slowed time (missing letter, arithmetic with hidden operands, word weight A=1…Z=26).',
        'Words as powers: the Lyre turns typed words (LIGHT, TIME, GROW, RAIN, OPEN, MEND) into spells, and physics puzzles (gear ratios, mirrors, counterweights, a pendulum slowed by TIME) teach without saying so.',
        'A world that shows the stakes: erasure drains the painted world to ink sketch, then to white. A Black lead, Kenne\'s own score, 12 villagers with routines.',
        'Built on playkit as the first Game Studio adventure, so teachers or creators could one day edit its levels and rules.'])),
      ("What's holding it back", ul(['46 words in 3 tiers. A learning product needs hundreds per age band, tied to standards.',
        'Six regions exist in code (village, Temple of Numerals, cavern, mine cart, rapids, the Wilds) but none has been played end to end; there is no sign-off on names or canon.',
        'No read-aloud, dyslexia font, text size, contrast or reduce-motion, in a reading game whose youngest band is ages 7–10.',
        'Performance was last measured in November, before half the world was added. School Chromebooks are untested.'])),
      ('The three moves that matter most', ul(['<b>One finished slice:</b> the village and the Temple of Numerals, about 30 minutes, played end to end and signed off.',
        '<b>Wire in what Plajah already has:</b> the read-aloud and learning-support layer, and a word list per age band from the year curriculum.',
        '<b>A teacher view:</b> assign a band, see which words and skills each child rescued. That is what turns a nice game into something a school adopts.']))])),
    dict(id='genre', eye='Against the genre', h2='Unique in design, far behind in what schools actually buy.', body=table(['', 'Lexicon', 'Prodigy Math', 'Duolingo ABC / Math', 'Astra / Spawn web games'], [
      ['<b>Learning inside the action</b>', 'Yes: rescue mechanic', 'Quiz gate before a turn', 'Lesson is the game', 'Rarely'],
      ['<b>Content depth</b>', '46 words, generated math', 'Huge, standards-mapped', 'Huge, adaptive', 'Shallow'],
      ['<b>Teacher tools</b>', 'None', 'Strong (free core)', 'Light', 'None'],
      ['<b>Accessibility</b>', 'None yet', 'Good', 'Very good', 'Varies'],
      ['<b>Production look</b>', '3D, painted, WebGPU', '2D cartoon', '2D polished', 'Varies'],
      ['<b>Runs on a school Chromebook</b>', 'Unknown', 'Yes', 'Yes', 'Usually']])),
    dict(id='blind', eye='Blind spots', h2='The gaps that would stop a school, a parent or a reviewer.', body=spots([
      ('h', 'No accessibility in a reading game', 'Children who struggle to read are the ones a word game should serve. Read-aloud already exists in Plajah (the learning-support layer); it is simply not wired in.'),
      ('h', 'Content volume', '46 hard-coded words cannot carry a school year. Move words to project data, generate lists per band from the year curriculum, and add spelling and vocabulary ladders.'),
      ('h', 'Children\'s privacy', 'Saves are local only, which is safe, but there is no age gate or parental consent path. Anything that adds accounts, chat or analytics for under-13s has to meet the updated COPPA rule and school data agreements first.'),
      ('m', 'School hardware', 'WebGPU-first 3D on low-end Chromebooks is a real risk. A 2D or low-detail "classroom mode" may be needed.'),
      ('m', 'No playthrough evidence', 'Region set pieces were built in one pass each and never reviewed in a full run. Lexicon is also outside the shared telemetry and playthrough coach.'),
      ('m', 'Canon not confirmed', 'Kenne never signed off the invented names (Glossa Hollow, the Redactor, Hushlings) or what "combat triggers after the word" means.'),
      ('l', 'Code shape', 'main.ts is 2,566 lines. Fine now, but a classroom mode and teacher hooks will be easier after a split.')])),
    dict(id='market', eye='Market and timing', h2='Two doors with fixed calendars: schools buy in spring, families play in summer.', body=cards([
      ('Families (first)', '<p>Parents want screen time that is clearly good for their kids. A beautiful 3D adventure where reading saves the world is an easy story to tell, and it fits Plajah\'s churches, homeschool groups and families. <b>Window:</b> the summer reading slide, June to August 2027.</p>'),
      ('Schools (second)', '<p>Teachers adopt free tools that show progress; districts buy in spring for the autumn. <b>Window:</b> pilot classrooms February to May 2027, so that a school-ready build exists by July for August back-to-school. Missing spring means waiting a year for district budgets.</p>'),
      ('What limits it', '<p>Trust (privacy and safety), proof of learning, and the hardware in classrooms. None is solved by more levels; all are solved by the teacher view, accessibility and a low-spec mode.</p>')])),
    dict(id='money', eye='Three monetization plans that fit Plajah', h2='Free to play and learn, always. Pay for more world, or for the classroom.', body=plans([
      ('Plan 1 · families', 'Free core, paid chapters', ul(['The first temple and village free forever, no ads, no loot.', 'New regions sold as one-time chapters (a book you own), honest price on the box.', 'Family sharing included: one purchase covers the household.'])),
      ('Plan 2 · schools', 'Free for teachers, paid for districts', ul(['Every teacher and class free, including the teacher view.', 'Districts pay per school for rostering, standards reports and support.', 'No student data sold or used for ads, written into the agreement.'])),
      ('Plan 3 · creators', 'Teacher-made levels', ul(['Teachers and creators build word worlds in Game Studio.', 'Free to share; creators can sell premium packs, keeping most of the price (Plajah\'s direct-sales rule).', 'Every pack reviewed for children\'s safety before it is listed.']))])),
    dict(id='open', eye='Developing in the open', h2='Weekly builds work here too, but the early testers should be teachers and parents.', body=timeline([
      ('Jan 2027', 'Wire read-aloud and text options; play the village and temple end to end; fix what breaks. Weekly build on Plajah with a public changelog.'),
      ('Feb–Mar', 'Word lists per age band from the year curriculum; a simple teacher view (assign a band, see rescued words). Invite 5–10 classrooms and a homeschool group.'),
      ('Apr–May', 'Chromebook and phone performance pass; a low-detail classroom mode; the second region finished. Collect the pilot classes\' results.'),
      ('June', 'Summer launch for families: "Lexicon summer reading". Pilot results become the story for district conversations.')])),
    dict(id='q2', eye='Where it should be by the end of Q2 2027', h2='Realistic target: one excellent chapter, accessible, with a working teacher view.', body=cards([
      ('Achievable', ul(['30–45 minutes of finished, signed-off play.', 'Read-aloud and dyslexia-friendly text options.', 'Hundreds of words across three bands.', 'A teacher view used by real classes.'])),
      ('Stretch', ul(['A second chapter.', 'Typing-free mode for younger players.', 'A Game Studio template teachers can edit.'])),
      ('Not by Q2', ul(['District rostering and formal standards reports.', 'The full open world.', 'A paid chapter: earn trust first.']))])),
  ],
  footer='Sources: games/lexicon (words.ts, ciphers.ts, guide.ts, cavern.ts, setpieces.ts, wilds.ts), playkit/learning/challenges.ts, docs/lexicon-direction.md, docs/lexicon-visual-identity.md, data/plajahGamesCatalog.ts, Lexicon tests and review shots. Prepared by Claude for Plajah, private draft.',
)
