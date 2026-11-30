// faithTraditions — one template per faith tradition for Elevate orgs (orgType CHURCH or RELIGIOUS).
//
// Before this, every RELIGIOUS org was seeded with the church template (Christian Education, Worship Teams,
// Deacons, "Senior Pastor"). A tradition here carries its own words, departments, funds, role titles,
// page sections, giving buttons and tools (prayer times, yahrzeit, zakat, dues …), plus a page design.
// Pure data + helpers: no Firebase, safe for the browser, the server and tests.
//
// Words were chosen to be the common, respectful English usage in US congregations; every one is renamable.

import type { GivingFund, Ministry, OrgType } from '../types';

export type FaithTraditionKey =
  | 'christian' | 'catholic' | 'orthodox' | 'jewish' | 'muslim' | 'hindu' | 'sikh' | 'buddhist' | 'bahai' | 'unitarian' | 'jain' | 'interfaith';

/** Christian traditions: orgType CHURCH. 'christian' keeps the original church seeds (Protestant / non-denominational). */
export const CHRISTIAN_FAMILY: FaithTraditionKey[] = ['christian', 'catholic', 'orthodox'];
export const isChristianFamily = (k?: string | null): boolean => !!k && (CHRISTIAN_FAMILY as string[]).includes(k);

/** Tools a tradition turns on. Each maps to a panel in components/elevate/faith/FaithToolsHub. */
export type FaithTool = 'prayerTimes' | 'hijri' | 'zakat' | 'ramadan' | 'yahrzeit' | 'hebrewDates' | 'shabbatMode' | 'dues' | 'serviceBookings' | 'festivals'
  | 'liturgicalYear' | 'orthodoxCalendar' | 'memorials' | 'massIntentions' | 'sacraments';

/** Sections the public page shows, in order (rendered by OrgHub / the template preview). */
export type FaithPageSection = 'hero' | 'prayerTimes' | 'gatherings' | 'give' | 'school' | 'calendar' | 'memorial' | 'feed' | 'leaders' | 'visit';

export interface FaithVocab {
  house: string;          // "church", "synagogue", "masjid"
  leader: string;         // lead clergy / lead role title
  leaderPlural: string;
  assistant: string;      // second clergy role
  gathering: string;      // main weekly gathering
  school: string;         // education department name
  departments: string;    // what departments are called ("Ministries", "Committees")
  giving: string;         // the general word for gifts
  giveCta: string;        // main give button
  members: string;        // "congregation", "community", "sangha"
  sermons: string;        // media label for teachings
  prayerWall: string;
  text?: string;          // scripture / sacred text, for study tools
}

export interface FaithDesign {
  /** Page palette: background, surface, accent, accent2, ink. Contrast checked in tests. */
  bg: string; surface: string; accent: string; accent2: string; ink: string;
  /** Abstract pattern for hero + cards. No figurative or sacred imagery is drawn by Plajah. */
  pattern: 'girih' | 'arches' | 'lotus' | 'waves' | 'rays' | 'dots' | 'star9' | 'lines';
  heroLine: string;       // suggested hero tagline (admin edits)
}

type Seed = Omit<Ministry, 'id'> & { templateKey: string };
type FundSeed = Omit<GivingFund, 'id'>;

export interface FaithTradition {
  key: FaithTraditionKey;
  label: string;          // "Jewish — synagogue / temple"
  short: string;          // "Synagogue"
  blurb: string;
  orgType: OrgType;       // CHURCH for christian, RELIGIOUS otherwise
  vocab: FaithVocab;
  departments: Seed[];
  /** First fund is the default on the give page. */
  funds: FundSeed[];
  /** Role title overrides by Elevate role key (services/elevateRoles). Keys not listed keep their label. */
  roleTitles: Record<string, string>;
  tools: FaithTool[];
  page: FaithPageSection[];
  /** Extra give buttons on the page, in order (fund names must exist in `funds`). */
  giveButtons: { label: string; fund: string }[];
  design: FaithDesign;
  /** Plain notes the setup screen shows (e.g. who may give). */
  notes?: string[];
  /** Only members of the faith may give to the main fund (shown as a note on the give page). */
  givingMembersOnly?: boolean;
}

const d = (templateKey: string, name: string, iconEmoji: string, kind: Ministry['kind'], description: string, extra: Partial<Seed> = {}): Seed =>
  ({ templateKey, name, iconEmoji, kind, description, threadAudience: kind === 'DEPARTMENT' ? 'DEPARTMENT' : 'ORG', ...(kind === 'MINISTRY' ? { allowFollowers: true } : {}), ...extra });
const finance = (name = 'Finance', description = 'Giving, budgets and stewardship.') => d('finance', name, '💰', 'DEPARTMENT', description, { isInternal: true });
const media = (description: string) => d('media', 'Media', '🎥', 'DEPARTMENT', description);
const f = (name: string, description: string, extra: Partial<FundSeed> = {}): FundSeed => ({ name, description, ...extra });

