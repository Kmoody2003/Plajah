// Books — accounting inside Tela (docs/tela-sheets-parity.md §7). Pure TypeScript; the Grid
// attaches a Books ledger to its workbook (Workbook.books) and the sheet engine reports from it.
export * from './model';
export * from './ledger';
export * from './statements';
export * from './schedules';
export * from './templates';
export * from './elevateAdapter';
export { sha256Hex, canonicalJson } from './sha256';
