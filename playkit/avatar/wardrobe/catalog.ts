/**
 * catalog.ts — the avatar library, built from the reference folder (D:\plajah game assets deign from promtps\racer\
 * Game Avatars & NPCs): every tee, polo, shirt, jacket, trouser, skirt, shoe, hat, pair of glasses and work piece on
 * the sheets, with its colour and fabric; plus the race-day kit for Apex; plus LOOKS — complete characters matching
 * the turnaround sheets (they double as the city's people).
 */
import type { GarmentItem } from './garments';
import type { AccessoryItem } from './accessories';
import type { HairSheetProfile } from './hairEngine';
import lookFits from './lookFits.json';
import lookHeads from './lookHeads.json';
import { SCULPT_BY_ID } from '../sculpt';

const g = (id: string, name: string, template: string, color: string, pattern?: GarmentItem['fabric']['pattern'], source?: string, extra: Partial<GarmentItem['fabric']> = {}): GarmentItem =>
  ({ id, name, template, fabric: { color, pattern, ...extra }, source });

const TOPS_SHEET = 'Game asset sheet of tops';
const BOTTOMS_SHEET = 'Character wardrobe: bottoms';
const JACKETS_SHEET = 'Jacket and coat asset sheet';
const SHOES_SHEET = 'Game character footwear wardrobe';
const ACTIVE_SHEET = 'Character wardrobe: activewear';
const WORK_SHEET = 'Workwear and utility accessories';