export const FAITH_TRADITIONS: FaithTradition[] = [
  {
    key: 'christian', label: 'Christian — church', short: 'Church', orgType: 'CHURCH',
    blurb: 'Congregation with pastors, ministries, tithes and offerings, sermons and Christian Education.',
    vocab: { house: 'church', leader: 'Senior Pastor', leaderPlural: 'Pastors', assistant: 'Pastor', gathering: 'Worship service', school: 'Christian Education', departments: 'Ministries', giving: 'tithes & offerings', giveCta: 'Give', members: 'congregation', sermons: 'Sermons', prayerWall: 'Prayer Wall', text: 'Bible' },
    departments: [], // the church seeds stay in elevateTemplates (CHURCH_SEEDS) so existing churches don't change
    funds: [f('Tithes & Offerings', 'General fund'), f('Missions', 'Local and global missions'), f('Building Fund', 'Facilities and capital projects'), f('Benevolence', 'Help for families in need', { restricted: true })],
    roleTitles: {},
    tools: ['dues', 'festivals'],
    page: ['hero', 'gatherings', 'give', 'feed', 'school', 'leaders', 'calendar', 'visit'],
    giveButtons: [],
    design: { bg: '#0b0214', surface: '#160a24', accent: '#D40055', accent2: '#FF8C00', ink: '#ffffff', pattern: 'rays', heroLine: 'A church family for every season.' },
  },
  {
    key: 'catholic', label: 'Catholic — parish', short: 'Parish', orgType: 'CHURCH',
    blurb: 'Pastor and deacons, Mass schedule and intentions, sacramental register, faith formation and OCIA, the liturgical year.',
    vocab: { house: 'parish', leader: 'Pastor', leaderPlural: 'Clergy', assistant: 'Parochial Vicar', gathering: 'Mass', school: 'Faith Formation', departments: 'Ministries', giving: 'offertory', giveCta: 'Give', members: 'parish family', sermons: 'Homilies', prayerWall: 'Prayer intentions', text: 'Bible' },
    departments: [
      d('parish-office', 'Parish Office & Sacraments', '📜', 'DEPARTMENT', 'Sacramental register, certificates, baptism and wedding preparation.', { isInternal: true }),
      finance('Finance Council', 'Offertory, budgets, assessments and the diocesan annual appeal.'),
      d('pastoral-council', 'Pastoral Council', '🧭', 'DEPARTMENT', 'Advises the pastor on parish life and planning.', { isInternal: true }),
      d('liturgy', 'Liturgy', '🕯️', 'DEPARTMENT', 'Mass schedule, intentions, lectors, extraordinary ministers, servers and sacristans.'),
      d('music', 'Music Ministry', '🎶', 'MINISTRY', 'Choirs, cantors and instrumentalists.'),
      d('education', 'Faith Formation & OCIA', '🎓', 'MINISTRY', 'Religious education, First Communion, Confirmation and OCIA.'),
      d('youth', 'Youth Ministry', '🔥', 'MINISTRY', 'Middle school, high school and young adults.'),
      d('svdp', 'St. Vincent de Paul', '🤲', 'MINISTRY', 'Home visits, food pantry and help with bills.'),
      d('societies', 'Knights & Altar Society', '🛡️', 'MINISTRY', 'Parish societies, fish fries and fellowship.'),
      d('safe-environment', 'Safe Environment', '🛡️', 'DEPARTMENT', 'Diocesan training and background checks for staff and volunteers.', { isInternal: true }),
      d('bereavement', 'Bereavement & Funerals', '🕊️', 'DEPARTMENT', 'Funeral planning, receptions and grief support.', { isInternal: true }),
      d('cemetery', 'Cemetery', '🌿', 'DEPARTMENT', 'Plots, burials and records.', { isInternal: true }),
      d('facilities', 'Facilities', '🛠️', 'DEPARTMENT', 'Church, hall, rectory and grounds.'),
      media('Livestream of Mass, bulletin, website and social.'),
    ],
    funds: [f('Offertory', 'Weekly parish support'), f('Second Collections', 'National and diocesan second collections'), f('Diocesan Annual Appeal', 'Passed to the diocese', { restricted: true }), f('Mass Intentions', 'Stipends for Masses offered for your intention', { restricted: true }), f('St. Vincent de Paul', 'Help for neighbors in need', { restricted: true }), f('Capital Campaign', 'Building and restoration'), f('Faith Formation', 'Religious education fees'), f('School Tuition', 'Parish school tuition and fees')],
    roleTitles: { SENIOR_PASTOR: 'Pastor', PASTOR: 'Parochial Vicar', MINISTER: 'Deacon', ELDER: 'Pastoral Council', DEACON: 'Deacon', PRAYER_WARRIOR: 'Prayer Ministry', INSTRUCTOR: 'Catechist', MEMBER: 'Parishioner' },
    tools: ['liturgicalYear', 'massIntentions', 'sacraments', 'memorials', 'dues', 'festivals'],
    page: ['hero', 'gatherings', 'calendar', 'give', 'school', 'feed', 'memorial', 'leaders', 'visit'],
    giveButtons: [{ label: 'Request a Mass', fund: 'Mass Intentions' }, { label: 'St. Vincent de Paul', fund: 'St. Vincent de Paul' }, { label: 'Annual Appeal', fund: 'Diocesan Annual Appeal' }],
    design: { bg: '#0a0710', surface: '#17111f', accent: '#e6c36a', accent2: '#b91c3c', ink: '#ffffff', pattern: 'arches', heroLine: 'Welcome home to your parish.' },
    notes: ['Mass Intentions is a restricted fund. One stipend per Mass; collective Masses only when every donor agrees, as your diocese allows.', 'Sacramental records are visible only to the pastor and parish office roles.'],
  },
  {
    key: 'orthodox', label: 'Orthodox — parish', short: 'Orthodox Parish', orgType: 'CHURCH',
    blurb: 'Priest and parish council, Divine Liturgy, old or new calendar, fasting, memorials, stewardship and the festival.',
    vocab: { house: 'parish', leader: 'Priest', leaderPlural: 'Clergy', assistant: 'Deacon', gathering: 'Divine Liturgy', school: 'Church School', departments: 'Ministries', giving: 'stewardship', giveCta: 'Give', members: 'parish family', sermons: 'Homilies', prayerWall: 'Names for commemoration', text: 'Bible' },
    departments: [
      d('parish-council', 'Parish Council', '🧭', 'DEPARTMENT', 'Parish governance with the priest.', { isInternal: true }),
      finance('Stewardship & Finance', 'Stewardship pledges, budget and the metropolis commitment.'),
      d('liturgy', 'Liturgy & Altar', '🕯️', 'DEPARTMENT', 'Services, altar servers, readers and the parish calendar.'),
      d('choir', 'Choir & Chanters', '🎶', 'MINISTRY', 'Choir, chanters and the music for each service.'),
      d('education', 'Church School', '🎓', 'MINISTRY', 'Sunday church school, catechumens and adult classes.'),
      d('philanthropy', 'Philoptochos / Ladies\' Society', '🤲', 'MINISTRY', 'Charity, hospitality and care.'),
      d('youth', 'Youth', '🔥', 'MINISTRY', 'Youth group, camp and young adults.'),
      d('festival', 'Festival', '🎪', 'DEPARTMENT', 'The parish festival: food, booths, sponsors and volunteers.'),
      d('prosphora', 'Prosphora & Coffee Hour', '🍞', 'DEPARTMENT', 'Prosphora bakers and the coffee hour schedule.'),
      d('memorials', 'Memorials & Bereavement', '🕊️', 'DEPARTMENT', 'Funerals, memorial services and koliva.', { isInternal: true }),
      d('safe-church', 'Safe Church', '🛡️', 'DEPARTMENT', 'Training and screening for clergy, staff and volunteers.', { isInternal: true }),
      d('facilities', 'Facilities', '🛠️', 'DEPARTMENT', 'Church, hall and grounds.'),
      media('Livestream of services, bulletin, website and social.'),
    ],
    funds: [f('Stewardship', 'Your pledge to the parish'), f('Festival', 'Festival sponsorships and proceeds'), f('Candle & Icon Offerings', 'Candles and offerings'), f('Memorial Offerings', 'Gifts in memory of loved ones'), f('Philoptochos', 'Charity and care', { restricted: true }), f('Metropolis Commitment', 'Passed to the metropolis or archdiocese', { restricted: true }), f('Building Fund', 'Church and hall')],
    roleTitles: { SENIOR_PASTOR: 'Priest', PASTOR: 'Assistant Priest', MINISTER: 'Deacon', ELDER: 'Parish Council', DEACON: 'Deacon', PRAYER_WARRIOR: 'Prayer Ministry', INSTRUCTOR: 'Church School Teacher', MEMBER: 'Parishioner' },
    tools: ['orthodoxCalendar', 'memorials', 'massIntentions', 'sacraments', 'dues', 'festivals'],
    page: ['hero', 'gatherings', 'calendar', 'give', 'school', 'memorial', 'feed', 'leaders', 'visit'],
    giveButtons: [{ label: 'Stewardship', fund: 'Stewardship' }, { label: 'Offer a memorial', fund: 'Memorial Offerings' }, { label: 'Light a candle', fund: 'Candle & Icon Offerings' }],
    design: { bg: '#040a14', surface: '#0d1828', accent: '#e6c36a', accent2: '#7dd3fc', ink: '#ffffff', pattern: 'dots', heroLine: 'Come and see.' },
    notes: ['Choose New (Revised Julian) or Old (Julian) calendar in Faith Tools; Pascha is the same for both.', 'Commemoration lists hold names for the living and the departed, read by the priest.'],
  },
  {
    key: 'jewish', label: 'Jewish — synagogue / temple', short: 'Synagogue', orgType: 'RELIGIOUS',
    blurb: 'Rabbi and cantor, Shabbat and holiday services, religious school, dues, yahrzeits and Hebrew dates.',
    vocab: { house: 'synagogue', leader: 'Senior Rabbi', leaderPlural: 'Clergy', assistant: 'Rabbi', gathering: 'Shabbat services', school: 'Religious School', departments: 'Committees', giving: 'dues & tzedakah', giveCta: 'Donate', members: 'congregation', sermons: 'Divrei Torah & Sermons', prayerWall: 'Mi Shebeirach list', text: 'Torah' },
    departments: [
      finance('Finance & Dues', 'Dues, tzedakah, budgets and the annual appeal.'),
      d('ritual', 'Ritual Committee', '📜', 'DEPARTMENT', 'Services, Torah readers, gabbaim and the holiday calendar.'),
      d('education', 'Religious School', '🎓', 'MINISTRY', 'Hebrew school, b\'nai mitzvah preparation and family education.'),
      d('adult-ed', 'Adult Learning', '📚', 'MINISTRY', 'Torah study, classes and scholars in residence.'),
      d('membership', 'Membership', '🤝', 'DEPARTMENT', 'Welcome, new member families and engagement.'),
      d('caring', 'Caring Community (Bikur Cholim)', '🕯️', 'DEPARTMENT', 'Visiting the sick, meals, shiva support.', { isInternal: true }),
      d('chevra-kadisha', 'Chevra Kadisha', '🕊️', 'DEPARTMENT', 'Burial society and memorial care.', { isInternal: true }),
      d('youth', 'Youth & Teens', '🔥', 'MINISTRY', 'Youth group, teen programs and camp.'),
      d('social-action', 'Social Action (Tikkun Olam)', '🌍', 'MINISTRY', 'Service projects, advocacy and food drives.'),
      d('sisterhood', 'Sisterhood / Women\'s Group', '🌸', 'MINISTRY', 'Fellowship, study and programs.'),
      d('mens-club', 'Men\'s Club', '🛡️', 'MINISTRY', 'Fellowship, study and programs.'),
      d('hospitality', 'Kiddush & Hospitality', '🍷', 'DEPARTMENT', 'Kiddush, onegs and community meals.'),
      media('Livestream, newsletter, website and social.'),
    ],
    funds: [f('Annual Dues', 'Membership commitment'), f('General Fund', 'Where it is needed most'), f('High Holy Days Appeal', 'Kol Nidre appeal'), f('Yahrzeit & Memorial Fund', 'Gifts in memory of loved ones'), f('Rabbi\'s Discretionary Fund', 'Confidential help given by the rabbi', { restricted: true }), f('Kiddush Fund', 'Sponsor a kiddush'), f('Religious School Tuition', 'Tuition and fees'), f('Building Fund', 'Facilities and capital projects')],
    roleTitles: { SENIOR_PASTOR: 'Senior Rabbi', PASTOR: 'Rabbi', MINISTER: 'Cantor', ELDER: 'Board Member', DEACON: 'Gabbai', PRAYER_WARRIOR: 'Caring Committee', INSTRUCTOR: 'Teacher', MEMBER: 'Member' },
    tools: ['yahrzeit', 'hebrewDates', 'shabbatMode', 'dues', 'festivals'],
    page: ['hero', 'gatherings', 'calendar', 'give', 'school', 'memorial', 'feed', 'leaders', 'visit'],
    giveButtons: [{ label: 'Pay dues', fund: 'Annual Dues' }, { label: 'Yahrzeit donation', fund: 'Yahrzeit & Memorial Fund' }, { label: 'Sponsor a kiddush', fund: 'Kiddush Fund' }],
    design: { bg: '#04101f', surface: '#0b1d33', accent: '#4f8cff', accent2: '#e6c36a', ink: '#ffffff', pattern: 'star9', heroLine: 'A home for prayer, learning and community.' },
    notes: ['Shabbat mode can pause the online give button from Friday sundown to Saturday nightfall, worked out for your location.', 'Yahrzeit dates follow the Hebrew calendar; families can choose Adar I or Adar II for deaths in Adar of a leap year.'],
  },
  {
    key: 'muslim', label: 'Muslim — masjid / Islamic center', short: 'Masjid', orgType: 'RELIGIOUS',
    blurb: 'Imam and board, daily prayer and iqamah times, Jumu\'ah, weekend school, zakat and sadaqah kept apart, Ramadan.',
    vocab: { house: 'masjid', leader: 'Imam', leaderPlural: 'Imams & Board', assistant: 'Assistant Imam', gathering: 'Jumu\'ah', school: 'Weekend Islamic School', departments: 'Committees', giving: 'zakat & sadaqah', giveCta: 'Donate', members: 'community', sermons: 'Khutbahs & Halaqas', prayerWall: 'Du\'a requests', text: 'Qur\'an' },
    departments: [
      finance('Finance', 'Zakat, sadaqah, budgets and audits. Zakat stays in its own fund.'),
      d('religious', 'Religious Affairs', '🕌', 'DEPARTMENT', 'Salah, iqamah times, Jumu\'ah khateebs and the imam\'s office.'),
      d('education', 'Weekend Islamic School', '🎓', 'MINISTRY', 'Weekend school, Arabic and Islamic studies.'),
      d('quran', 'Qur\'an & Hifz Program', '📖', 'MINISTRY', 'Qur\'an recitation, tajweed and hifz classes.'),
      d('youth', 'Youth', '🔥', 'MINISTRY', 'Youth halaqas, sports and mentoring.'),
      d('sisters', 'Sisters\' Committee', '🌸', 'MINISTRY', 'Programs, classes and support for sisters.'),
      d('ramadan', 'Ramadan & Iftar', '🌙', 'DEPARTMENT', 'Nightly iftars, taraweeh, Eid prayers and zakat al-fitr.'),
      d('dawah', 'Outreach & Interfaith', '📣', 'MINISTRY', 'Open houses, new Muslim support and interfaith work.'),
      d('social-services', 'Social Services', '🤲', 'DEPARTMENT', 'Food pantry, zakat distribution and family support.', { isInternal: true }),
      d('janazah', 'Janazah Committee', '🕊️', 'DEPARTMENT', 'Funeral prayers, ghusl and burial arrangements.', { isInternal: true }),
      d('facilities', 'Facilities', '🛠️', 'DEPARTMENT', 'Building, wudu areas, parking and security.'),
      media('Livestream, announcements and social.'),
    ],
    funds: [f('Masjid Operations (Sadaqah)', 'Running the masjid'), f('Zakat', 'Distributed only to those eligible to receive zakat', { restricted: true }), f('Zakat al-Fitr', 'Paid before Eid prayer, per person', { restricted: true }), f('Fidya & Kaffarah', 'Meals for missed fasts and expiations', { restricted: true }), f('Building Fund', 'Expansion and capital projects'), f('Iftar Sponsorship', 'Sponsor a community iftar'), f('Weekend School', 'Tuition and programs')],
    roleTitles: { SENIOR_PASTOR: 'Imam', PASTOR: 'Assistant Imam', MINISTER: 'Khateeb', ELDER: 'Board Member', DEACON: 'Committee Member', PRAYER_WARRIOR: 'Du\'a Team', INSTRUCTOR: 'Teacher', MEMBER: 'Member' },
    tools: ['prayerTimes', 'hijri', 'zakat', 'ramadan', 'dues', 'festivals'],
    page: ['hero', 'prayerTimes', 'give', 'gatherings', 'school', 'feed', 'calendar', 'leaders', 'visit'],
    giveButtons: [{ label: 'Give zakat', fund: 'Zakat' }, { label: 'Zakat al-Fitr', fund: 'Zakat al-Fitr' }, { label: 'Sadaqah', fund: 'Masjid Operations (Sadaqah)' }],
    design: { bg: '#03140f', surface: '#0a2219', accent: '#18b37e', accent2: '#e6c36a', ink: '#ffffff', pattern: 'girih', heroLine: 'Your masjid, five times a day.' },
    notes: ['Zakat is a restricted fund: it only reports and pays out as zakat, never as operations.', 'Prayer times are calculated for your address; iqamah times are set by your imam and shown beside them.'],
  },
  {
    key: 'hindu', label: 'Hindu — mandir / temple', short: 'Mandir', orgType: 'RELIGIOUS',
    blurb: 'Priests, daily aarti and puja, festivals, Bal Vihar, annadanam, puja and priest-service bookings.',
    vocab: { house: 'mandir', leader: 'Head Priest', leaderPlural: 'Priests', assistant: 'Priest', gathering: 'Aarti & Puja', school: 'Bal Vihar', departments: 'Committees', giving: 'donations & dakshina', giveCta: 'Donate', members: 'devotees', sermons: 'Discourses', prayerWall: 'Prayer requests' },
    departments: [
      finance(),
      d('religious', 'Religious Committee', '🪔', 'DEPARTMENT', 'Daily puja schedule, priests, festival rituals.'),
      d('priest-services', 'Priest Services', '🔔', 'DEPARTMENT', 'Puja, homa and samskara bookings at the temple or at home.'),
      d('education', 'Bal Vihar', '🎓', 'MINISTRY', 'Children\'s classes, languages and values.'),
      d('cultural', 'Cultural Programs', '💃', 'MINISTRY', 'Music, dance and language classes.'),
      d('festivals', 'Festivals', '🎉', 'DEPARTMENT', 'Diwali, Navaratri, Janmashtami and more.'),
      d('annadanam', 'Annadanam & Kitchen', '🍛', 'DEPARTMENT', 'Prasad and community meals.'),
      d('youth', 'Youth', '🔥', 'MINISTRY', 'Youth programs and seva.'),
      d('seva', 'Seva Volunteers', '🤝', 'DEPARTMENT', 'Volunteers across the temple.'),
      d('facilities', 'Facilities', '🛠️', 'DEPARTMENT', 'Building, grounds and security.'),
      media('Livestream of aarti, announcements and social.'),
    ],
    funds: [f('General Donation', 'Temple operations'), f('Annadanam', 'Sponsor community meals'), f('Festival Sponsorship', 'Sponsor a festival or puja'), f('Priest Services', 'Puja and homa bookings'), f('Building Fund', 'Construction and renovation'), f('Bal Vihar', 'Classes and programs')],
    roleTitles: { SENIOR_PASTOR: 'Head Priest', PASTOR: 'Priest', MINISTER: 'Priest', ELDER: 'Trustee Board', DEACON: 'Committee Member', PRAYER_WARRIOR: 'Prayer Team', INSTRUCTOR: 'Teacher', MEMBER: 'Member' },
    tools: ['serviceBookings', 'festivals', 'dues'],
    page: ['hero', 'gatherings', 'calendar', 'give', 'school', 'feed', 'leaders', 'visit'],
    giveButtons: [{ label: 'Sponsor annadanam', fund: 'Annadanam' }, { label: 'Sponsor a festival', fund: 'Festival Sponsorship' }],
    design: { bg: '#170802', surface: '#26120a', accent: '#ff7a1a', accent2: '#ffd166', ink: '#ffffff', pattern: 'lotus', heroLine: 'Darshan, seva and community.' },
  },
  {
    key: 'sikh', label: 'Sikh — gurdwara', short: 'Gurdwara', orgType: 'RELIGIOUS',
    blurb: 'Granthi and ragis, diwan and kirtan, langar, Gurmat and Punjabi classes, path bookings and dasvandh.',
    vocab: { house: 'gurdwara', leader: 'Head Granthi', leaderPlural: 'Granthis & Ragis', assistant: 'Granthi', gathering: 'Diwan', school: 'Gurmat & Punjabi School', departments: 'Committees', giving: 'dasvandh & golak', giveCta: 'Give dasvandh', members: 'sangat', sermons: 'Katha & Kirtan', prayerWall: 'Ardas requests' },
    departments: [
      finance(),
      d('religious', 'Religious Affairs', '🙏', 'DEPARTMENT', 'Diwan schedule, granthis, ragis and path bookings.'),
      d('langar', 'Langar Committee', '🍲', 'DEPARTMENT', 'Langar seva, sponsors and kitchen volunteers.'),
      d('education', 'Gurmat & Punjabi School', '🎓', 'MINISTRY', 'Gurmukhi, Gurbani and Sikh history classes.'),
      d('kirtan', 'Kirtan Classes', '🎵', 'MINISTRY', 'Harmonium, tabla and kirtan.'),
      d('youth', 'Youth & Gatka', '🔥', 'MINISTRY', 'Youth programs, camps and gatka.'),
      d('stage', 'Stage Secretary', '🎙️', 'DEPARTMENT', 'Announcements and diwan running order.'),
      d('seva', 'Seva Volunteers', '🤝', 'DEPARTMENT', 'Volunteers across the gurdwara.'),
      d('facilities', 'Facilities', '🛠️', 'DEPARTMENT', 'Building, grounds and security.'),
      media('Livestream, announcements and social.'),
    ],
    funds: [f('Golak (General)', 'Gurdwara operations'), f('Langar Sewa', 'Sponsor langar'), f('Path Bookings', 'Akhand Path and Sehaj Path'), f('Gurmat School', 'Classes and camps'), f('Building Fund', 'Construction and renovation')],
    roleTitles: { SENIOR_PASTOR: 'Head Granthi', PASTOR: 'Granthi', MINISTER: 'Ragi', ELDER: 'Committee Member', DEACON: 'Sevadar', PRAYER_WARRIOR: 'Ardas Team', INSTRUCTOR: 'Teacher', MEMBER: 'Member' },
    tools: ['serviceBookings', 'festivals'],
    page: ['hero', 'gatherings', 'give', 'calendar', 'school', 'feed', 'leaders', 'visit'],
    giveButtons: [{ label: 'Sponsor langar', fund: 'Langar Sewa' }, { label: 'Book a path', fund: 'Path Bookings' }],
    design: { bg: '#020c1c', surface: '#0a1830', accent: '#ff9f1c', accent2: '#4cc9f0', ink: '#ffffff', pattern: 'arches', heroLine: 'Sangat, langar and seva for all.' },
  },
  {
    key: 'buddhist', label: 'Buddhist — temple / center / sangha', short: 'Temple', orgType: 'RELIGIOUS',
    blurb: 'Teachers and monastics, meditation and dharma talks, retreats, Dharma school and dana.',
    vocab: { house: 'temple', leader: 'Abbot / Lead Teacher', leaderPlural: 'Teachers', assistant: 'Teacher', gathering: 'Meditation & Dharma talk', school: 'Dharma School', departments: 'Circles', giving: 'dana', giveCta: 'Offer dana', members: 'sangha', sermons: 'Dharma talks', prayerWall: 'Dedication of merit requests' },
    departments: [
      finance(),
      d('practice', 'Practice & Meditation', '🧘', 'DEPARTMENT', 'Sitting groups, chanting and the practice schedule.'),
      d('education', 'Dharma School', '🎓', 'MINISTRY', 'Classes for children, families and newcomers.'),
      d('retreats', 'Retreats', '🏔️', 'DEPARTMENT', 'Day-longs and residential retreats.'),
      d('sangha-care', 'Sangha Care', '🕊️', 'DEPARTMENT', 'Support for members who are ill or grieving.', { isInternal: true }),
      d('kitchen', 'Kitchen & Dana', '🍵', 'DEPARTMENT', 'Meal offerings and kitchen volunteers.'),
      d('volunteers', 'Volunteers', '🤝', 'DEPARTMENT', 'Volunteers across the center.'),
      media('Recorded talks, livestream and newsletter.'),
    ],
    funds: [f('General Dana', 'Supports the center'), f('Teacher Dana', 'Offered directly to teachers'), f('Retreat Scholarships', 'So no one is turned away'), f('Building Fund', 'Facilities and land')],
    roleTitles: { SENIOR_PASTOR: 'Abbot / Lead Teacher', PASTOR: 'Teacher', MINISTER: 'Monastic', ELDER: 'Board Member', DEACON: 'Practice Leader', PRAYER_WARRIOR: 'Sangha Care', INSTRUCTOR: 'Teacher', MEMBER: 'Member' },
    tools: ['festivals', 'dues'],
    page: ['hero', 'gatherings', 'calendar', 'give', 'school', 'feed', 'leaders', 'visit'],
    giveButtons: [{ label: 'Teacher dana', fund: 'Teacher Dana' }, { label: 'Retreat scholarship', fund: 'Retreat Scholarships' }],
    design: { bg: '#0d0b06', surface: '#1b1710', accent: '#e0a526', accent2: '#c2410c', ink: '#ffffff', pattern: 'waves', heroLine: 'Practice together. Everyone welcome.' },
  },
  {
    key: 'bahai', label: 'Bahá\'í — local community', short: 'Bahá\'í', orgType: 'RELIGIOUS',
    blurb: 'Local Spiritual Assembly, devotional gatherings, children\'s classes, junior youth groups and study circles.',
    vocab: { house: 'community', leader: 'Assembly Chair', leaderPlural: 'Local Spiritual Assembly', assistant: 'Assembly Secretary', gathering: 'Devotional gathering', school: 'Children\'s Classes', departments: 'Core activities', giving: 'contributions to the Fund', giveCta: 'Contribute', members: 'community', sermons: 'Talks', prayerWall: 'Prayer requests' },
    departments: [
      finance('Treasury', 'Contributions to the Local Fund and receipts.'),
      d('devotional', 'Devotional Gatherings', '🕯️', 'MINISTRY', 'Home and center devotionals open to all.'),
      d('education', 'Children\'s Classes', '🎓', 'MINISTRY', 'Spiritual education for children.'),
      d('junior-youth', 'Junior Youth Groups', '🌱', 'MINISTRY', 'Spiritual empowerment for ages 11 to 14.'),
      d('study', 'Study Circles', '📚', 'MINISTRY', 'Ruhi Institute courses.'),
      d('feast', 'Nineteen Day Feast', '🍽️', 'DEPARTMENT', 'Feast hosting and the Bahá\'í calendar.', { isInternal: true }),
      media('Announcements and community news.'),
    ],
    funds: [f('Local Fund', 'Local community activities'), f('Open events', 'Open to friends of the community for events and service projects')],
    roleTitles: { SENIOR_PASTOR: 'Assembly Chair', PASTOR: 'Assembly Secretary', MINISTER: 'Assembly Member', ELDER: 'Assembly Member', DEACON: 'Tutor', PRAYER_WARRIOR: 'Devotional Host', INSTRUCTOR: 'Tutor', MEMBER: 'Member' },
    tools: ['festivals'],
    page: ['hero', 'gatherings', 'calendar', 'school', 'feed', 'visit', 'give'],
    giveButtons: [],
    givingMembersOnly: true,
    design: { bg: '#060914', surface: '#111729', accent: '#8b7cf6', accent2: '#f4c95d', ink: '#ffffff', pattern: 'star9', heroLine: 'Devotion, learning and service, open to all.' },
    notes: ['Bahá\'í Funds accept contributions only from members of the Bahá\'í Faith. The give page says so and asks donors to confirm.'],
  },
  {
    key: 'unitarian', label: 'Unitarian Universalist — congregation', short: 'UU Congregation', orgType: 'RELIGIOUS',
    blurb: 'Minister, Sunday service, Religious Exploration, annual pledge drive and social justice.',
    vocab: { house: 'congregation', leader: 'Lead Minister', leaderPlural: 'Ministers', assistant: 'Associate Minister', gathering: 'Sunday service', school: 'Religious Exploration', departments: 'Teams', giving: 'pledges & gifts', giveCta: 'Give', members: 'congregation', sermons: 'Sermons', prayerWall: 'Joys & Concerns' },
    departments: [
      finance('Finance & Stewardship', 'Pledge drive, budget and stewardship.'),
      d('worship', 'Worship Arts', '🎶', 'DEPARTMENT', 'Services, music and worship associates.'),
      d('education', 'Religious Exploration', '🎓', 'MINISTRY', 'RE for children and youth, Our Whole Lives.'),
      d('adult-ed', 'Adult Faith Development', '📚', 'MINISTRY', 'Classes, covenant groups and book circles.'),
      d('justice', 'Social Justice', '🌍', 'MINISTRY', 'Action teams and community partners.'),
      d('pastoral', 'Pastoral Care', '🕊️', 'DEPARTMENT', 'Lay pastoral care team.', { isInternal: true }),
      d('membership', 'Membership', '🤝', 'DEPARTMENT', 'Welcome and newcomer path.'),
      media('Livestream, newsletter and social.'),
    ],
    funds: [f('Annual Pledge', 'Operating budget'), f('Share the Plate', 'Weekly community partner'), f('Minister\'s Discretionary Fund', 'Confidential help given by the minister', { restricted: true }), f('Building Fund', 'Facilities and capital projects')],
    roleTitles: { SENIOR_PASTOR: 'Lead Minister', PASTOR: 'Associate Minister', MINISTER: 'Minister', ELDER: 'Board Member', DEACON: 'Worship Associate', PRAYER_WARRIOR: 'Pastoral Care', INSTRUCTOR: 'RE Teacher', MEMBER: 'Member' },
    tools: ['dues', 'festivals'],
    page: ['hero', 'gatherings', 'give', 'feed', 'school', 'leaders', 'calendar', 'visit'],
    giveButtons: [{ label: 'Share the Plate', fund: 'Share the Plate' }],
    design: { bg: '#05110f', surface: '#0d201c', accent: '#2dd4bf', accent2: '#fb7185', ink: '#ffffff', pattern: 'dots', heroLine: 'Many beliefs. One loving community.' },
  },
  {
    key: 'jain', label: 'Jain — derasar / center', short: 'Jain Center', orgType: 'RELIGIOUS',
    blurb: 'Puja and pratikraman, pathshala, Paryushan, ayambil and swamivatsalya, sangh and boli.',
    vocab: { house: 'derasar', leader: 'Sangh President', leaderPlural: 'Trustees', assistant: 'Vice President', gathering: 'Puja & Pratikraman', school: 'Pathshala', departments: 'Committees', giving: 'daan', giveCta: 'Give daan', members: 'sangh', sermons: 'Pravachan', prayerWall: 'Prayer requests' },
    departments: [
      finance(),
      d('religious', 'Religious Committee', '🪷', 'DEPARTMENT', 'Puja schedule, pratikraman and Paryushan.'),
      d('education', 'Pathshala', '🎓', 'MINISTRY', 'Classes for children and adults.'),
      d('swamivatsalya', 'Swamivatsalya & Kitchen', '🍽️', 'DEPARTMENT', 'Community meals, ayambil and tapasya support.'),
      d('youth', 'Youth', '🔥', 'MINISTRY', 'Youth programs and seva.'),
      d('volunteers', 'Volunteers', '🤝', 'DEPARTMENT', 'Volunteers across the center.'),
      media('Livestream and announcements.'),
    ],
    funds: [f('General Daan', 'Center operations'), f('Derasar (Dev Dravya)', 'Kept apart for the derasar only', { restricted: true }), f('Gyan (Knowledge)', 'Pathshala and books', { restricted: true }), f('Sadharan', 'General use'), f('Swamivatsalya', 'Sponsor a community meal')],
    roleTitles: { SENIOR_PASTOR: 'Sangh President', PASTOR: 'Trustee', MINISTER: 'Pujari', ELDER: 'Trustee', DEACON: 'Committee Member', PRAYER_WARRIOR: 'Prayer Team', INSTRUCTOR: 'Pathshala Teacher', MEMBER: 'Member' },
    tools: ['festivals', 'dues'],
    page: ['hero', 'gatherings', 'calendar', 'give', 'school', 'feed', 'leaders', 'visit'],
    giveButtons: [{ label: 'Swamivatsalya', fund: 'Swamivatsalya' }],
    design: { bg: '#100707', surface: '#1f1010', accent: '#ef4444', accent2: '#facc15', ink: '#ffffff', pattern: 'lotus', heroLine: 'Ahimsa, learning and seva.' },
    notes: ['Dev Dravya and Gyan are restricted funds: their money is reported and spent only for their purpose.'],
  },
  {
    key: 'interfaith', label: 'Other or interfaith community', short: 'Faith Community', orgType: 'RELIGIOUS',
    blurb: 'A neutral template: leaders, gatherings, classes, care and giving, in plain words you can rename.',
    vocab: { house: 'community', leader: 'Spiritual Leader', leaderPlural: 'Leaders', assistant: 'Associate Leader', gathering: 'Gathering', school: 'Classes', departments: 'Teams', giving: 'gifts', giveCta: 'Give', members: 'community', sermons: 'Talks', prayerWall: 'Prayer & intentions' },
    departments: [
      finance(),
      d('gatherings', 'Gatherings', '🕯️', 'DEPARTMENT', 'Services, ceremonies and the calendar.'),
      d('education', 'Classes', '🎓', 'MINISTRY', 'Learning for every age.'),
      d('care', 'Care Team', '🕊️', 'DEPARTMENT', 'Visits, meals and support.', { isInternal: true }),
      d('outreach', 'Outreach & Service', '🌍', 'MINISTRY', 'Service projects and partners.'),
      d('youth', 'Youth', '🔥', 'MINISTRY', 'Youth programs.'),
      d('volunteers', 'Volunteers', '🤝', 'DEPARTMENT', 'Volunteers across the community.'),
      media('Livestream, newsletter and social.'),
    ],
    funds: [f('General Fund', 'Operations'), f('Care Fund', 'Help for members in need', { restricted: true }), f('Building Fund', 'Facilities')],
    roleTitles: { SENIOR_PASTOR: 'Spiritual Leader', PASTOR: 'Associate Leader', MINISTER: 'Leader', ELDER: 'Board Member', DEACON: 'Team Lead', PRAYER_WARRIOR: 'Care Team', INSTRUCTOR: 'Teacher', MEMBER: 'Member' },
    tools: ['dues', 'festivals'],
    page: ['hero', 'gatherings', 'give', 'feed', 'school', 'leaders', 'calendar', 'visit'],
    giveButtons: [],
    design: { bg: '#07080d', surface: '#12141c', accent: '#a78bfa', accent2: '#34d399', ink: '#ffffff', pattern: 'lines', heroLine: 'Come as you are.' },
  },
];

