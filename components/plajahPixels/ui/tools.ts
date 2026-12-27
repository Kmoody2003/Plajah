// Perform's tools, and every control in each, so "Find any control" can take you straight to it.
export const TOOLS = {
  Words: ['Your own words', 'Song title', 'Timed lyrics', 'Typed lyrics on the beat', 'Live captions', 'Fonts', 'Gradient fill', 'Outline', 'Shatter', 'Float, wave, bounce', 'Vowels and consonants react'],
  Looks: ['Parameters of this look', 'Every look and captured looks', 'Import ISF', 'Write a shader (GLSL)', 'Water and forest in 3D', '3D camera', 'Milkdrop next and random', 'Falling MIDI notes', 'Palette'],
  Effects: ['Colour split', 'VHS', 'Glitch', 'Zoom blur', 'Film noise', 'Wave warp', 'Neon edges', 'Mirror', 'Invert strobe', 'Thermal', 'Mosaic', 'Blur and trails', 'Blend layer', 'Blend on the beat'],
  Colour: ['Palette', 'Brightness', 'Contrast', 'Saturation', 'Gamma'],
  Stage: ['Stage lighting', 'Beams and fixtures', 'Light colour', 'Strobe on the beat', 'Bass camera shake'],
  Shapes: ['Particles', 'Slice and mirror', 'Slice push', 'Turn on the beat', 'Depth', 'Camera fly-through', 'Cut out the subject'],
  Music: ['Sensitivity', 'Smoothing', 'Detail (FFT size)', 'Speed', 'Lyrics drive the picture', 'Song drives any slider (driver matrix)'],
  Controllers: ['MIDI', 'Learn', 'Knobs to sliders', 'Pads to clips'],
  Media: ['Your video and pictures', 'Second media layer', 'Watch a folder', 'Matte and key', 'Lottie', 'Web page', 'Clip opacity'],
  Auto: ['Scene changes', 'Row changes', 'Change on the bar', 'Motion Council', 'Beat loops'],
  Timeline: ['Scenes on the waveform', 'Snap to the beat', 'Render video', 'Send to Fabula'],
  Screens: ['Second display', 'Full screen display', 'LED wall and signage', 'Full screen here', 'Hide the controls'],
  Show: ['Save show', 'Open show', 'Cloud shows', 'Work together and history', 'Record with everything on screen', '30 or 60 frames a second', 'Speed meter', 'Ease the load', 'Graphics chip options'],
} as const;
export type Tool = keyof typeof TOOLS;