export const GARMENTS: GarmentItem[] = [
  // ── tops (tops sheet, row by row) ──
  g('tee-white', 'White tee', 'tee', '#f2f1ee', 'knit', TOPS_SHEET),
  g('vtee-navy', 'Navy V-neck tee', 'vtee', '#1d2638', 'knit', TOPS_SHEET),
  g('tee-heather', 'Heather grey tee', 'tee', '#9a9c9f', 'knit', TOPS_SHEET),
  g('tee-olive', 'Olive pocket tee', 'tee', '#6b7552', 'knit', TOPS_SHEET),
  g('tee-grey', 'Grey pocket tee', 'tee', '#8f9296', 'knit', TOPS_SHEET),
  g('tee-charcoal', 'Charcoal tee', 'tee', '#55585c', 'knit', TOPS_SHEET),
  g('polo-navy', 'Navy polo', 'polo', '#1f2a44', 'knit', TOPS_SHEET),
  g('polo-burgundy', 'Burgundy polo', 'polo', '#6e1f2a', 'knit', TOPS_SHEET),
  g('polo-green', 'Forest polo', 'polo', '#1f5a32', 'knit', TOPS_SHEET),
  g('polo-white', 'White polo', 'polo', '#f3f2ef', 'knit', TOPS_SHEET),
  g('polo-red', 'Red polo', 'polo', '#c42127', 'knit', TOPS_SHEET),
  g('polo-maroon', 'Maroon pocket polo', 'polo', '#5a1d2a', 'knit', TOPS_SHEET),
  g('blouse-linen', 'White linen popover', 'blouse', '#f1efe8', 'canvas', TOPS_SHEET),
  g('shirt-oxford', 'Light blue oxford', 'shirtRolled', '#a9c4e3', 'canvas', TOPS_SHEET),
  g('blouse-floral', 'Navy floral blouse', 'blouse', '#1c2540', 'floral', TOPS_SHEET, { color2: '#e7a3a8', color3: '#f3efe2' }),
  g('shirt-utility', 'Sage utility shirt', 'shirtRolled', '#8ea183', 'canvas', TOPS_SHEET),
  g('shirt-chambray', 'Chambray shirt', 'shirt', '#9fb7d6', 'denim', TOPS_SHEET),
  g('ls-black', 'Black long sleeve', 'longsleeve', '#1a1a1c', 'knit', TOPS_SHEET),
  g('henley-charcoal', 'Charcoal henley', 'henley', '#4a4c50', 'knit', TOPS_SHEET),
  g('waffle-oat', 'Oatmeal waffle knit', 'longsleeve', '#d9cdb4', 'knit', TOPS_SHEET),
  g('breton', 'Breton stripe', 'longsleeve', '#f4f2ec', 'stripes', TOPS_SHEET, { color2: '#1d2742' }),
  g('tee-mustard', 'Mustard boxy tee', 'tee', '#d4a82c', 'knit', TOPS_SHEET),
  g('cardigan-navy', 'Navy cardigan', 'shirtOpen', '#22346a', 'knit', TOPS_SHEET),
  g('vtee-terracotta', 'Terracotta V-neck', 'vtee', '#c4664c', 'knit', TOPS_SHEET),
  // from the people sheets
  g('turtle-charcoal', 'Charcoal mock-neck sweater', 'turtleneck', '#35373b', 'knit', 'East Asian female turnaround'),
  g('shirt-denim', 'Denim work shirt', 'shirtRolled', '#46648c', 'denim', 'Elderly male craftsman turnaround'),
  g('shirt-white', 'White dress shirt', 'shirt', '#f6f6f4', 'canvas', 'Female business executive turnaround'),
  g('flannel-red', 'Red flannel (open)', 'shirtOpen', '#8e2a2a', 'plaid', 'Male worker turnaround', { color2: '#1a1414', color3: '#c04a3a' }),
  g('tee-crew-cream', 'Cream crew tee', 'tee', '#efe6d2', 'knit', 'Female avatar turnaround'),
  // ── activewear ──
  g('hoodie-grey', 'Grey zip hoodie', 'hoodie', '#5b5d61', 'knit', 'Athletic male turnaround'),
  g('hoodie-pink', 'Pink cropped hoodie', 'croppedHoodie', '#f2b6c6', 'knit', ACTIVE_SHEET),
  g('hoodie-black', 'Black graphic hoodie', 'hoodie', '#141416', 'knit', ACTIVE_SHEET),
  g('sportsbra-black', 'Black sports bra', 'sportsBra', '#151517', 'knit', ACTIVE_SHEET),
  g('sportsbra-lilac', 'Lilac sports bra', 'sportsBra', '#9b86c6', 'knit', ACTIVE_SHEET),
  g('jersey-basket', 'Blue basketball jersey', 'tank', '#2448a8', 'knit', ACTIVE_SHEET),
  g('jersey-football', 'Navy football shirt', 'jersey', '#1d2d6a', 'knit', ACTIVE_SHEET),
  g('jersey-baseball', 'Pinstripe baseball shirt', 'jersey', '#f3f3f3', 'pinstripe', ACTIVE_SHEET, { color2: '#1d2742' }),
  // ── outerwear (jackets sheet) ──
  g('jk-biker', 'Black leather biker', 'jacket', '#17171a', 'leather', JACKETS_SHEET),
  g('jk-bomber', 'Brown leather bomber', 'jacket', '#3a2a22', 'leather', JACKETS_SHEET),
  g('jk-trench', 'Leather trench', 'coat', '#2e211c', 'leather', JACKETS_SHEET),
  g('jk-suede', 'Suede trucker', 'jacket', '#5a4530', 'suede', JACKETS_SHEET),
  g('jk-denim', 'Denim jacket', 'jacket', '#36557e', 'denim', JACKETS_SHEET),
  g('jk-denim-light', 'Washed denim jacket', 'jacket', '#9db3c4', 'denim', JACKETS_SHEET),
  g('jk-denim-black', 'Black denim jacket', 'jacket', '#2b2d31', 'denim', JACKETS_SHEET),
  g('jk-sherpa', 'Sherpa denim jacket', 'jacket', '#25395e', 'denim', JACKETS_SHEET),
  g('blazer-navy', 'Navy blazer', 'blazer', '#1e2a46', 'plain', JACKETS_SHEET),
  g('blazer-grey', 'Grey tweed blazer', 'blazer', '#6c6c6a', 'tweed', JACKETS_SHEET, { color2: '#3c3c3a' }),
  g('blazer-black', 'Black blazer', 'blazer', '#151517', 'plain', JACKETS_SHEET),
  g('blazer-check', 'Check blazer', 'blazer', '#6e5c46', 'plaid', JACKETS_SHEET, { color2: '#3d3226', color3: '#8c7a62' }),
  g('jk-field', 'Olive field jacket', 'jacket', '#5f6847', 'canvas', 'Female avatar turnaround'),
  g('trk-navy', 'Navy track jacket', 'zipJacket', '#1e2a5a', 'plain', ACTIVE_SHEET),
  g('trk-green', 'Charcoal & lime track jacket', 'zipJacket', '#2b3330', 'plain', ACTIVE_SHEET),
  g('windbreaker-red', 'Red windbreaker', 'zipJacket', '#e3452f', 'plain', ACTIVE_SHEET),
  g('vest-utility', 'Olive utility vest', 'vest', '#5c6142', 'canvas', WORK_SHEET),
  g('vest-hiviz', 'Reflective safety vest', 'vest', '#ff7a1a', 'hiviz', WORK_SHEET),
  g('apron-canvas', 'Canvas shop apron', 'apron', '#5a4632', 'canvas', WORK_SHEET),
  g('apron-denim', 'Denim work apron', 'apron', '#24344e', 'denim', WORK_SHEET),
  // ── bottoms (bottoms sheet) ──
  g('jeans-mid', 'Natural wear jeans', 'jeans', '#4a6d96', 'denim', BOTTOMS_SHEET),
  g('jeans-dark', 'Dark rinse jeans', 'jeans', '#1f2c4a', 'denim', BOTTOMS_SHEET),
  g('jeans-black', 'Black jeans', 'jeans', '#1c1c1f', 'denim', BOTTOMS_SHEET),
  g('cargo-olive', 'Olive cargo pants', 'cargo', '#5b6340', 'canvas', BOTTOMS_SHEET),
  g('cargo-khaki', 'Desert khaki cargos', 'cargo', '#c7b38a', 'canvas', BOTTOMS_SHEET),
  g('cargo-camo', 'Camo cargos', 'cargo', '#4a4f3a', 'camo', BOTTOMS_SHEET, { color2: '#2a2c22', color3: '#7b7a5c' }),
  g('trousers-wool', 'Grey wool trousers', 'trousers', '#6a6b6d', 'tweed', BOTTOMS_SHEET, { color2: '#55565a' }),
  g('chinos-khaki', 'Khaki chinos', 'trousers', '#c4ad86', 'canvas', BOTTOMS_SHEET),
  g('trousers-navy', 'Navy trousers', 'trousers', '#1e2945', 'plain', BOTTOMS_SHEET),
  g('trousers-olive', 'Olive pleated trousers', 'trousers', '#6b7555', 'canvas', 'East Asian female turnaround'),
  g('work-pants', 'Brown work pants', 'cargo', '#5a5246', 'canvas', 'Elderly male craftsman turnaround'),
  g('shorts-denim', 'Frayed denim shorts', 'denimShorts', '#5e82ad', 'denim', BOTTOMS_SHEET),
  g('shorts-run', 'Black running shorts', 'shorts', '#17171a', 'plain', BOTTOMS_SHEET),
  g('shorts-cargo', 'Khaki cargo shorts', 'shorts', '#b49c72', 'canvas', BOTTOMS_SHEET),
  g('shorts-print', 'Tropical print shorts', 'shorts', '#2e6b6e', 'floral', BOTTOMS_SHEET, { color2: '#e86a3a', color3: '#f2d16b' }),
  g('skirt-plaid', 'Plaid pleated skirt', 'skirtMini', '#8e1f24', 'plaid', BOTTOMS_SHEET, { color2: '#1a1414', color3: '#e0c060' }),
  g('skirt-black', 'Black button skirt', 'skirtMini', '#151517', 'plain', BOTTOMS_SHEET),
  g('skirt-denim', 'Denim mini skirt', 'skirtMini', '#4f73a0', 'denim', BOTTOMS_SHEET),
  g('skirt-floral', 'Floral midi skirt', 'skirtMidi', '#f1e2cf', 'floral', BOTTOMS_SHEET, { color2: '#d86a7a', color3: '#6a9a6a' }),
  g('joggers-grey', 'Charcoal joggers', 'joggers', '#2f3134', 'knit', 'Athletic male turnaround'),
  g('trk-pants-navy', 'Navy track pants', 'joggers', '#1e2a5a', 'plain', ACTIVE_SHEET),
  g('leggings-black', 'Black leggings', 'leggings', '#141416', 'plain', ACTIVE_SHEET),
  g('leggings-camo', 'Neon camo leggings', 'leggings', '#e84a8a', 'camo', ACTIVE_SHEET, { color2: '#3ac0e0', color3: '#f2d83a' }),
  g('leggings-ombre', 'Lilac leggings', 'leggings', '#6a5a9a', 'plain', ACTIVE_SHEET),
  // ── one-piece ──
  g('race-plajah', 'Plajah race suit', 'raceSuit', '#5a1488', 'plain', 'Apex race day'),
  g('race-midnight', 'Midnight race suit', 'raceSuit', '#1a0f24', 'plain', 'Apex race day'),
  g('race-magenta', 'Magenta race suit', 'raceSuit', '#b8004a', 'plain', 'Apex race day'),
  g('race-white', 'White race suit', 'raceSuit', '#efeff2', 'plain', 'Apex race day'),
  g('race-orange', 'Copper race suit', 'raceSuit', '#c45a1a', 'plain', 'Apex race day'),
  g('coverall-navy', 'Navy mechanic coverall', 'coverall', '#24314f', 'canvas', 'Apex pit crew'),
  // ── footwear (footwear sheet) ──
  g('hightop-red', 'Red high-top canvas', 'hightop', '#c4222a', 'canvas', SHOES_SHEET),
  g('sneaker-neon', 'Neon sci-fi sneaker', 'sneaker', '#1f2a2c', 'plain', SHOES_SHEET),
  g('lowtop-yellow', 'Yellow low-top', 'sneaker', '#e4c22a', 'canvas', SHOES_SHEET),
  g('lowtop-blue', 'Blue low-top', 'sneaker', '#2a58b0', 'canvas', SHOES_SHEET),
  g('boot-combat', 'Heavy combat boot', 'boot', '#2a2a2c', 'leather', SHOES_SHEET),
  g('boot-adventure', 'Adventurer boot', 'tallBoot', '#5a3622', 'leather', SHOES_SHEET),
  g('boot-chelsea', 'Chelsea boot', 'boot', '#6a4128', 'suede', SHOES_SHEET),
  g('loafer-brown', 'Classic leather loafer', 'loafer', '#4a2a1c', 'leather', SHOES_SHEET),
  g('slipon-navy', 'Casual slip-on', 'loafer', '#2a3a66', 'canvas', SHOES_SHEET),
  g('loafer-black', 'Dress loafer', 'loafer', '#141416', 'leather', SHOES_SHEET),
  g('sandal-outdoor', 'Rugged sandal', 'sandal', '#3a2a22', 'leather', SHOES_SHEET),
  g('slide-cork', 'Casual slide', 'sandal', '#8a8a74', 'canvas', SHOES_SHEET),
  g('flipflop', 'Thong flip-flop', 'sandal', '#3a5a5a', 'plain', SHOES_SHEET),
  g('runner-lime', 'Performance runner', 'sneaker', '#9be22a', 'canvas', SHOES_SHEET),
  g('hightop-orange', 'Chunky high-top (orange)', 'hightop', '#e4622a', 'leather', SHOES_SHEET),
  g('trail-camo', 'Trail runner', 'sneaker', '#5a5a3a', 'camo', SHOES_SHEET, { color2: '#3a3a2a', color3: '#8a7a4a' }),
  g('sneaker-white', 'White leather sneaker', 'sneaker', '#f2f2f0', 'leather', 'East Asian female turnaround'),
  g('boot-work', 'Brown work boot', 'boot', '#6a4a2e', 'leather', 'Male worker turnaround'),
  g('heel-black', 'Black pump', 'heel', '#16161a', 'leather', 'Female business executive turnaround'),
  g('trainer-grey', 'Grey trainer', 'sneaker', '#4a4c50', 'canvas', 'Athletic male turnaround'),
  g('raceboot-black', 'Race boots', 'raceBoot', '#121214', 'leather', 'Apex race day'),
  // ── seen on the people sheets (2026-12-02 pass) ──
  g('varsity-navy', 'Navy varsity jacket', 'jacket', '#1e2a4a', 'knit', 'Character asset sheet turnaround'),
  g('sweater-charcoal', 'Charcoal crewneck sweater', 'sweater', '#34363a', 'knit', 'Male character turnaround'),
  g('coat-olive', 'Olive utility coat', 'coat', '#56553a', 'canvas', 'Female artist turnaround'),
  g('cargo-black', 'Black cargo pants', 'cargo', '#1d1e20', 'canvas', 'Male character turnaround'),
  g('jk-tactical', 'Olive tactical jacket', 'jacket', '#3b4230', 'canvas', 'Male character turnaround'),
  g('softshell-charcoal', 'Charcoal softshell jacket', 'zipJacket', '#2c2e32', 'plain', 'Female character turnaround'),
  // Rhea Castellanos, the Apex Race Day anchor (docs/apex-elohim/anchor/rhea-turnaround-sheet.jpg): the anchor-desk look
  g('blazer-anchor', 'Apex Race Day blazer', 'blazer', '#363840', 'plain', 'Rhea Castellanos turnaround', { roughness: 0.78, trimColor: '#8e222a' }),
  g('shell-cream', 'Cream knit shell', 'tank', '#e4d8bf', 'knit', 'Rhea Castellanos turnaround'),
  g('trousers-anchor', 'Charcoal suit trousers', 'trousers', '#2b2f38', 'tweed', 'Rhea Castellanos turnaround', { color2: '#24272e' }),
  // Era Clash: Lady Sayo's kosode (Sayo Flow turnaround 46b1b61a: indigo asa, a slight slub; white juban collar; tabi + zori)
  g('kosode-indigo', 'Indigo asa kosode', 'kosode', '#31334a', 'canvas', 'Sayo Flow turnaround', { roughness: 0.86 }),
  g('juban-white', 'White juban', 'juban', '#e8e3d6', 'plain', 'Sayo Flow turnaround', { roughness: 0.8 }),
  g('tabi-zori', 'White tabi on straw zori', 'tabi', '#efece4', 'plain', 'Sayo Flow turnaround'),
  g('ls-navy-asa', 'Navy asa kosode (under armour)', 'longsleeve', '#2c3757', 'canvas', 'Haru Flow turnaround cd4a0112', { roughness: 0.86 }),
  g('hakama-navy', 'Navy asa hakama', 'hakama', '#26304e', 'canvas', 'Haru Flow turnaround cd4a0112', { roughness: 0.88 }),
  g('tabi-navy', 'Navy tabi on straw waraji', 'tabi', '#2a3048', 'canvas', 'Haru Flow turnaround cd4a0112'),
  // Era Clash cast (Kenne's Flow sheets, Era Clash Assets 12-17-26): the base layers under each character's Forge kit
  // (scripts/eraclash3d/characters/<id>-flow/rig.json, built on the rig by scripts/avatar/.eraKit.tmp.ts)
  g('gambeson-oat', 'Quilted gambeson sleeves', 'longsleeve', '#a99c7c', 'canvas', 'Knight Flow turnaround'),
  g('chausses-mail', 'Mail chausses', 'trousers', '#6b6b6a', 'knit', 'Knight Flow turnaround'),
  g('boot-riding', 'Turned-down riding boot', 'tallBoot', '#5c3c26', 'leather', 'Knight Flow turnaround'),
  g('happi-indigo', 'Indigo work happi', 'shirtOpen', '#3d4f6c', 'canvas', 'Fisherman Flow turnaround'),
  g('fundoshi', 'Cotton loincloth', 'shorts', '#cfc8b6', 'canvas', 'Fisherman Flow turnaround'),
  g('waraji', 'Straw waraji', 'sandal', '#a68b5c', 'canvas', 'Fisherman Flow turnaround'),
  g('kosode-grey', 'Grey kosode', 'kosode', '#7b7c7a', 'canvas', 'Magistrate Kuroda Flow turnaround'),
  g('kataginu-black', 'Black kataginu', 'vest', '#1d1d1f', 'canvas', 'Magistrate Kuroda Flow turnaround'),
  g('jinbaori-black', 'Black jinbaori', 'vest', '#1b1a1a', 'canvas', 'Armored daimyo Flow turnaround', { trimColor: '#b08a3a' }),
  g('trousers-earth', 'Brown wool trousers', 'trousers', '#57483a', 'canvas', 'Sea-raider Flow turnaround'),
  g('trousers-ash', 'Grey hemp trousers', 'trousers', '#7a756b', 'canvas', 'Warrior monk Flow turnaround'),
  g('mail-shirt', 'Riveted mail shirt', 'longsleeve', '#5d5e5e', 'knit', 'Sea-raider Flow turnaround'),
  g('wrap-boot', 'Wrapped leg and shoe', 'tallBoot', '#6d6152', 'canvas', 'Warrior monk Flow turnaround'),
  g('ls-iron', 'Blackened arming coat', 'longsleeve', '#2a2a2b', 'canvas', 'Armored captain Flow turnaround'),
  g('blouse-rust', 'Rust linen blouse', 'blouse', '#a9532f', 'canvas', 'Female character turnaround'),
  g('trousers-charcoal', 'Charcoal tapered trousers', 'trousers', '#3a3b3f', 'tweed', 'Female character turnaround', { color2: '#2a2b2e' }),
  g('trousers-black', 'Black suit trousers', 'trousers', '#1b1b1e', 'plain', 'Female architect turnaround'),
  g('trousers-taupe', 'Taupe slacks', 'trousers', '#6b5e4f', 'canvas', 'Elderly man turnaround'),
  g('shorts-charcoal', 'Charcoal shorts', 'shorts', '#3b3c3f', 'canvas', 'Athletic female turnaround'),
  g('leggings-plum', 'Plum leggings', 'leggings', '#3a1e27', 'plain', 'Athletic woman turnaround'),
  g('tee-black-graphic', 'Black graphic tee', 'tee', '#1c1c1f', 'knit', 'Young male avatar turnaround'),
  g('hoodie-washed', 'Washed black hoodie', 'hoodie', '#3b3b3d', 'knit', 'Game avatar turnaround'),
  g('jeans-baggy', 'Baggy dark jeans', 'cargo', '#2f4769', 'denim', 'Game avatar turnaround'),
  g('cardigan-olive', 'Olive cable cardigan', 'jacket', '#4a4b2e', 'knit', 'Elderly man turnaround'),
  g('shirt-check', 'Check shirt', 'shirt', '#8b7d66', 'plaid', 'Elderly man turnaround', { color2: '#5a4e3e', color3: '#c4b59a' }),
  g('dress-top-rust', 'Rust floral wrap dress', 'blouse', '#9b4220', 'floral', 'Woman turnaround views for game', { color2: '#2a1810', color3: '#d9883a' }),
  g('dress-skirt-rust', 'Rust floral wrap dress (skirt)', 'skirtMidi', '#9b4220', 'floral', 'Woman turnaround views for game', { color2: '#2a1810', color3: '#d9883a' }),
  // evening gown: a sleeveless satin bodice over a flared midi skirt in the same cloth (Vesper Hale's on 8.9)
  g('gown-top-garnet', 'Garnet satin evening gown', 'tank', '#5a0f22', 'plain', 'Blue Lantern 8.9', { roughness: 0.32, sheen: 0.8 }),
  g('gown-skirt-garnet', 'Garnet satin evening gown (skirt)', 'skirtMidi', '#5a0f22', 'plain', 'Blue Lantern 8.9', { roughness: 0.32, sheen: 0.8 }),
  g('hightop-black', 'Black canvas high-top', 'hightop', '#26272a', 'canvas', 'Game avatar turnaround'),
  g('lowtop-white', 'White canvas low-top', 'sneaker', '#ebe8e1', 'canvas', 'Young male avatar turnaround'),
  g('trainer-black', 'Black trainer', 'sneaker', '#1d1d1f', 'canvas', 'Athletic female turnaround'),
  // ── hands ──
  g('gloves-race', 'Race gloves', 'gloves', '#141416', 'leather', 'Apex race day'),
  g('gloves-work', 'Leather work gloves', 'gloves', '#8a7a5a', 'suede', WORK_SHEET),
  g('gloves-grip', 'Utility grip gloves', 'gloves', '#7a7c80', 'knit', WORK_SHEET),
];