const BY_KEY = new Map(FAITH_TRADITIONS.map(t => [t.key, t]));
export const isFaithTraditionKey = (k: unknown): k is FaithTraditionKey => typeof k === 'string' && BY_KEY.has(k as FaithTraditionKey);
export const traditionByKey = (k?: string | null): FaithTradition | undefined => (k && BY_KEY.get(k as FaithTraditionKey)) || undefined;

/** Best guess from an older org that predates the tradition field (orgKindLabel "Mosque", denomination "Reform"…). */
export function guessTradition(org: { orgType?: OrgType; orgKindLabel?: string; denomination?: string; name?: string }): FaithTraditionKey | undefined {
  const s = `${org.orgKindLabel || ''} ${org.denomination || ''} ${org.name || ''}`.toLowerCase();
  const has = (...w: string[]) => w.some(x => s.includes(x));
  if (org.orgType === 'CHURCH' || org.orgType === 'RELIGIOUS') {
    // "Orthodox" alone also names a Jewish movement, so it needs a Christian word or an Orthodox church family beside it.
    if (has('orthodox') && (org.orgType === 'CHURCH' || has('church', 'christian', 'cathedral', 'greek', 'serbian', 'romanian', 'russian', 'ukrainian', 'bulgarian', 'georgian', 'albanian', 'carpatho', 'oca'))) return 'orthodox';
    if (has('theotokos', 'antiochian', 'coptic', 'ethiopian tewahedo', 'armenian apostolic')) return 'orthodox';
    if (has('catholic', 'basilica', 'archdiocese', 'diocese', 'eparchy', 'our lady', 'sacred heart', 'immaculate', 'blessed sacrament')) return 'catholic';
  }
  if (org.orgType === 'CHURCH') return 'christian';
  if (org.orgType !== 'RELIGIOUS') return undefined;
  if (has('mosque', 'masjid', 'islamic', 'muslim', 'jamia', 'jame')) return 'muslim';
  if (has('synagogue', 'shul', 'jewish', 'congregation beth', 'temple beth', 'temple israel', 'chabad', 'reform', 'conservative judaism', 'orthodox jewish', 'kehilla', 'b\'nai', 'bnai')) return 'jewish';
  if (has('gurdwara', 'gurudwara', 'sikh', 'singh sabha')) return 'sikh';
  if (has('mandir', 'hindu', 'vedic', 'iskcon', 'balaji', 'venkateswara', 'ganesh')) return 'hindu';
  if (has('jain', 'derasar')) return 'jain';
  if (has('buddhist', 'dharma', 'zen', 'sangha', 'vihara', 'wat ', 'meditation center')) return 'buddhist';
  if (has('bahá', 'baha\'i', 'bahai')) return 'bahai';
  if (has('unitarian', 'universalist', ' uu')) return 'unitarian';
  if (has('church', 'chapel', 'parish', 'ministries', 'cathedral', 'christian')) return 'christian';
  return 'interfaith';
}

