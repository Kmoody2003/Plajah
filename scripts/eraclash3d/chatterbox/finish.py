import glob, os, sys, numpy as np, soundfile as sf, pyloudnorm as pl, lameenc, librosa
src, dst = sys.argv[1], sys.argv[2]
for f in sorted(glob.glob(src + '/*.wav')):
    d, sr = sf.read(f)
    if d.ndim > 1: d = d.mean(1)
    d = librosa.resample(d, orig_sr=sr, target_sr=44100); sr = 44100
    d, _ = librosa.effects.trim(d, top_db=40)
    pad = np.zeros(int(0.06 * sr)); d = np.concatenate([pad, d, pad * 3])
    d = pl.normalize.loudness(d, pl.Meter(sr).integrated_loudness(d), -22.0)
    pk = np.abs(d).max()
    if pk > 0.89: d *= 0.89 / pk
    enc = lameenc.Encoder(); enc.set_bit_rate(128); enc.set_in_sample_rate(sr); enc.set_channels(1); enc.set_quality(2)
    mp3 = enc.encode((d * 32767).astype(np.int16).tobytes()) + enc.flush()
    name = os.path.basename(f)[:-4]
    open(f'{dst}/{name}.mp3', 'wb').write(mp3)
    print(name, round(len(d) / sr, 1), 's', round(pl.Meter(sr).integrated_loudness(d), 1), 'LUFS')
