import { defineConfig } from 'vite'
import electron from 'vite-plugin-electron/simple'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    electron({
      main: {
        // Shortcut of `build.lib.entry`.
        entry: 'electron/main.ts',
      },
      // Pas de preload : la page n'a besoin d'aucune API Electron (voir electron/main.ts).
      // Le plugin renderer est désactivé en test pour ne pas déclencher de build Electron.
      // https://github.com/electron-vite/vite-plugin-electron-renderer/issues/78#issuecomment-2053600808
      renderer: process.env.NODE_ENV === 'test' ? undefined : {},
    }),
  ],
})
