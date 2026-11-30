# Parish Stack: Catholic and Orthodox on Plajah Elevate

Status: draft, 2026-11-30. Phase 1 started the same night (templates, calendars, memorials, Mass intentions core, sacramental register core). Everything else below is planned work for the week of 2026-12-01.

> Not canonical or legal advice. Sections marked **CANONIST GATE** need sign-off from a diocesan chancellor or canon lawyer (Catholic) or a jurisdiction's chancery (Orthodox) before launch.

## 1. Why this market

Catholic and Orthodox parishes are served by older database products that cover the parish office and stop there. Nobody gives them the whole parish: office, sacraments, liturgy, media, school, music, giving and the diocese above them in one account.

| | Catholic (US) | Orthodox (US) |
|---|---|---|
| Parishes | ~16,000–17,000 (CARA; 19,705 in 1988) | ~2,370 (2010 Atlas; GOA 525, OCA largest) |
| Structure | ~195 dioceses and eparchies, Latin and Eastern Catholic | ~20 jurisdictions (GOA, OCA, Antiochian, Serbian, Romanian, Russian, Coptic, Ethiopian, Armenian …) |
| Who buys | Diocese picks census, accounting and reporting, often for every parish. Parish picks web, messaging, giving, livestream, scheduling | Mostly the parish council and priest. Some jurisdictions push a standard (GOA + Leadership 100 Orthodox Software Initiative on PDS) |
| Incumbents | ParishSOFT (Ministry Brands; 9,000+ parishes, 185+ dioceses), PDS / ACS, MinistryPlatform, Diocesan.com Camino, Sacramentum, ManageMyParish, OSV | PDS Church Office with an Orthodox setup, POP (built by Serbian Orthodox priests), ChMeetings (Coptic), spreadsheets |
| Pain | 5–8 tools per parish that don't talk; slow data conversions; ~3,500 parishes without a resident priest so staff are shared | Volunteer offices, many languages, two calendars, festival-driven budgets, nothing built for them |

There is no independent market study on whether these churches are underserved. The evidence is the vendor landscape and the fact that Orthodox priests are building their own apps.

## 2. The promise

**One account from the chancery to the pew.** A diocese (or Orthodox metropolis) sees its parishes rolled up. Each parish keeps its own page, feed, funds and people. Families keep one Plajah ID for life, so their sacramental history follows them between parishes.

## 3. What only Plajah can do

| Need | Catholic | Orthodox | Built on |
|---|---|---|---|
| Sacramental register that follows the person | Baptism register is the master record. Marriage, ordination, profession, declaration of nullity and others are sent back as notations to the baptism parish (c. 535 §2). Today this is paper and mail | Same idea for baptism/chrismation, marriage, ordination; jurisdiction certificates | Plajah ID hash chain (`services/plajahId`), new `sacramentsCore.ts` |
| Diocese + parish in one account | Census, accounting, assessments (cathedraticum), annual appeal (DSA/CSA) rolled up | Metropolis / Archdiocese reporting (GOA Total Commitment, OCA assessments) | Org permission model, Finance Hub ledger, `plajah-ops` DB |
| Liturgical calendar that drives everything | Seasons, solemnities, holy days of obligation, readings | Old (Julian) and Revised Julian calendars, Paschalion, fasting days, name days | New `liturgicalCalendar.ts` |
| Mass intentions | Schedule + stipend ledger; one stipend per Mass; collective intentions rules (c. 945–958) **CANONIST GATE** | Commemoration lists (diptychs) for living and departed | New `massIntentionsCore.ts` |
| Memorials | Anniversary Masses, All Souls book | Mnemosyna at 3rd, 9th, 40th day and yearly; Soul Saturdays | New `memorialsCore.ts` (same shape as the yahrzeit engine) |
| Volunteer scheduling | Lectors, extraordinary ministers, servers, ushers, music | Altar servers, readers, chanters, prosphora bakers | Huddles / scheduled roles |
| Safe environment | Diocesan training and background-check tracking for every volunteer and employee | Jurisdiction safe-church policies (e.g. GOA, OCA) | People + credential records |
| Faith formation | OCIA, First Communion, Confirmation, school | Church school, catechumens | Christian Ed hub, Academia |
| Many languages | Spanish, Vietnamese, Tagalog, Polish, Chaldean/Arabic | Greek, Church Slavonic, Arabic, Romanian, Serbian, Ge'ez, Armenian, Coptic | Verse, Ambo ASR captions + translation, Stage |
| Festival fundraising | Parish festivals, fish fries, raffles (licence gate) | The Greek / Lebanese / Serbian festival is often the year's biggest income | Fundraising core: ticketing, POS, raffles, auctions, sponsors |
| Giving | Offertory, second collections, appeal pledges | Stewardship pledges | Dues (FAIR_SHARE), Giver Care retention |
| Music | OneLicense reporting, choir | Byzantine and Slavic chant, choir | Chora |
| Livestream | Mass, funerals, weddings | Divine Liturgy, vespers | Livewire |
| Beyond the parish | Cemeteries with plot maps, property, schools, diocesan newspaper, Catholic Charities | Monasteries, camps, festivals | Terra, Build, Academia, Journalism, nonprofit tools |