const a = (id: string, name: string, kind: AccessoryItem['kind'], slot: AccessoryItem['slot'], color: string, extra: Partial<AccessoryItem> = {}): AccessoryItem =>
  ({ id, name, kind, slot, color, ...extra });
const EYE = 'Eyewear product sheet', HATS = 'Headwear asset sheet';

export const ACCESSORIES: AccessoryItem[] = [
  // eyewear sheet EYW-01 … 12
  a('eyw-aviator', 'Gold aviators', 'sunglasses', 'eyes', '#c8a85a', { frame: 'aviator', metal: true, color2: '#2a3a2a', source: EYE }),
  a('eyw-tortoise', 'Tortoise frames', 'glasses', 'eyes', '#5a3a22', { frame: 'wayfarer', source: EYE }),
  a('eyw-sport', 'Sport shield', 'sport', 'eyes', '#141416', { frame: 'wrap', color2: '#4a3a8a', source: EYE }),
  a('eyw-clear', 'Clear frames', 'glasses', 'eyes', '#e8ecef', { frame: 'square', source: EYE }),
  a('eyw-wayfarer', 'Black wayfarer sunglasses', 'sunglasses', 'eyes', '#111113', { frame: 'wayfarer', color2: '#1a2a1a', source: EYE }),
  a('eyw-browline', 'Browline frames', 'glasses', 'eyes', '#4a2e1c', { frame: 'clubmaster', source: EYE }),
  a('eyw-round-rose', 'Rose gold round', 'glasses', 'eyes', '#c9907a', { frame: 'round', metal: true, source: EYE }),
  a('eyw-cateye', 'Tortoise cat-eye sunglasses', 'sunglasses', 'eyes', '#5a3a22', { frame: 'cateye', color2: '#3a2414', source: EYE }),
  a('eyw-navy', 'Navy rectangle frames', 'glasses', 'eyes', '#22325a', { frame: 'square', source: EYE }),
  a('eyw-octagon', 'Silver octagon', 'glasses', 'eyes', '#c0c2c6', { frame: 'octagon', metal: true, source: EYE }),
  a('eyw-pilot', 'Tortoise pilot sunglasses', 'sunglasses', 'eyes', '#5a3a22', { frame: 'square', color2: '#3a2a14', source: EYE }),
  a('eyw-round-black', 'Black round wire', 'glasses', 'eyes', '#18181a', { frame: 'round', metal: true, source: EYE }),
  // headwear sheet
  a('cap-denim', 'Washed denim cap', 'cap', 'head', '#5d7fa8', { pattern: 'denim', source: HATS }),
  a('cap-camo', 'Camo trucker', 'cap', 'head', '#5a6040', { pattern: 'camo', color2: '#2a2c22', source: HATS }),
  a('cap-navy', 'Navy cap', 'cap', 'head', '#1f2a48', { source: HATS }),
  a('cap-red', 'Faded red cap', 'cap', 'head', '#b44a4a', { source: HATS }),
  a('beanie-charcoal', 'Charcoal cuff beanie', 'beanie', 'head', '#3a3c40', { source: HATS }),
  a('beanie-olive', 'Olive beanie', 'beanie', 'head', '#5d6644', { source: HATS }),
  a('beanie-orange', 'Orange pom beanie', 'beanie', 'head', '#e8641e', { color2: '#f07a2a', source: HATS }),
  a('beanie-cream', 'Cream waffle beanie', 'beanie', 'head', '#ece6d8', { source: HATS }),
  a('hat-straw', 'Straw sun hat', 'sunhat', 'head', '#d9c59a', { color2: '#1a1a1a', source: HATS }),
  a('hat-bucket-khaki', 'Khaki boonie', 'bucket', 'head', '#c4b28c', { source: HATS }),
  a('hat-panama', 'Panama', 'fedora', 'head', '#dccaa0', { color2: '#1a1a1a', source: HATS }),
  a('hat-bucket-olive', 'Olive bucket hat', 'bucket', 'head', '#6a7250', { source: HATS }),
  a('hat-fedora-brown', 'Brown fedora', 'fedora', 'head', '#4a3022', { color2: '#6a4a32', source: HATS }),
  a('hat-fedora-black', 'Black fedora', 'fedora', 'head', '#161618', { color2: '#0a0a0a', source: HATS }),
  a('hat-straw-fedora', 'Straw fedora', 'fedora', 'head', '#e0cfa6', { color2: '#8a7a6a', source: HATS }),
  a('hat-fedora-grey', 'Grey fedora', 'fedora', 'head', '#4a4c50', { color2: '#222', source: HATS }),
  // race day
  a('helmet-plajah', 'Plajah race helmet', 'helmet', 'head', '#f2f2f4', { color2: '#d40055', source: 'Apex race day' }),
  a('helmet-black', 'Matte black helmet', 'helmet', 'head', '#18181a', { color2: '#ff8c00', source: 'Apex race day' }),
  // jewellery / bags / work
  a('watch-steel', 'Steel watch', 'watch', 'wrist', '#c4c6ca', { source: 'Jewelry and accessories asset sheet' }),
  a('watch-black', 'Black sport watch', 'watch', 'wrist', '#1a1a1c', { pattern: 'leather', color2: '#2a2a2e', source: 'East Asian female turnaround' }),
  a('watch-gold', 'Gold watch', 'watch', 'wrist', '#c8a85a', { color2: '#f2e6c8', source: 'Jewelry and accessories asset sheet' }),
  a('chain-gold', 'Gold chain', 'chain', 'neck', '#d4af5a', { source: 'Jewelry and accessories asset sheet' }),
  a('chain-silver', 'Silver chain', 'chain', 'neck', '#c8cacc', { source: 'Jewelry and accessories asset sheet' }),
  a('earrings-gold', 'Gold studs', 'earrings', 'ears', '#d4af5a', { source: 'Jewelry and accessories asset sheet' }),
  a('earrings-pearl', 'Pearl studs', 'earrings', 'ears', '#f2eee4', { source: 'Jewelry and accessories asset sheet' }),
  a('obi-rose', 'Rose silk obi (Lady Sayo)', 'obi', 'waist', '#86474b', { source: 'Sayo Flow turnaround' }),
  a('belt-brown', 'Brown leather belt', 'belt', 'waist', '#4a2e1c', { source: 'Formalwear and accessories flat lay' }),
  a('belt-black', 'Black leather belt', 'belt', 'waist', '#141416', { source: 'Formalwear and accessories flat lay' }),
  a('toolbelt', 'Leather tool belt', 'toolbelt', 'waist', '#4a3424', { source: WORK_SHEET }),
  a('backpack-black', 'Black backpack', 'backpack', 'back', '#1c1c1e', { source: 'Game asset sheet for bags' }),
  a('backpack-blue', 'Blue duffel pack', 'backpack', 'back', '#24489a', { source: 'Game asset sheet for bags' }),
  a('lanyard', 'ID lanyard', 'lanyard', 'neck', '#22325a', { source: 'Doctor turnaround' }),
  a('stethoscope', 'Stethoscope', 'stethoscope', 'neck', '#1a1a1a', { source: 'Doctor turnaround' }),
];

