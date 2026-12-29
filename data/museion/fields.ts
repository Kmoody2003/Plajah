// The front of Museion: its sixteen fields, the pioneers who take turns at the top, and questions that cross fields.
import type { LabsDisciplineId } from '../../services/labsApiService';

export type StudioTab = 'explore' | 'study' | 'museum' | 'research';
export interface Field {
  id: LabsDisciplineId; label: string; /** bright enough to carry near-black text */ color: string; head: string; line: string;
  /** simulators for fields whose studio is not in data/scienceDisciplines */ sims?: string[]; objects: string; map: [number, number];
}
export const FIELDS: Field[] = [
  { id: 'physics', label: 'Physics', color: '#00B4D8', head: 'What falls, flies and shines', line: 'Simple rules run everything. Try them yourself.', objects: 'scientific instrument', map: [47, 24] },
  { id: 'chemistry', label: 'Chemistry', color: '#06D6A0', head: 'What everything is made of', line: 'Bonds, reactions and the table that explains them.', objects: 'alchemist', map: [29, 21] },
  { id: 'biology', label: 'Biology', color: '#40C057', head: 'The code of living things', line: 'From one cell to the whole living world.', objects: 'botanical', map: [11, 30] },
  { id: 'cs', label: 'Computer Science', color: '#8FA5FF', head: 'Machines that follow ideas', line: 'From Ada Lovelace to the phone in your hand.', objects: 'calculating', map: [89, 47] },
  { id: 'engineering', label: 'Engineering', color: '#FFA94D', head: 'Why things stand up', line: 'Bend a beam, study a bridge, meet the people who built it.', objects: 'steam engine', map: [53, 50] },
  { id: 'mathematics', label: 'Mathematics', color: '#F06595', head: 'Patterns you can prove', line: 'The most certain knowledge people have.', objects: 'geometry', map: [68, 25] },
  { id: 'neuroscience', label: 'Neuroscience', color: '#DA77F2', head: 'How matter makes a mind', line: 'Fire a neuron and see what happens next.', objects: 'anatomy', map: [9, 57] },
  { id: 'earth', label: 'Earth Science', color: '#5CC460', head: 'A planet that never sits still', line: 'Read an earthquake, then see this week’s real ones.', objects: 'volcano', map: [31, 47] },
  { id: 'astronomy', label: 'Astronomy', color: '#A88BFF', head: 'Reading old light', line: 'Set a planet in orbit and look back in time.', objects: 'astrolabe', map: [52, 8] },
  { id: 'data', label: 'Data Science', color: '#63E6BE', head: 'Finding truth in numbers', line: 'Learn to tell a pattern from luck.', objects: 'map', map: [73, 49] },
  { id: 'environment', label: 'Environment', color: '#8BCE89', head: 'The only home we have', line: 'Air, water, forests and what changes them.', objects: 'forest', map: [23, 68] },
  { id: 'networks', label: 'Networks', color: '#74C0FC', head: 'How everything connects', line: 'Fill a link and see why the internet slows down.', objects: 'telegraph', map: [88, 74] },
  { id: 'history', label: 'World History', color: '#FF7A33', head: 'The people before us', line: 'Civilizations, eras and what they left behind.', objects: 'ancient', map: [41, 88] },
  { id: 'architecture', label: 'Architecture', color: '#C9A27F', head: 'Rooms, towers and cities', line: 'Step into the drawings behind great buildings.', sims: ['beam'], objects: 'architectural drawing', map: [62, 73] },
  { id: 'archaeology', label: 'Archaeology', color: '#D4A017', head: 'Stories under the ground', line: 'Learn how to date a find, then see real ones.', sims: ['radiocarbon'], objects: 'terracotta', map: [20, 88] },
  { id: 'combat', label: 'Combat Atlas', color: '#F08A68', head: 'How the world learned to fight', line: 'A museum of martial arts from every continent.', objects: 'armor', map: [74, 90] },
];
export const FIELD = Object.fromEntries(FIELDS.map(f => [f.id, f])) as Record<string, Field>;
/** Which fields touch, for the map. */
export const TOUCHES: [string, string][] = [['physics', 'chemistry'], ['physics', 'mathematics'], ['physics', 'astronomy'], ['physics', 'engineering'], ['chemistry', 'biology'], ['chemistry', 'earth'], ['biology', 'neuroscience'], ['biology', 'environment'], ['earth', 'environment'], ['earth', 'engineering'], ['engineering', 'architecture'], ['engineering', 'data'], ['mathematics', 'data'], ['data', 'cs'], ['cs', 'networks'], ['architecture', 'history'], ['history', 'archaeology'], ['history', 'combat'], ['environment', 'archaeology'], ['architecture', 'combat'], ['mathematics', 'astronomy']];

