/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL WebSocket du serveur imposée au build (sinon : balayage des ports 3000 à 3009). */
  readonly VITE_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
