import type {
  BombExplodedPayload,
  Direction,
  ErrorPayload,
  GameOverPayload,
  GameState,
  LobbyStatePayload,
} from '@bomberman/shared';

/** Intention du joueur traduite par l'InputManager à partir du clavier. */
export type UserAction =
  | { type: 'MOVE_START'; direction: Direction }
  | { type: 'MOVE_END'; direction: Direction }
  | { type: 'PLACE_BOMB' };

/**
 * Contrat de tous les événements qui circulent sur le bus du client : nom de l'événement
 * et type de son contenu. `void` signifie « sans contenu ».
 *
 * Le bus est le seul lien entre les couches : la vue et le contrôleur ne connaissent ni le
 * WebSocket ni le mock, et la couche réseau ne touche jamais au DOM.
 */
export interface ClientEvents {
  // Réseau (ou mock) vers l'application
  SERVER_STATUS: { connected: boolean };
  WELCOME: { playerId: string };
  LOBBY_STATE: LobbyStatePayload;
  GAME_START: { initialState: GameState; roomId?: string };
  GAME_STATE_UPDATE: GameState;
  BOMB_EXPLODED: BombExplodedPayload;
  PLAYER_ELIMINATED: { playerId: string; killedBy?: string };
  GAME_OVER: GameOverPayload;
  SERVER_ERROR: ErrorPayload;

  // Application vers le réseau
  JOIN_LOBBY: { name: string; roomId?: string };
  SET_READY: { isReady: boolean };
  LEAVE_ROOM: void;
  USER_ACTION: UserAction;

  // Application vers le serveur simulé (mode Entraînement hors ligne)
  START_TRAINING: void;
  STOP_TRAINING: void;

  // Application vers le HUD
  HUD_UPDATE_SCORE: { score?: number; delta?: number };
  HUD_UPDATE_LIVES: { lives?: number; maxLives?: number; delta?: number };
  HUD_UPDATE_BOMBS: { available?: number; max?: number; delta?: number };
  HUD_TIMER_START: void;
  HUD_TIMER_STOP: void;
  HUD_TIMER_RESET: { seconds: number };
}
