// ═══════════════════════════════════════════════════════════════════════════
// codecSelect — Hardware-First Multi-Codec WebCodecs Encoder Selection.
//
// Lets Fabula encode H.264, H.265/HEVC, AV1, and VP9 in ONE direct hardware
// pass when WebCodecs supports the requested codec on the device (NVENC /
// Intel QSV / AMD AMF / Apple VideoToolbox), eliminating the slow two-pass
// H.264 → FFmpeg re-encode penalty on supported web & desktop targets.
// ═══════════════════════════════════════════════════════════════════════════

export type HyperVideoCodecId = 'h264' | 'h265' | 'av1' | 'vp9';

export interface SelectedEncoderConfig {
  codecId: HyperVideoCodecId;
  codecString: string;
  muxerCodec: 'avc' | 'hevc' | 'av1' | 'vp9';
  hardwareAcceleration: 'prefer-hardware' | 'no-preference';
  latencyMode: 'realtime' | 'quality';
}

const CODEC_CANDIDATES: Record<HyperVideoCodecId, { muxer: SelectedEncoderConfig['muxerCodec']; strings: string[] }> = {
  h264: {
    muxer: 'avc',
    strings: ['avc1.640033', 'avc1.4D0033', 'avc1.4D0028', 'avc1.42E01F'],
  },
  h265: {
    muxer: 'hevc',
    // Main 10 / Main L5.1 → L4.1 (Apple VideoToolbox, NVENC, Intel QSV)
    strings: ['hvc1.1.6.L153.B0', 'hvc1.1.6.L123.B0', 'hev1.1.6.L153.B0', 'hev1.1.6.L120.B0'],
  },
  av1: {
    muxer: 'av1',
    // Main Profile Level 5.1 / 4.1 8-bit (RTX 40/50 NVENC, Intel Arc QSV, M3/M4)
    strings: ['av01.0.13M.08', 'av01.0.09M.08', 'av01.0.08M.08', 'av01.0.04M.08'],
  },
  vp9: {
    muxer: 'vp9',
    strings: ['vp09.00.51.08', 'vp09.00.41.08', 'vp09.00.31.08'],
  },
};

export async function selectHardwareVideoEncoder(opts: {
  codecId?: HyperVideoCodecId;
  width: number;
  height: number;
  bitrate: number;
  fps: number;
  quality?: boolean;
}): Promise<SelectedEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const codecId: HyperVideoCodecId = opts.codecId || 'h264';
  const entry = CODEC_CANDIDATES[codecId] || CODEC_CANDIDATES.h264;
  const latencyMode: 'realtime' | 'quality' = opts.quality ? 'quality' : 'realtime';

  // Always probe hardware acceleration FIRST; fall back to no-preference only if unavailable.
  for (const hw of ['prefer-hardware', 'no-preference'] as const) {
    for (const codecString of entry.strings) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec: codecString,
          width: opts.width,
          height: opts.height,
          bitrate: opts.bitrate,
          framerate: opts.fps,
          hardwareAcceleration: hw,
          latencyMode,
        });
        if (res.supported) {
          return {
            codecId,
            codecString,
            muxerCodec: entry.muxer,
            hardwareAcceleration: hw,
            latencyMode,
          };
        }
      } catch {
        /* try next profile/level */
      }
    }
  }
  return null;
}

/** Check if a Deliver codec ('h264' | 'h265' | 'av1' | 'vp9') can encode in a single direct WebCodecs pass. */
export async function canDirectSinglePassEncode(
  videoCodec: string,
  container: string,
  width: number,
  height: number,
  fps: number,
  bitrate: number,
): Promise<SelectedEncoderConfig | null> {
  const norm = (videoCodec || '').toLowerCase();
  const cont = (container || '').toLowerCase();
  const allowedMp4 = cont === 'mp4' && (norm === 'h264' || norm === 'h265' || norm === 'av1');
  if (!allowedMp4) return null;
  return selectHardwareVideoEncoder({
    codecId: norm as HyperVideoCodecId,
    width,
    height,
    bitrate,
    fps,
    quality: false,
  });
}
