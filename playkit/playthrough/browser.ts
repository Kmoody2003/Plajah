// Browser bundle for plain-JS game pages (Era Clash 2D): window.PlajahPlaythrough = { createPlaythroughKit, scripts, … }.
// Built to public/games/shared/plajah-playthrough.js by `npm run build:playthrough` — rebuild after changing playkit/playthrough.
import { createPlaythroughKit, createCoach, createTelemetry, setTelemetryOptOut } from './index';
import { PLAYTHROUGH_SCRIPTS } from './scripts';

(window as any).PlajahPlaythrough = { createPlaythroughKit, createCoach, createTelemetry, setTelemetryOptOut, scripts: PLAYTHROUGH_SCRIPTS };