/** Per-slot color/fabric overrides extracted directly from a character artwork sheet. */
export interface GarmentFabricOverride {
  color: string;
  color2?: string;
  trimColor?: string;
  pattern?: GarmentItem['fabric']['pattern'];
}

/** What a character wears. Every slot optional; `full` replaces top + bottom. */
export interface OutfitSelection {
  full?: string; top?: string; outer?: string; bottom?: string; feet?: string; hands?: string;
  hair: string; hairColor: string; beard: string; brows: string;
  gear: string[];
  /** Custom extracted colors/fabrics from Capture sheets applied on top of precision-fitted templates. */
  garmentOverrides?: Partial<Record<'full' | 'top' | 'outer' | 'bottom' | 'feet' | 'hands', GarmentFabricOverride>>;
  /** Sheet-measured AAA hair grooming profile (part, crown lift, temples, wave, lengths, melanin gradient). */
  hairProfile?: HairSheetProfile;
}

export interface Look {
  id: string;
  name: string;
  /** the reference sheet it recreates */
  source?: string;
  role?: string;
  body: Record<string, number>;
  skin: string;
  iris?: string;
  outfit: OutfitSelection;
  /** face and body sculpt (sculpt.ts), fitted to the reference sheet (scripts/avatar/fitLooks.ts) */
  sculpt?: Record<string, number>;
  /** the reference face's colouring as a per-vertex tint (skinMaterial FaceTint) */
  faceTint?: { v: number[]; c: string };
  /** the head's own skin picture, taken from the look's turntable or multi-view sheet (skinMaterial HeadSkin) */
  head?: { tex: string; rect: [number, number, number, number]; sclera?: string; paintedScalp?: boolean };
  /** the face geometry fitted to the reference (a relative blend shape) and its landmark-space source */
  likeness?: { v: number[]; d: string; lm?: number[]; eye?: { L: [number, number, number]; R: [number, number, number] } };
  /** the look's own expression clip, solved against its head (public/games/apex/avatar/performances/<file>) */
  performance?: string;
  /** hair volume measured from the rebuilt head */
  hairShape?: { hair: string; v: number[]; t: string };
}