## 4. Templates (phase 1, built)

Two new entries in `services/faithTraditions.ts`, both `orgType: 'CHURCH'`:

- **catholic**: Parish, Pastor, Parochial Vicar, Deacon, Mass, Faith Formation, Ministries, offertory. Departments: Parish Office & Sacraments, Finance Council, Pastoral Council, Liturgy (Mass schedule + liturgical ministers), Music, Faith Formation & OCIA, Youth Ministry, St. Vincent de Paul, Knights / Altar Society, Safe Environment (internal), Bereavement & Funerals (internal), Cemetery (internal), Facilities, Media. Funds: Offertory, Second Collections, Diocesan Annual Appeal (pass-through), Mass Intentions (restricted), Poor Box / St. Vincent de Paul (restricted), Capital Campaign, Faith Formation, School Tuition.
- **orthodox**: Parish, Priest (Proistamenos / Rector), Deacon, Divine Liturgy, Church School, Ministries, stewardship. Departments: Parish Council, Stewardship & Finance, Liturgy & Altar, Choir & Chanters, Church School, Philoptochos / Ladies' Society, Youth (GOYA / Teens SOYO), Festival, Prosphora & Coffee Hour, Memorials & Bereavement (internal), Safe Church (internal), Facilities, Media. Funds: Stewardship, Festival, Candle & Icon Offerings, Memorial Offerings, Philoptochos (restricted), Metropolis / Archdiocese Commitment (pass-through), Building Fund.

Setup wizard: picking **Church** now asks "Which tradition?" with Protestant / non-denominational, Catholic and Orthodox cards. `guessTradition` recognises older orgs by name (Catholic, Parish of St., Basilica, Greek/Antiochian/Serbian/Coptic Orthodox, Theotokos …).

Words are respectful common US usage and every one is renamable. Jurisdiction presets (GOA, OCA, Antiochian, Serbian, Coptic, Ethiopian, Eastern Catholic) adjust youth group names, calendar and languages. **Phase 2.**

## 5. Liturgical calendar (phase 1, built)

`services/liturgicalCalendar.ts`, pure functions, tested:

- `westernEaster(year)` (Gregorian computus) and `orthodoxPascha(year)` (Julian computus converted to the civil Gregorian date).
- `julianToGregorian` / `gregorianToJulian` for Old Calendar parishes (13-day offset 1900–2099, computed generally).
- **Catholic year** (`catholicYear`): Advent, Christmas season, Ordinary Time, Lent, Triduum, Easter season, Pentecost; US holy days of obligation with the Saturday/Monday abrogation rule for Jan 1, Aug 15 and Nov 1; Ascension marked as diocese-dependent (Thursday or transferred to Sunday).
- **Orthodox year** (`orthodoxYear`, calendar `'new' | 'old'`): Pascha, Palm Sunday, Ascension, Pentecost, the 12 Great Feasts, Great Lent, Apostles' Fast, Dormition Fast, Nativity Fast, Soul Saturdays; fixed feasts shift 13 days for Old Calendar parishes while the Paschal cycle is the same for both.
- `orthodoxFastOn(date)`: strict / wine & oil / fish / fast-free, from the Paschal and fixed cycles plus Wednesdays and Fridays. Parish can override; local practice varies.

Lectionary readings are **not** shipped. NABRE is licensed by the USCCB; the Orthodox lectionary text needs a translation licence (e.g. AGES Initiatives). Readings link out until licences are in place.

## 6. Memorials (phase 1, built)

`services/memorialsCore.ts`: for a date of repose, the 3rd, 9th, 40th day, 6-month, 1-year and yearly memorials (Orthodox), or the anniversary Mass dates (Catholic), each moved to the nearest Sunday or Saturday by parish setting. Feeds the Memorials panel and, in phase 2, the give button "Offer a memorial" and the bulletin.

## 7. Mass intentions (phase 1 core, built; UI phase 2)

`services/massIntentionsCore.ts`:

- An intention = for whom (living / deceased), requested by, Mass slot, stipend (optional, in cents), note.
- `validateSchedule` enforces one stipend intention per Mass; a **collective** Mass is allowed only when every donor is told and agrees, at most twice a week, and the celebrant keeps one stipend (c. 948, AAS 1991 decree *Mos iugiter*). Excess stipends are flagged to forward to the diocese. **CANONIST GATE**
- Stipends go to the restricted Mass Intentions fund, straight to the parish (no held money). The diocesan stipend amount is a setting.
- Orthodox parishes use the same structure as **commemoration lists** (names for the living and the departed read at the Proskomedia), with no stipend rules.

