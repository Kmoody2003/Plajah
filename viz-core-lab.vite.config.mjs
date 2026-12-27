// Visualizer core lab: cost of every look, stacked layers, gallery previews, the calm series.
//   npx vite --config viz-core-lab.vite.config.mjs  ->  node labs/viz-core/bench.mjs
// Vite lists public/ once at start: restart after adding stills.
import base from './stage-bus-lab.vite.config.mjs';
export default {
  ...base, cacheDir: 'node_modules/.vite-viz-core-lab',
  resolve: { ...base.resolve, dedupe: ['react', 'react-dom', 'three'] },
  optimizeDeps: { entries: ['labs/viz-core/*.html'], include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'three'] },
  server: { ...base.server, port: 3246 },
};
