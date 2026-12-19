// Every part family, in the order the lab and Make list them.
import { BLADE } from './families/blade';
import { HAFT } from './families/haft';
import { BOW } from './families/bow';
import { FOCUS } from './families/focus';
import { PAULDRON, CLASP } from './families/cosmetic';
import { CHEST, LANTERN } from './families/props';
import { BUILDING } from './families/building';
import { TOWER } from './families/tower';
import { INDUSTRIAL } from './families/industrial';
import { CULTURAL } from './families/cultural';
import { STREET_FURNITURE } from './families/street';
import type { PartFamily } from './types';

export const FAMILIES: PartFamily[] = [BLADE, HAFT, BOW, FOCUS, PAULDRON, CLASP, CHEST, LANTERN, BUILDING, TOWER, INDUSTRIAL, CULTURAL, STREET_FURNITURE];

export const getFamily = (id: string): PartFamily | undefined => FAMILIES.find(f => f.id === id);