## 8. Sacramental register (phase 1 core, built; storage phase 2)

`services/sacramentsCore.ts`:

- Entry types: baptism, reception into full communion, first communion, confirmation, marriage, holy orders, religious profession, declaration of nullity, funeral (Catholic); baptism, chrismation, marriage, ordination, funeral (Orthodox).
- Each entry has book / page / number, officiant, sponsors or witnesses, parish, Plajah ID of the person.
- `notationsFor(entry)` returns the notations owed to the baptism parish (c. 535 §2, c. 1122 marriage, c. 1054 orders, c. 1685 nullity) with the receiving parish and the text to write in the margin.
- `certificateFields(entry, purpose)` builds a baptismal certificate. Marriage-preparation certificates must be issued within 6 months (common diocesan rule; configurable).
- **Confidential by design**: adoption, legitimation and nullity fields are never on a certificate unless the canon allows, and only the pastor and parish secretary role can read them. **CANONIST GATE**
- Phase 2 storage: `sacramentalRecords` and `sacramentalNotations` in the ops DB, writes only by pastor/secretary roles, every change hash-chained into the person's Plajah ID history, and parish-to-parish notation delivery with a receipt.

## 9. Diocese and metropolis layer (phase 3)

- A diocese org owns parish orgs (parent link already exists in the permission model). Diocesan roles read rolled-up census counts, sacrament counts, finance statements and safe-environment compliance, never private pastoral notes.
- Annual reports (Catholic *Status Animarum*, Orthodox jurisdiction reports) generated from the register and ledger.
- Assessments and appeal: diocese sets a formula, parish sees what it owes, money moves parish → diocese directly.
- Data import from ParishSOFT, PDS and spreadsheets (CSV maps), with a free conversion promise. Slow conversions are the incumbent's most common complaint.

## 10. Phases

| Phase | Ships | When |
|---|---|---|
| 1 | Templates + setup picker, liturgical calendars, fasting, memorials, Mass intention rules, sacramental register rules and notations, Faith Tools panels, tests | Built 2026-11-30, uncommitted |
| 2 | Storage + UI for register and intentions, certificates (PDF via Tela print), memorial give button, bulletin builder, volunteer schedule for liturgical ministers, safe-environment tracker, jurisdiction presets | Week of 2026-12-01 |
| 3 | Diocese / metropolis roll-up, assessments and appeal, imports, cemetery plots on Terra, annual reports | December |
| 4 | Licensed readings, Byzantine chant library in Chora, multilingual services in Ambo + Stage | After licences |

## 11. Go to market

Detroit first, matching the existing focus:

- Archdiocese of Detroit regrouped parishes into **Families of Parishes** that share clergy and staff. That shared-office problem is our pitch.
- Chaldean Catholic Eparchy of St. Thomas (Southfield), Ukrainian Catholic parishes.
- Greek, Antiochian, Romanian, Serbian, Coptic and Ethiopian Orthodox parishes across the metro.

Start with 2–3 Orthodox parishes for a fast reference, and one Detroit Family of Parishes as a pilot. Diocesan deals take 12–24 months and an RFP; plan for that and do not discount to win them.

## 12. Risks

- Long diocesan sales cycle and a painful migration off ParishSOFT.
- Canon law details vary by diocese; every rule in §7–8 is a setting with a safe default, and goes through the **CANONIST GATE**.
- Licences: NABRE (USCCB), OneLicense for hymns, Orthodox liturgical translations.
- Sacramental records are among the most sensitive records a church holds. Role-locked, audited, never public.

## Sources

- ParishSOFT: https://parishsoft.com/about · https://www.parishsoft.com/blog/why-dioceses-choose-parishsoft · reviews https://www.capterra.com/p/12500/ParishSOFT-Church-Management/reviews/
- PDS Greek Orthodox: https://www.acstechnologies.com/parish-data/ministries/greek-orthodox/
- Orthodox Software Initiative: https://l100.org/news/9j1g0wksvriyuivomiro8p66vwxguz
- Parish Operations Platform: https://easterndiocese.org/news/2973/parish-operations-platform-a-visionary-project/
- MinistryPlatform sacrament tracking: https://pushpay.com/blog/sacrament-tracking/
- CARA statistics: https://cara.georgetown.edu/faqs · Pew: https://www.pewresearch.org/short-reads/2014/11/06/the-number-of-u-s-catholics-has-grown-so-why-are-there-fewer-parishes/
- Atlas of American Orthodox Christian Churches: https://www.assemblyofbishops.org/news/2011/atlas-american-orthodox-christian-churches · https://firstthings.com/american-orthodoxy-by-the-numbers/