/** Tradition for an org: the saved one, else the best guess, else none (non-faith org). */
export function traditionOf(org: { orgType?: OrgType; orgKindLabel?: string; denomination?: string; name?: string; faithSettings?: { tradition?: string } | null }): FaithTradition | undefined {
  return traditionByKey(org.faithSettings?.tradition) || traditionByKey(guessTradition(org));
}

/** Words for an org's UI. Non-faith orgs get neutral words. */
export function faithVocab(org: Parameters<typeof traditionOf>[0]): FaithVocab {
  return traditionOf(org)?.vocab || traditionByKey('interfaith')!.vocab;
}

/** Role title in this org's tradition ("Senior Pastor" → "Imam"); falls back to the given label. */
export function roleTitleFor(roleKey: string, fallback: string, org: Parameters<typeof traditionOf>[0]): string {
  return traditionOf(org)?.roleTitles[roleKey] || fallback;
}

export const hasFaithTool = (org: Parameters<typeof traditionOf>[0], tool: FaithTool): boolean => !!traditionOf(org)?.tools.includes(tool);

/** Fresh departments for a tradition (null for christian: the church template in elevateTemplates applies). */
export function traditionMinistries(key: FaithTraditionKey, newId: () => string): Ministry[] | null {
  const t = traditionByKey(key);
  if (!t || !t.departments.length) return null;
  return t.departments.map((s, i) => ({ ...s, id: newId(), order: i, headUids: [] }));
}

