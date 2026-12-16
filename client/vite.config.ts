import { defineConfig } from 'vite'
import electron from 'vite-plugin-electron/simple'

// https://vitejs.dev/config/
export default defineConfig({
  // Chemins relatifs : en production, Electron charge dist/index.html depuis le disque (file://)
  base: './',
  plugins: [
    electron({
      main: {
        // Shortcut of `build.lib.entry`.
        entry: 'electron/main.ts',
      },
      // Ni preload ni plugin renderer : la page, isolée dans un bac à sable, n'utilise
      // aucune API Node ou Electron (voir electron/main.ts).
    }),
  ],
})
