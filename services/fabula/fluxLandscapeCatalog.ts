// The Quiet Places series: twelve real-time 3D landscapes (engine/landscape). PURE data.
export const FLUX_LANDSCAPES = [
  { id: 'land-mirror-lake', name: 'Mirror Lake', line: 'Snow peaks and dark firs lie upside down in still water at first light, with mist lifting off the surface.' },
  { id: 'land-golden-meadow', name: 'Golden Meadow', line: 'Tall grass and wildflowers move in a slow evening wind, lit from behind by a low sun.' },
  { id: 'land-pine-mist', name: 'Pine Valley Mist', line: 'Ridge after ridge of spruce, with morning mist moving through the valleys between them.' },
  { id: 'land-quiet-shore', name: 'Quiet Shore', line: 'Small waves fold onto wet sand under a burning sunset. The slowest rhythm there is.' },
  { id: 'land-first-snow', name: 'First Snow', line: 'A winter valley the morning after. Laden spruces, blue shadows and a few last flakes.' },
  { id: 'land-silk-dunes', name: 'Silk Dunes', line: 'Wind-drawn desert ridges with one side gold and the other in shade, out to the horizon.' },
  { id: 'land-highland-loch', name: 'Highland Loch', line: 'Heather and bronze grass above dark water, under heavy moving cloud.' },
  { id: 'land-aurora-fjord', name: 'Aurora Fjord', line: 'Green light over snowbound mountains, and again in the black water below them.' },
  { id: 'land-autumn-water', name: 'Autumn Water', line: 'Gold birches and red oaks around a clear lake on a bright, still day.' },
  { id: 'land-above-clouds', name: 'Above the Clouds', line: 'Summits standing out of a sea of cloud as the sun comes up.' },
  { id: 'land-lavender-evening', name: 'Lavender Evening', line: 'Rows of lavender running to soft hills in the last warm light.' },
  { id: 'land-moonlit-cove', name: 'Moonlit Cove', line: 'A path of moonlight on a sheltered bay, dark pines, and fireflies in the grass.' },
] as const;
export type FluxLandscapeId = (typeof FLUX_LANDSCAPES)[number]['id'];