/** Fresh giving funds for a tradition (ids derived from names, so re-running is stable). */
export function traditionFunds(key: FaithTraditionKey): GivingFund[] {
  const t = traditionByKey(key);
  if (!t) return [];
  return t.funds.map(x => ({ ...x, id: `fund_${x.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}` } as GivingFund));
}

// ── Contrast (WCAG) so every template's accent is readable on its own background ──
const lum = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The public faith settings stored on the org doc (organizations/{id}.faithSettings). */
export interface FaithSettings {
  tradition?: FaithTraditionKey;
  /** Masjid: location + calculation method + iqamah offsets (services/prayerTimes). */
  prayer?: {
    lat?: number; lng?: number; timeZone?: string; method?: string; asr?: 'standard' | 'hanafi';
    /** Minutes after the adhan time, or fixed "HH:MM" per prayer. */
    iqamah?: Partial<Record<'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha', string>>;
    jumuah?: string[];          // e.g. ["13:15", "14:30"]
    hijriAdjust?: number;       // -2..2 days, set to match local moon sighting
  };
  /** Synagogue: pause the online give button from Friday sundown to Saturday nightfall. */
  shabbatMode?: boolean;
  /** Zakat: nisab basis + metal prices the finance team keeps current (no live price feed). */
  zakat?: { nisabBasis?: 'silver' | 'gold'; goldPerGram?: number; silverPerGram?: number; fitrPerPerson?: number; pricesUpdatedAt?: number };
  /** Bahá'í: give page asks donors to confirm membership. */
  membersOnlyGiving?: boolean;
  /** Orthodox: 'new' = Revised Julian (fixed feasts on civil dates), 'old' = Julian (fixed feasts 13 days later). */
  orthodoxCalendar?: 'new' | 'old';
  /** Catholic (US): Ascension kept on Thursday or moved to the 7th Sunday of Easter, per province. */
  ascensionThursday?: boolean;
  /** Memorials: move a memorial to the nearest 'saturday' or 'sunday', or keep the exact day. */
  memorialDay?: 'exact' | 'saturday' | 'sunday';
  /** Diocesan Mass stipend in cents (a setting; dioceses set their own). */
  massStipendCents?: number;
  updatedAt?: number;
}