const o = (x: Partial<OutfitSelection>): OutfitSelection => ({ hair: 'crew', hairColor: '#241b16', beard: 'none', brows: 'natural', gear: [], ...x });
const L = (id: string, name: string, source: string, role: string, body: Record<string, number>, skin: string, outfit: Partial<OutfitSelection>, iris?: string): Look =>
  ({ id, name, source, role, body, skin, outfit: o(outfit), iris });

export const LOOKS: Look[] = [
  // Apex race day first
  L('race-day', 'Race day', 'Apex', 'Driver', { sex: 1, age: 29, muscle: 0.6 }, '#a86d4a', { full: 'race-plajah', feet: 'raceboot-black', hands: 'gloves-race', hair: 'lowfade', hairColor: '#15110e', beard: 'boxed', gear: ['watch-steel'] }),
  L('race-day-f', 'Race day', 'Apex', 'Driver', { sex: 0, age: 27, muscle: 0.55 }, '#c68a64', { full: 'race-magenta', feet: 'raceboot-black', hands: 'gloves-race', hair: 'lowpony', hairColor: '#3b2619', gear: ['watch-black'] }),
  L('pit-crew', 'Pit crew', 'Apex', 'Mechanic', { sex: 1, age: 38, mass: 0.6, muscle: 0.6 }, '#8d5638', { full: 'coverall-navy', feet: 'boot-work', hands: 'gloves-grip', hair: 'buzz', hairColor: '#15110e', beard: 'stubble', gear: ['cap-navy'] }),
  // the turnaround sheets
  L('athletic-casual', 'Athletic casual', 'Athletic male game avatar turnaround', 'Runner', { sex: 1, age: 27, muscle: 0.7, mass: 0.42 }, '#c99a76', { top: 'hoodie-grey', bottom: 'joggers-grey', feet: 'trainer-grey', hair: 'lowfade', hairColor: '#15110e', beard: 'stubble' }),
  L('field-jacket', 'Field jacket', 'Female avatar turnaround views', 'Photographer', { sex: 0, age: 26 }, '#6e3f27', { top: 'tee-crew-cream', outer: 'jk-field', bottom: 'jeans-dark', feet: 'boot-chelsea', hair: 'afropuff', hairColor: '#15110e', gear: ['watch-black'] }),
  L('doctor', 'Doctor', 'Doctor turnaround views', 'Doctor', { sex: 1, age: 34 }, '#a86d4a', { top: 'polo-navy', bottom: 'chinos-khaki', feet: 'loafer-brown', hair: 'sidepart', hairColor: '#15110e', beard: 'boxed', gear: ['belt-brown', 'lanyard', 'stethoscope'] }),
  L('executive', 'Business executive', 'Female business executive turnaround', 'Executive', { sex: 0, age: 46 }, '#eac3a6', { top: 'shirt-white', outer: 'blazer-navy', bottom: 'trousers-navy', feet: 'heel-black', hair: 'bob', hairColor: '#8a6a4a', gear: ['watch-steel'] }, '#3a5f7d'),
  L('craftsman', 'Craftsman', 'Elderly male craftsman turnaround', 'Carpenter', { sex: 1, age: 68, muscle: 0.45 }, '#dba987', { top: 'shirt-denim', bottom: 'work-pants', feet: 'boot-work', hair: 'ivy', hairColor: '#c8c6c2', beard: 'boxed', gear: ['belt-brown', 'toolbelt'] }, '#6f8fa8'),
  L('worker', 'Worker', 'Male worker character turnaround', 'Builder', { sex: 1, age: 33, muscle: 0.7, mass: 0.55 }, '#c68a64', { top: 'tee-charcoal', outer: 'flannel-red', bottom: 'jeans-mid', feet: 'boot-work', hair: 'crew', hairColor: '#15110e', beard: 'stubble', gear: ['belt-brown'] }),
  L('minimal', 'Minimal', 'East Asian female character turnaround', 'Designer', { sex: 0, age: 32, blendA: 0.15, blendB: 0.75, blendC: 0.1 }, '#eac3a6', { top: 'turtle-charcoal', bottom: 'trousers-olive', feet: 'sneaker-white', hair: 'lob', hairColor: '#15110e', gear: ['watch-black'] }),
  L('architect', 'Architect', 'Female architect turnaround views', 'Architect', { blendA: 0.2, blendB: 0.4, blendC: 0.4, sex: 0, age: 36 }, '#b98a68', { top: 'blouse-linen', outer: 'blazer-navy', bottom: 'trousers-black', feet: 'loafer-black', hair: 'bun', hairColor: '#15110e', gear: ['lanyard'] }),
  L('artist', 'Artist', 'Female artist character turnaround', 'Painter', { blendA: 0.2, blendB: 0.4, blendC: 0.4, sex: 0, age: 30 }, '#9c6a4a', { top: 'tee-charcoal', outer: 'coat-olive', bottom: 'cargo-olive', feet: 'boot-combat', hair: 'lowpony', hairColor: '#15110e' }),
  L('elder-gent', 'Grandfather', 'Elderly man character turnarounds', 'Retiree', { blendA: 0.05, blendB: 0.85, blendC: 0.1, sex: 1, age: 76, mass: 0.5 }, '#d9a888', { top: 'shirt-check', outer: 'cardigan-olive', bottom: 'trousers-taupe', feet: 'loafer-black', hair: 'crew', hairColor: '#9a9894', gear: ['eyw-octagon'] }),
  L('young-male', 'Leather', 'Young male avatar turnaround views', 'Musician', { blendA: 0.05, blendB: 0.85, blendC: 0.1, sex: 1, age: 22, mass: 0.42 }, '#e5bf9c', { top: 'tee-black-graphic', outer: 'jk-biker', bottom: 'jeans-black', feet: 'lowtop-white', hair: 'textured', hairColor: '#15110e' }),
  L('runner-f', 'Athletic', 'Athletic female avatar turnaround', 'Athlete', { blendA: 0.05, blendB: 0.1, blendC: 0.85, sex: 0, age: 30, muscle: 0.7, mass: 0.4 }, '#e8bda0', { top: 'tee-olive', bottom: 'shorts-charcoal', feet: 'trainer-black', hair: 'lowpony', hairColor: '#6b4a30', gear: ['watch-black'] }),
  L('athletic-woman', 'Gym', 'Athletic woman turnaround views', 'Coach', { blendA: 0.85, blendB: 0.05, blendC: 0.1, sex: 0, age: 27, muscle: 0.75, mass: 0.4 }, '#5a3220', { top: 'sportsbra-black', bottom: 'leggings-plum', feet: 'sneaker-white', hair: 'bun', hairColor: '#15110e', gear: ['watch-black'] }),
  L('biker', 'Knit & denim', 'Male character turnaround views', 'Engineer', { blendA: 0.2, blendB: 0.4, blendC: 0.4, sex: 1, age: 31 }, '#a8775a', { top: 'sweater-charcoal', bottom: 'jeans-dark', feet: 'boot-combat', hair: 'crew', hairColor: '#15110e', beard: 'stubble' }),
  L('smart-casual', 'Denim jacket', 'Man character turnaround views', 'Photographer', { blendA: 0.05, blendB: 0.1, blendC: 0.85, sex: 1, age: 26 }, '#e8bfa2', { top: 'tee-grey', outer: 'jk-denim-light', bottom: 'jeans-dark', feet: 'boot-chelsea', hair: 'sidepart', hairColor: '#5a3b24' }),
  L('weekend', 'Smart casual', 'Man turnaround views for game', 'Manager', { blendA: 0.85, blendB: 0.05, blendC: 0.1, sex: 1, age: 34 }, '#4e2d1c', { top: 'shirt-oxford', outer: 'blazer-navy', bottom: 'chinos-khaki', feet: 'sneaker-white', hair: 'buzz', hairColor: '#15110e', beard: 'boxed' }),
  L('city-woman', 'Wrap dress', 'Woman turnaround views for game', 'Commuter', { blendA: 0.85, blendB: 0.05, blendC: 0.1, sex: 0, age: 32, mass: 0.65 }, '#5e3522', { top: 'dress-top-rust', bottom: 'dress-skirt-rust', feet: 'boot-chelsea', hair: 'bun', hairColor: '#15110e', gear: ['earrings-gold'] }),
  L('character-woman', 'Weekend', 'Character turnaround views of woman', 'Neighbour', { blendA: 0.05, blendB: 0.1, blendC: 0.85, sex: 0, age: 38, mass: 0.75 }, '#ecc6ac', { top: 'blouse-floral', bottom: 'jeans-mid', feet: 'trainer-grey', hair: 'longStraight', hairColor: '#5a3b24' }),
  L('character-f1', 'Linen', 'Female character turnaround views', 'Teacher', { blendA: 0.2, blendB: 0.4, blendC: 0.4, sex: 0, age: 31 }, '#a87452', { top: 'blouse-rust', bottom: 'trousers-charcoal', feet: 'loafer-brown', hair: 'lowbun', hairColor: '#15110e' }),
  L('character-f2', 'Outdoors', 'Female character turnaround views (2)', 'Hiker', { blendA: 0.05, blendB: 0.1, blendC: 0.85, sex: 0, age: 45 }, '#e2b9a0', { top: 'tee-heather', outer: 'softshell-charcoal', bottom: 'jeans-mid', feet: 'trainer-grey', hair: 'lowpony', hairColor: '#5a3b24' }),
  L('character-m1', 'Utility', 'Male character turnaround views (2)', 'Courier', { blendA: 0.15, blendB: 0.25, blendC: 0.6, sex: 1, age: 32, muscle: 0.6 }, '#b07a58', { top: 'tee-charcoal', outer: 'jk-tactical', bottom: 'cargo-black', feet: 'boot-combat', hair: 'crew', hairColor: '#15110e', beard: 'stubble' }),
  L('character-sheet', 'Street', 'Character sheet for game avatar', 'Student', { blendA: 0.2, blendB: 0.3, blendC: 0.5, sex: 1, age: 19, mass: 0.4 }, '#b98060', { top: 'hoodie-grey', bottom: 'jeans-mid', feet: 'hightop-red', hair: 'crew', hairColor: '#15110e', gear: ['cap-navy'] }),
  L('asset-sheet', 'Varsity', 'Character asset sheet turnaround', 'Student', { blendA: 0.85, blendB: 0.05, blendC: 0.1, sex: 1, age: 20, muscle: 0.6 }, '#6e3f27', { top: 'tee-grey', outer: 'varsity-navy', bottom: 'jeans-dark', feet: 'sneaker-white', hair: 'crew', hairColor: '#15110e' }),
  L('game-avatar', 'Hoodie', 'Game avatar turnaround views', 'Gamer', { blendA: 0.05, blendB: 0.85, blendC: 0.1, sex: 0, age: 20, mass: 0.4 }, '#e8c2a4', { top: 'hoodie-washed', bottom: 'jeans-baggy', feet: 'hightop-black', hair: 'bun', hairColor: '#15110e', gear: ['chain-silver'] }),
  // the head and face builder's people: a turnaround sheet plus a 360° head turntable and an expression clip each
  L('maker', 'Workshop', 'Character turnaround views of woman (head builder)', 'Mechanic', { blendA: 0.05, blendB: 0.85, blendC: 0.1, sex: 0, age: 27 }, '#d9ab8a', { top: 'tee-crew-cream', outer: 'jk-denim', bottom: 'jeans-mid', feet: 'boot-work', hair: 'bun', hairColor: '#15110e', gear: ['toolbelt'] }),
  L('outdoorsman', 'Waxed jacket', 'Elderly man turnaround views', 'Ranger', { blendA: 0.05, blendB: 0.05, blendC: 0.9, sex: 1, age: 60, muscle: 0.55 }, '#d6a887', { top: 'shirt-check', outer: 'coat-olive', bottom: 'work-pants', feet: 'boot-work', hair: 'textured', hairColor: '#b8b4ae', beard: 'full' }),
  L('grandmother', 'Grandmother', 'Elderly woman character turnaround', 'Retiree', { blendA: 0.1, blendB: 0.2, blendC: 0.7, sex: 0, age: 70, mass: 0.55 }, '#c99572', { top: 'polo-maroon', bottom: 'skirt-black', feet: 'loafer-brown', hair: 'lowbun', hairColor: '#b8b4ae', gear: ['belt-brown'] }),
  L('trainer', 'Trainer', 'Fitness trainer turnaround views', 'Personal trainer', { blendA: 0.05, blendB: 0.05, blendC: 0.9, sex: 0, age: 31, muscle: 0.8, mass: 0.42 }, '#d9a684', { top: 'tee-charcoal', bottom: 'leggings-black', feet: 'trainer-black', hair: 'ponytail', hairColor: '#15110e', gear: ['watch-black'] }),
  L('weekend-dad', 'Cargo shorts', 'Male character turnaround views (NPC male 05)', 'Coach', { blendA: 0.02, blendB: 0.03, blendC: 0.95, sex: 1, age: 38, mass: 0.8 }, '#e0b195', { top: 'polo-navy', bottom: 'shorts-cargo', feet: 'trainer-grey', hair: 'crew', hairColor: '#4a3322', beard: 'boxed', gear: ['watch-black'] }),
  L('suit', 'Suit', 'Turnaround views of man in suit', 'Lawyer', { blendA: 0.9, blendB: 0.05, blendC: 0.05, sex: 1, age: 33, muscle: 0.6 }, '#6b4028', { top: 'shirt-white', outer: 'blazer-black', bottom: 'trousers-black', feet: 'loafer-black', hair: 'buzz', hairColor: '#15110e', beard: 'boxed', gear: ['watch-steel'] }),
  L('counsel', 'Grey suit', 'Woman in business attire turnaround', 'Executive', { blendA: 0.02, blendB: 0.03, blendC: 0.95, sex: 0, age: 45 }, '#e3b79a', { top: 'blouse-linen', outer: 'blazer-grey', bottom: 'trousers-charcoal', feet: 'heel-black', hair: 'lowbun', hairColor: '#5a3b24' }, '#4a6a52'),
  // the Apex Race Day anchor (a virtual presenter; docs/apex-elohim/broadcast-intro-anchor.md): head, hair & body fitted from her turnaround + head sheets (lookHeads.json)
  L('rhea', 'Race-day anchor', 'Rhea Castellanos turnaround', 'TV anchor', { blendA: 0.15, blendB: 0.1, blendC: 0.75, sex: 0.08, age: 35, muscle: 0.52, mass: 0.38, height: 0.56 }, '#d3b4a4', {
    top: 'shell-cream', outer: 'blazer-anchor', bottom: 'trousers-anchor', feet: 'heel-black',
    hair: 'halfUpWaves', hairColor: '#2b2624', brows: 'none', gear: ['earrings-gold'],
    hairProfile: {
      partPosition: -0.04, crownLiftM: 0.011, templeVolumeM: 0.007, backVolumeM: 0.013,
      leftLengthRatio: 0.20, rightLengthRatio: 0.20, backLengthRatio: 0.23,
      waveAmplitude: 0.42, waveFrequency: 2.5, bangsCoverage: 0.06, halfUpGather: true,
      earExposed: true, crownProfileMm: [4.5, 11.0, 12.5, 8.5], gatherHeightRatio: 0.58, shoulderWidthRatio: 1.06,
      rootHex: '#282322', midHex: '#2b2624', tipHex: '#352822',
    },
  }, '#251d1a'),
  // Lady Sayo, Era Clash 3D (D:\\plajah game assets deign from promtps\\Era clash assest, sheet 46b1b61a): head from her Flow
  // turnaround + face close-up (scripts/avatar/sheetTurntable.py → headFromTurntable.ts), body fitted to the same sheet
  L('sayo', 'Lady Sayo', 'Sayo Flow turnaround', 'Era Clash: the daimyo\'s daughter', { blendA: 0.05, blendB: 0.9, blendC: 0.05, sex: 0, age: 21, muscle: 0.4, mass: 0.32, height: 0.65 }, '#e6c2a8', {
    top: 'juban-white', outer: 'kosode-indigo', feet: 'tabi-zori', gear: ['obi-rose'],
    hair: 'lowponySleek', hairColor: '#110d0b', brows: 'none',
  }, '#2a1a12'),
  // the Era Clash cast on the rig (Kenne's Flow sheets + turntables): base layers here, armour and period pieces from
  // the Forge kit (scripts/eraclash3d/characters/<id>-flow/rig.json); scored by forgeFidelity against sheet and turntable
  L('era-knight', 'Sir Roland', 'Knight Flow turnaround 17805cd5 + turntable 1e93e56b', 'Era Clash: the knight', { blendA: 0.05, blendB: 0.1, blendC: 0.85, sex: 1, age: 38, muscle: 0.8, mass: 0.75, height: 0.6 }, '#d6a688', {
    top: 'gambeson-oat', bottom: 'chausses-mail', feet: 'boot-riding', hair: 'textured', hairColor: '#4a3322', beard: 'boxed',
  }, '#5a4a3a'),
  L('era-monk', 'Chen', 'Warrior monk Flow turnaround dc9e6a2c + turntable 6d5588fb', 'Era Clash: the warrior monk', { blendA: 0.05, blendB: 0.85, blendC: 0.1, sex: 1, age: 45, muscle: 0.65, mass: 0.4, height: 0.63 }, '#c99470', {
    top: 'tee-mustard', bottom: 'trousers-ash', feet: 'wrap-boot', hair: 'bald', hairColor: '#1a1512', beard: 'none',
  }, '#2a1a12'),
  L('era-chieftain', 'Norse chieftain', 'Chieftain Flow turnaround b7c109f6 + turntable 561f9b0c', 'Era Clash: the raider chieftain', { blendA: 0.05, blendB: 0.05, blendC: 0.9, sex: 1, age: 52, muscle: 0.75, mass: 0.8, height: 0.6 }, '#d9a482', {
    top: 'mail-shirt', bottom: 'trousers-earth', feet: 'boot-adventure', hair: 'longWavy', hairColor: '#7a3e1e', beard: 'full',
  }, '#4a5a6a'),
  L('era-raider', 'Sea raider', 'Sea-raider Flow turnaround 6ebb934f + turntable 284a88c3', 'Era Clash: a northern sea raider', { blendA: 0.05, blendB: 0.05, blendC: 0.9, sex: 1, age: 36, muscle: 0.7, mass: 0.6, height: 0.54 }, '#d7a487', {
    top: 'mail-shirt', bottom: 'trousers-earth', feet: 'wrap-boot', hair: 'mediumWavy', hairColor: '#5a3b24', beard: 'full',
  }, '#4a5a6a'),
  L('era-daimyo', 'Lord Takamine', 'Armored daimyo Flow turnaround c9058c9a + turntable 9251fe3b', 'Era Clash: the daimyo', { blendA: 0.05, blendB: 0.9, blendC: 0.05, sex: 1, age: 58, muscle: 0.55, mass: 0.5, height: 0.58 }, '#c8956e', {
    top: 'ls-black', outer: 'jinbaori-black', bottom: 'trousers-navy', feet: 'tabi-zori', hair: 'bun', hairColor: '#6e6a66', beard: 'mustache',
  }, '#24160f'),
  // Haru, the hero: the Flow sheet cd4a0112's cut (topknot, dou, sode, kusazuri, suneate) in red lacquer + navy lacing (Kenne 12-19)
  L('era-haru', 'Haru', 'Samurai Flow turnaround cd4a0112 + armour material sheets 84eaae39/8d0fb9f0', 'Era Clash: Haru, the hero', { blendA: 0.05, blendB: 0.9, blendC: 0.05, sex: 1, age: 26, muscle: 0.7, mass: 0.45, height: 0.62 }, '#d2a27e', {
    top: 'ls-navy-asa', bottom: 'hakama-navy', feet: 'tabi-navy', hair: 'sweptTopknot', hairColor: '#121014', beard: 'none',
  }, '#24160f'),
  L('era-captain', 'The armoured captain', 'Armored captain Flow turnaround ebab2b7f + turntable f83e7998', 'Era Clash: the dark captain', { blendA: 0.05, blendB: 0.1, blendC: 0.85, sex: 1, age: 40, muscle: 0.75, mass: 0.6, height: 0.57 }, '#c99a7a', {
    top: 'ls-iron', bottom: 'chausses-mail', feet: 'boot-combat', hair: 'crew', hairColor: '#1a1512', beard: 'none', gear: ['helmet-black'],
  }, '#3a2a1a'),
  L('era-fisherman', 'Otsu fisherman', 'Fisherman Flow turnaround ce3ae39d + turntable aa67d73b', 'Era Clash: a fisherman of Otsu-no-ura', { blendA: 0.05, blendB: 0.9, blendC: 0.05, sex: 1, age: 48, muscle: 0.55, mass: 0.3, height: 0.51 }, '#b98560', {
    outer: 'happi-indigo', bottom: 'fundoshi', feet: 'waraji', hair: 'crew', hairColor: '#2a2420', beard: 'stubble',
  }, '#24160f'),
  L('era-magistrate', 'Magistrate Kuroda', 'Magistrate Kuroda Flow turnaround fb6a554e + turntable 86078ba5', 'Era Clash: the magistrate', { blendA: 0.05, blendB: 0.9, blendC: 0.05, sex: 1, age: 50, muscle: 0.45, mass: 0.4, height: 0.6 }, '#d2a27e', {
    top: 'juban-white', outer: 'kosode-grey', feet: 'tabi-zori', hair: 'bun', hairColor: '#16120f', beard: 'none',
  }, '#24160f'),
  // the six Otsu-no-ura townsfolk (Flow sheet 95e835e4, turntable 88ae4555): sides and backs from the turntable
  L('era-tf-woman', 'Otsu townswoman', 'Townsfolk sheet 95e835e4 #1', 'Era Clash: a townswoman with a basket', { blendA: 0.05, blendB: 0.9, blendC: 0.05, sex: 0, age: 42, muscle: 0.4, mass: 0.4, height: 0.52 }, '#c8956e', {
    top: 'juban-white', outer: 'kosode-indigo', feet: 'waraji', hair: 'lowbun', hairColor: '#1a1512', brows: 'none',
  }, '#24160f'),
  L('era-tf-carpenter', 'Old carpenter', 'Townsfolk sheet 95e835e4 #2', 'Era Clash: the old carpenter', { blendA: 0.05, blendB: 0.9, blendC: 0.05, sex: 1, age: 68, muscle: 0.5, mass: 0.25, height: 0.47 }, '#b98560', {
    outer: 'happi-indigo', bottom: 'trousers-navy', feet: 'waraji', hair: 'crew', hairColor: '#8a8580', beard: 'stubble',
  }, '#24160f'),
  L('era-tf-boy', 'Town boy', 'Townsfolk sheet 95e835e4 #3', 'Era Clash: a town boy', { blendA: 0.05, blendB: 0.9, blendC: 0.05, sex: 1, age: 12, muscle: 0.3, mass: 0.3, height: 0.62 }, '#c8956e', {
    outer: 'happi-indigo', bottom: 'fundoshi', feet: 'waraji', hair: 'crew', hairColor: '#120f0d', beard: 'none',
  }, '#24160f'),
  L('era-tf-acolyte', 'Temple acolyte', 'Townsfolk sheet 95e835e4 #4', 'Era Clash: the temple acolyte', { blendA: 0.05, blendB: 0.9, blendC: 0.05, sex: 1, age: 35, muscle: 0.45, mass: 0.4, height: 0.56 }, '#c8956e', {
    top: 'juban-white', outer: 'kosode-grey', bottom: 'trousers-ash', feet: 'tabi-zori', hair: 'bald', hairColor: '#1a1512', beard: 'none',
  }, '#24160f'),
  L('era-tf-labourer', 'Harbour labourer', 'Townsfolk sheet 95e835e4 #5', 'Era Clash: a harbour labourer', { blendA: 0.05, blendB: 0.9, blendC: 0.05, sex: 1, age: 40, muscle: 0.6, mass: 0.5, height: 0.55 }, '#b98560', {
    outer: 'happi-indigo', bottom: 'trousers-navy', feet: 'waraji', hair: 'crew', hairColor: '#16120f', beard: 'stubble',
  }, '#24160f'),
  L('era-tf-ashigaru', 'Ashigaru watchman', 'Townsfolk sheet 95e835e4 #6', 'Era Clash: an ashigaru of the watch', { blendA: 0.05, blendB: 0.9, blendC: 0.05, sex: 1, age: 30, muscle: 0.6, mass: 0.45, height: 0.5 }, '#c8956e', {
    top: 'ls-iron', outer: 'kosode-grey', bottom: 'trousers-navy', feet: 'wrap-boot', hair: 'crew', hairColor: '#16120f', beard: 'stubble',
  }, '#24160f'),
];

