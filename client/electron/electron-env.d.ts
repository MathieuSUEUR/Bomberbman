/// <reference types="vite-plugin-electron/electron-env" />

declare namespace NodeJS {
  interface ProcessEnv {
    /** Racine de l'application packagée (contient dist/ et dist-electron/). */
    APP_ROOT: string
  }
}
