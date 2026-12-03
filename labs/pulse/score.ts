// Re-export Pulse 8.3 procedural track generator from services/pulse (upgraded from early prototype).
export {
  generatePulseTrack,
  makeStandalonePlan,
  sectionAt,
  kickEnvAt,
  autoValueAt,
  riserAt,
  type PulseTrack,
  type PulseSectionSpan,
  type PulseCaption,
} from '../../services/pulse/trackGenerator';
