import { defineConfig } from 'vite';

// Tauri expects a fixed dev port and ignores src-tauri changes.
export default defineConfig({
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
    watch: { ignored: ['**/src-tauri/**'] },
  },
  preview: { port: 4173, strictPort: true },
  build: { target: 'es2022', outDir: 'dist' },
});
