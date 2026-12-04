# Plajah Voice: one voice system we own

Draft 1, 2026-12-03. Nothing here is built. Model facts come from model cards and web sources, not from our own tests.

## Goal

High-quality custom voices for Aria, the on-air hosts and DJs, the band and any other character. Live two-way talk with interruption, and able to act (tools). No per-use voice fees.

## Recommendation

Build one system with three ways to produce sound, and pick the cheapest one that fits each line.

| Way | Used for | Runs on | Running cost |
|---|---|---|---|
| **Rendered once** | DJ links, host breaks, band coaching lines, promos, narration | A rented GPU in short jobs; files stored | Pennies per batch, free to replay |
| **On device** | Aria and band chat, kids, offline apps | The user's browser or app | None |
| **Plajah voice server** | Best-quality live talk, weak devices | Our GPU, scales to zero | Per GPU hour, not per character |

## Models

| Job | Pick | Licence | Notes |
|---|---|---|---|
| Server voice, custom/cloned | Qwen3-TTS 1.7B | Apache 2.0 | 3 s cloning, 10 languages, maker claims 97 ms first audio |
| Device voice, custom | Kyutai Pocket TTS | CC BY 4.0, consent rule for cloning | Runs on CPU, about 200 ms first audio, 6 languages |
| Device voice, stock | Kokoro 82M (already wired) | Apache 2.0 | Fixed voices, no cloning |
| Server speech-to-text | Nemotron 3.5 ASR streaming 0.6B | OpenMDW 1.1, card says commercial-ready | 80 ms+ chunks, 40 locales |
| Device speech-to-text | Parakeet EOU 120M (English) or our Whisper engine | NVIDIA Open Model Licence / existing | Parakeet marks end of turn; browser build untested |
| Voice activity / turn end | Silero VAD + Pipecat Smart Turn | Open (Smart Turn BSD 2) | Smart Turn is about 8M parameters |

Not chosen:

- **Fish Speech / Fish S2 Pro.** Commercial use needs a paid licence (S2 Pro) or is marked non-commercial (1.5). We have a Fish provider in the code; it should not ship.
- **Chatterbox.** MIT code, but its maker retired it in August 2026.
- **NemotronLabs VoiceChat (true full-duplex).** Needs an 80 GB GPU and sources disagree on commercial use.

## Live two-way talk

A chain, not one speech-to-speech model:

mic → echo cancel → voice activity → streaming speech-to-text → agent (tools) → streaming voice → speaker

- **Interrupting:** when the person starts talking, stop playback, cancel the rest of the reply, and record only what was actually heard.
- **Agentic:** the middle step is the Aria / band mind we already have, so tools, grounding and safety rules stay.
- **Same character everywhere:** the voice is chosen by us, separately from the brain.
- **Music playing:** duck it while a character talks; suggest headphones for live band talk.
- **Server path:** Pipecat (BSD 2) worker joining a LiveKit room. LiveKit is already live for meetings.
- **Target:** under 1 s from end of speech to first sound. Unmeasured.

The agent brain is still a cost if it stays on Gemini. Replacing it with an open model on our GPU is a separate, later decision.

## The voice registry

One record per character: id, name, voice source clip, consent or release record, per-engine settings, style notes, who may use it. Every surface asks for `speak(characterId, text)` or opens `talk(characterId)`; nothing names a vendor.

### Where voices come from

- Invent them from a text description (Qwen3-TTS has a voice design variant), or record voice actors with a signed release.
- Do not clone from ElevenLabs output until their terms have been checked.
- No cloning of a real person without recorded consent.
- Children's surfaces stay on device; mic audio does not leave it.

## Cost

Cloud Run with one L4 GPU, 4 vCPU, 16 GiB is about **$1.05 an hour** (estimate from list prices).

| Use | Approx. per month |
|---|---|
| Rendering jobs only | a few dollars |
| 4 hours a day live | $125 |
| Always on | $765 |

The on-air estimate with ElevenLabs was $85–110 a month. An always-on GPU costs far more than that, so savings come from rendering once and running on device. The server pays off as live use grows. How many people one GPU can serve is unknown: one third-party test saw Qwen3-TTS only about real-time on an RTX 3090 with the official code, and official vLLM-Omni serving is offline-only. This must be measured before we rely on it.

Cold start: a scaled-to-zero server takes time to load models. Warm it when a talk screen opens and use the device voice until it is ready.

## What exists now

- `services/voice/aria/`: provider cascade (Kokoro → browser voice → server). Good base for the registry.
- `services/aria/ariaVoice.ts` + `routes/ariaSpeak.ts`: a second, ElevenLabs-only Aria path, used by `PlajahAgent`. Merge into one.
- Kokoro loads from a public CDN, so it fails offline. Bundle it.
- `providers/fishSpeech.ts` returns a synthetic buzz as if it were speech when its local server is off. Remove it.
- ElevenLabs also appears in on-air voices, band lines and generation catalog.
- On-device Whisper (`services/ambo/asrEngine.ts`) and band talk-back exist.

## Not covered

Singing. VYRA's and other artists' sung vocals need a separate system.

## Phases

0. **Listening test and measurements.** Same lines through Qwen3-TTS, Pocket TTS and Kokoro. Record quality, first-audio time, memory, speed. Pick by ear.
1. **Registry and one entry point.** Merge the two Aria paths, bundle Kokoro, remove Fish.
2. **Render once.** Hosts, DJs and band lines in our voices. Ends most ElevenLabs use.
3. **Live talk on device.** Interruption, turn detection, Aria first, then band.
4. **Voice server.** Same interface, LiveKit room, scale to zero, per-user limits.

## Sources

- https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base
- https://huggingface.co/kyutai/pocket-tts
- https://huggingface.co/hexgrad/Kokoro-82M
- https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b
- https://huggingface.co/nvidia/parakeet_realtime_eou_120m-v1
- https://github.com/resemble-ai/chatterbox
- https://huggingface.co/fishaudio/s2-pro
- https://huggingface.co/fishaudio/fish-speech-1.5
- https://cloud.google.com/run/pricing
- https://www.forasoft.com/blog/article/pipecat-vs-livekit-agents
- https://www.marktechpost.com/2026/08/09/nvidia-releases-nemotronlabs-voicechat-11b-an-open-full-duplex-speech-to-speech-model-with-450-ms-turn-taking-and-live-tool-calling/
