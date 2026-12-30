// Where the person last left the caret, so a tool opened beside the page puts its work there.
import type { Position, TextRange } from '../../../services/text';

export const WRITER_CARET_EVENT = 'tela:writer-caret';
let last: { deviceId: string; range: TextRange } | null = null;
export const noteCaret = (deviceId: string, range: TextRange) => { last = { deviceId, range }; };
export const lastCaret = () => last;
/** Moves the caret and gives the page the keyboard back. */
export const sendCaret = (deviceId: string, at: Position) => { noteCaret(deviceId, { anchor: at, focus: at }); window.dispatchEvent(new CustomEvent(WRITER_CARET_EVENT, { detail: { deviceId, at } })); };