export const GARMENT_BY_ID = new Map(GARMENTS.map((x) => [x.id, x]));
export const ACCESSORY_BY_ID = new Map(ACCESSORIES.map((x) => [x.id, x]));
// fitted to their reference sheets (scripts/avatar/fitLooks.ts): body, face and body sculpt, skin tone, hair colour
for (const l of LOOKS) {
  const f = (lookFits as unknown as Record<string, { body?: Record<string, number>; sculpt?: Record<string, number>; skin?: string; iris?: string; hairColor?: string; likeness?: { v: number[]; d: string; lm?: number[] } | null; hairShape?: { hair: string; v: number[]; t: string }; faceTint?: { v: number[]; c: string } }>)[l.id];
  if (!f) continue;
  if (f.body) l.body = { ...l.body, ...f.body };
  if (f.sculpt) l.sculpt = f.sculpt;
  if (f.skin) l.skin = f.skin;
  if (f.hairColor) l.outfit = { ...l.outfit, hairColor: f.hairColor };
  if (f.faceTint) l.faceTint = f.faceTint;
  if (f.iris) l.iris = f.iris;
  if (f.likeness) l.likeness = f.likeness;
  if (f.hairShape) l.hairShape = f.hairShape;
}

// heads built from the looks' turntables or multi-view sheets (scripts/avatar/headFromTurntable.ts & Character Rigger):
// the fitted head geometry, head texture, hair profile, and body proportions replace the older parametric defaults.
for (const l of LOOKS) {
  const h = (lookHeads as unknown as Record<string, {
    likeness?: { v: number[]; d: string; eye?: { L: [number, number, number]; R: [number, number, number]; zOffsetM?: number } };
    tex?: string; rect?: [number, number, number, number]; paintedScalp?: boolean;
    skin?: string; eyes?: { iris?: string; sclera?: string };
    hair?: string; hairStyle?: string; hairProfile?: HairSheetProfile;
    body?: Record<string, number>; sculpt?: Record<string, number>; perf?: string;
  }>)[l.id];
  if (!h?.likeness) continue;
  l.likeness = h.likeness;
  if (h.perf) l.performance = h.perf;
  if (h.body) l.body = { ...l.body, ...h.body };
  const mergedSculpt = h.sculpt ? { ...(l.sculpt ?? {}), ...h.sculpt } : l.sculpt;
  if (mergedSculpt) l.sculpt = Object.fromEntries(Object.entries(mergedSculpt).filter(([k]) => { const c = SCULPT_BY_ID.get(k); return !!c && !c.face; }));
  if (h.tex && h.rect) {
    l.head = { tex: h.tex, rect: h.rect, ...(h.eyes?.sclera ? { sclera: h.eyes.sclera } : {}), ...(h.paintedScalp === false ? { paintedScalp: false } : {}) };
    if (h.eyes?.iris) l.iris = h.eyes.iris;
    delete l.faceTint;
    if (h.skin) l.skin = h.skin;
    l.outfit = {
      ...l.outfit,
      beard: 'none',
      brows: 'none',
      ...(h.hair ? { hairColor: h.hair } : {}),
      ...(h.hairStyle ? { hair: h.hairStyle } : {}),
      ...(h.hairProfile ? { hairProfile: h.hairProfile } : {}),
    };
  }
}
// Lady Sayo, fitted in profile against her Flow turnaround (sculpt sweep 12-18, scored by forgeFidelity): a fuller
// chest (the kosode front stood behind the art's line: side torso IoU 0.907 → 0.931 at +0.2, worse past it) and a
// slightly shallower skull (side head 0.874 → 0.880 at −0.3). Set after the head loop, which drops face channels.
{ const sayo = LOOKS.find((l) => l.id === 'sayo'); if (sayo) sayo.sculpt = { ...(sayo.sculpt ?? {}), chest: 0.2, headDepth: -0.3 }; }
export const LOOK_BY_ID = new Map(LOOKS.map((x) => [x.id, x]));
export const DEFAULT_OUTFIT: OutfitSelection = LOOKS[0].outfit;