export interface Showcased { wikiSlug: string; field: LabsDisciplineId; line: string; legacy: string; also: LabsDisciplineId[]; sim?: { id: string; label: string }; /** said plainly when there is little to read */ note?: string }
export const SHOWCASE: Showcased[] = [
  { wikiSlug: 'James_Watt', field: 'engineering', line: 'His separate condenser made steam power practical.', legacy: 'His governor was an early feedback control. Engines are still steadied the same way.', also: ['physics', 'chemistry'] },
  { wikiSlug: 'Santiago_Ramón_y_Cajal', field: 'neuroscience', line: 'He showed that the brain is made of separate cells.', legacy: 'Networks that learn, in brains and in computers, start from his idea.', also: ['biology', 'data', 'cs'], sim: { id: 'neuron', label: 'Fire a neuron' } },
  { wikiSlug: 'Euclid', field: 'mathematics', line: 'He wrote the most influential textbook in history.', legacy: 'Every proof you meet in school follows his pattern.', also: ['physics', 'architecture'], sim: { id: 'prime-sieve', label: 'Hunt for primes' } },
  { wikiSlug: 'Ada_Lovelace', field: 'cs', line: 'She published the first algorithm meant for a machine.', legacy: 'She saw that computers could work with symbols as well as numbers.', also: ['mathematics', 'data', 'networks'], sim: { id: 'sorting', label: 'Watch an algorithm run' } },
  { wikiSlug: 'Mary_Anning', field: 'earth', line: 'She dug up the fossils that revealed prehistoric life.', legacy: 'Her finds helped people accept that whole species had died out.', also: ['biology', 'archaeology'], note: 'Very little of her own writing was ever printed. Others published her finds, often without naming her.' },
  { wikiSlug: 'Eunice_Newton_Foote', field: 'environment', line: 'She was the first to link carbon dioxide to warming.', legacy: 'Climate science still builds on what she measured with two glass cylinders.', also: ['chemistry', 'earth'] },
  { wikiSlug: 'Johannes_Kepler', field: 'astronomy', line: 'He found that planets move in ellipses.', legacy: 'Space missions still plan their paths with his three laws.', also: ['mathematics', 'physics'], sim: { id: 'orbit', label: 'Set a planet in orbit' } },
  { wikiSlug: 'Michael_Faraday', field: 'physics', line: 'He discovered how moving magnets make electricity.', legacy: 'Almost every power station uses the effect he found.', also: ['chemistry', 'engineering', 'networks'] },
];

export interface Stop { text: string; where: string; field: LabsDisciplineId; tab: StudioTab; sim?: string }
export const QUESTIONS: { q: string; line: string; stops: Stop[] }[] = [
  { q: 'Why do bridges crack?', line: 'Five stops across four fields, from an old drawing to a live study.', stops: [
    { text: 'Look closely at real bridge drawings', where: 'Architecture museum', field: 'architecture', tab: 'museum' }, { text: 'Bend a beam until it sags', where: 'Engineering simulator', field: 'engineering', tab: 'explore', sim: 'beam' },
    { text: 'Learn what stress and strain mean', where: 'Engineering ideas', field: 'engineering', tab: 'study' }, { text: 'See what cold and heat do to a gas', where: 'Chemistry simulator', field: 'chemistry', tab: 'explore' }, { text: 'Find a study, or start one', where: 'Physics research', field: 'physics', tab: 'research' }] },
  { q: 'How do we know how old something is?', line: 'Five stops, from an object in a case to the atoms inside it.', stops: [
    { text: 'Look at things people made long ago', where: 'Archaeology museum', field: 'archaeology', tab: 'museum' }, { text: 'Date a find', where: 'Archaeology simulator', field: 'archaeology', tab: 'explore' },
    { text: 'Learn what atoms are made of', where: 'Chemistry ideas', field: 'chemistry', tab: 'study' }, { text: 'Meet the people who found deep time', where: 'Earth Science museum', field: 'earth', tab: 'museum' }, { text: 'Read what researchers are finding now', where: 'Environment research', field: 'environment', tab: 'research' }] },
  { q: 'Can we hear an earthquake coming?', line: 'Five stops, from deep rock to a warning on a phone.', stops: [
    { text: 'Read an earthquake', where: 'Earth Science simulator', field: 'earth', tab: 'explore' }, { text: 'Meet the people who mapped the deep Earth', where: 'Earth Science museum', field: 'earth', tab: 'museum' },
    { text: 'Learn to find a signal in noise', where: 'Data Science ideas', field: 'data', tab: 'study' }, { text: 'See why a warning can arrive late', where: 'Networks simulator', field: 'networks', tab: 'explore' }, { text: 'Find a study, or start one', where: 'Earth Science research', field: 'earth', tab: 'research' }] },
  { q: 'What makes a memory?', line: 'Five stops, from a hand-drawn cell to a machine that follows steps.', stops: [
    { text: 'Meet the people who drew the first neurons', where: 'Neuroscience museum', field: 'neuroscience', tab: 'museum' }, { text: 'Fire a neuron', where: 'Neuroscience simulator', field: 'neuroscience', tab: 'explore' },
    { text: 'Learn how cells work', where: 'Biology ideas', field: 'biology', tab: 'study' }, { text: 'Watch a machine put things in order', where: 'Computer Science simulator', field: 'cs', tab: 'explore' }, { text: 'Find a study, or start one', where: 'Neuroscience research', field: 'neuroscience', tab: 'research' }] },
];
