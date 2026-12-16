# Roland + Chen naval lines with Chatterbox, one line at a time, original seed timbres.
import json, re, sys, time, os
import torch, torchaudio as ta
from chatterbox.tts import ChatterboxTTS
spec = json.load(open(sys.argv[1], encoding='utf-8'))
out = sys.argv[2]; os.makedirs(out, exist_ok=True)
only = set(sys.argv[3].split(',')) if len(sys.argv) > 3 else None
seeds = {'Roland': 'D:/plajah-tmp/kokoro/seed_roland.wav', 'Chen': 'D:/plajah-tmp/kokoro/seed_chen.wav'}
model = ChatterboxTTS.from_pretrained(device='cuda')
def feel(tag):
    t = tag.lower()
    if re.search(r'shout|exhilarat|boisterous|fierce|eager|laugh', t): return 0.75, 0.35
    if re.search(r'whisper|quiet|soft|rueful|wistful|reflective', t): return 0.35, 0.5
    return 0.5, 0.5
for l in spec['lines']:
    if l['who'] not in seeds or (only and l['id'] not in only): continue
    m = re.match(r'\s*\[([^\]]*)\]\s*(.*)', l['text'], re.S)
    tag, text = (m.group(1), m.group(2)) if m else ('', l['text'])
    text = text.replace('—', ',').replace('’', "'")
    ex, cfg = feel(tag)
    torch.manual_seed(7)
    wav = model.generate(text, audio_prompt_path=seeds[l['who']], exaggeration=ex, cfg_weight=cfg)
    ta.save(f"{out}/{l['id']}.wav", wav, model.sr)
    print('ok', l['id'], round(wav.shape[-1] / model.sr, 1), 's', flush=True)
    time.sleep(2)   # let the laptop GPU breathe between lines
