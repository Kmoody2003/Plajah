// playkit/index.ts
//
// Unified public entrypoint for the Plajah Game Engine Runtime (3D, 2.5D, 2D, Sports, Party & Parlor).

export * from './core/registry';
export * from './core/engine';
export * from './input/unifiedInput';
export * from './physics/runtime';
export * from './physics/rapierAdapter';
export * from './physics/physics2d';
export * from './audio/rhythmClock';
export * from './platform/bridge';
export * from './platform/mobileStandard';
export * from './platform/npuRuntime';
export * from './modes/mode2d';
export * from './modes/parlor';
export * from './character/organicRig';
export * from './render/clusteredLights';
export * from './render/probesGi';
export * from './render/pbrAdvanced';
export * from './render/decals';
export * from './render/froxelFog';
export * from './render/gpuCuller';
export * from './render/pipeline';
export * from './render/threeBridge';
export * from './render/webgpuCompute';
export * from './render/liveLighting';
export * from './render/unifiedPost';
export * from './world/prefabSpawner';
export * from './world/canopyArchitecture';
export * from './world/architecturalForms';
export * from './world/spatialChunker';
export * from './adapters/verticalAdapters';
export * from './adapters/visualOverhaulHooks';

export * from './materials/platformTextures';

// Streaming delivery: PJPK packs, boot traces, load budgets (docs/PLAYKIT_STREAMING.md)
export * from './stream/packFormat';
export * from './stream/streamPack';
export * from './stream/frameUploads';
export * from './stream/ktxLevels';
export * from './stream/bootTrace';
export * from './stream/loadBudget';
// Rust kernels (rust/plajah-mesh → mesh/plajah_mesh.wasm): platform default for every Plajah game; TS fallback built in
export * from './mesh/meshWasm';

// Card and board games: piece and card motion, table sound, moment effects
export * from './tabletop';
// Ball-and-cue games: exact ball physics, the stroke, the sound of the balls
export * as billiards from './physics/billiards';
export * from './input/cueStroke';
export * from './tabletop/ballSound';
