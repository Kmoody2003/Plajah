// Apex's level worker: Playkit's (playkit/world/compiler/levelWorker.ts) with the makers of Apex's own compiled layers.
import { provide } from '../../../playkit/world/compiler/levelWorker';
import { makeKerbs } from './curbStrips';
provide('kerbs', makeKerbs);
