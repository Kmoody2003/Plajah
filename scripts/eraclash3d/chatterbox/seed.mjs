import { KokoroTTS } from 'kokoro-js';
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
const text = 'The sea keeps its own counsel, and so do I. When the bell sounds, we move together, quiet and quick, and we do not stop until the work is done. Steady now. Watch the water, not the fire.';
for (const [name, voice] of [['roland','bm_george'],['chen','am_onyx'],['chen2','bm_lewis'],['roland2','bm_fable']]) {
  const a = await tts.generate(text, { voice, speed: 0.95 });
  await a.save(`seed_${name}.wav`); console.log('ok', name, voice);
}
