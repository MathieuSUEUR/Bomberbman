# Protocole WebSocket

Ce document décrit les messages échangés entre le client Electron et le serveur de jeu.
La source de vérité est le code : [`shared/src/types/protocol.ts`](../shared/src/types/protocol.ts) pour les messages,
[`shared/src/types/game.ts`](../shared/src/types/game.ts) pour l'état de jeu. Le client et le serveur importent ces mêmes
types : un changement de format qui casse l'un des deux ne compile plus.

## Transport

- **Connexion** : WebSocket sur `ws://<hôte>:3000` (port configurable, voir le [README](../README.md#configuration)).
- **Format** : chaque message est un texte JSON de la forme `{ "type": "...", "payload": { ... } }`.
  Le `payload` est absent ou facultatif pour les messages qui n'ont rien à transporter.
- **Serveur autoritaire** : le client envoie des intentions (rejoindre, se déclarer prêt, bouger, poser une bombe).
  Le serveur décide de tout et renvoie l'état officiel. Le client n'applique jamais une règle du jeu lui-même.

## Limites et robustesse

| Règle                        | Valeur                                                   | Effet si elle n'est pas respectée                                        |
| ---------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------ |
| Taille maximale d'un message | 4 096 octets (`MAX_CLIENT_MESSAGE_BYTES`)                | connexion fermée avec le code 1009                                       |
| Encodage                     | texte UTF-8 valide                                       | connexion fermée avec le code 1007                                       |
| Message JSON                 | objet `{ type, payload }` valide                         | `ERROR` de code `INVALID_JSON` ou `INVALID_MESSAGE`, connexion conservée |
| Quota de messages de salon   | 10 d'affilée, puis 2 par seconde, par connexion          | `ERROR` de code `RATE_LIMITED`, message ignoré                           |
| File d'actions de jeu        | 8 actions en attente par joueur, 256 au total par partie | action ignorée                                                           |
| Battement de cœur            | ping WebSocket toutes les 30 s                           | une connexion qui ne répond pas au ping précédent est fermée             |

- Le quota concerne `JOIN`, `READY`, `LIST_ROOMS` et `CREATE_ROOM`. `LEAVE` n'est jamais limité : un départ refusé
  laisserait dans le salon un joueur fantôme, jamais prêt, qui empêcherait les autres de lancer la partie.
  `PING` ne coûte qu'une réponse et `ACTION` est déjà bornée par la file du moteur.
- Le battement de cœur utilise les trames ping/pong du protocole WebSocket, gérées automatiquement par les clients.
  Il ne faut pas le confondre avec le message applicatif `PING`.
- Chaque message reçu est validé puis **reconstruit champ par champ** (`ClientMessageParser`) : un champ inattendu
  n'atteint jamais le moteur de jeu.
- Les pseudos et noms de salon sont nettoyés : espaces normalisés, caractères invisibles retirés (catégories Unicode
  `Cc` et `Cf`, dont les inversions bidirectionnelles). Un pseudo vide ou de plus de 16 caractères après nettoyage
  est refusé ; un nom de salon est limité à 24 caractères.
- Un identifiant de salon (`roomId`) suit le format `^[A-Za-z0-9_-]{1,16}$` (`ROOM_ID_PATTERN`).

## Messages du client vers le serveur

| Type          | Payload                                   | Réponse du serveur                                                   |
| ------------- | ----------------------------------------- | -------------------------------------------------------------------- |
| `JOIN`        | `{ name: string, roomId?: string }`       | `LOBBY_STATE` diffusé au salon, ou `ERROR`                           |
| `LEAVE`       | aucun                                     | `LOBBY_STATE` diffusé aux joueurs restants                           |
| `READY`       | `{ isReady?: boolean }` (vrai par défaut) | `LOBBY_STATE`, puis `GAME_START` si tout le monde est prêt           |
| `ACTION`      | `{ actionType: ActionType }`              | aucune directe : l'effet apparaît dans le prochain `GAME_STATE`      |
| `PING`        | `{ timestamp?: number }`                  | `PONG` avec le même `timestamp` (l'heure du serveur s'il est absent) |
| `LIST_ROOMS`  | aucun                                     | `ROOM_LIST`                                                          |
| `CREATE_ROOM` | `{ name?: string }`                       | `ROOM_CREATED`, ou `ERROR` de code `ROOM_LIMIT_REACHED`              |

### `JOIN` : rejoindre un salon

```json
{ "type": "JOIN", "payload": { "name": "Alice", "roomId": "ROOM-A1B2" } }
```

- Sans `roomId`, le joueur rejoint le salon principal permanent (`default`, « Salon Principal »).
- Un `roomId` inconnu crée le salon à la volée, dans la limite de 20 salons simultanés (`ROOM_LIMIT_REACHED` au-delà).
- Le salon accueille 4 joueurs au plus. Un salon plein ou dont la partie est en cours répond `JOIN_REFUSED`.
- Toutes les vérifications ont lieu avant de quitter le salon courant : un `JOIN` refusé ne fait perdre sa place à personne.
- Rejoindre le salon où l'on est déjà ne change rien, mais le serveur renvoie quand même le `LOBBY_STATE`.

### `LEAVE` : quitter le salon

```json
{ "type": "LEAVE" }
```

Le joueur libère sa place immédiatement. En pleine partie, il est éliminé, ce qui peut terminer la partie.
Un salon non permanent qui se vide est supprimé.

### `READY` : se déclarer prêt (ou ne plus l'être)

```json
{ "type": "READY", "payload": { "isReady": true } }
```

La partie démarre dès que le salon compte au moins 2 joueurs, tous prêts (champ `canStart` du `LOBBY_STATE`).

### `ACTION` : agir pendant la partie

```json
{ "type": "ACTION", "payload": { "actionType": "PLACE_BOMB" } }
```

`actionType` vaut `MOVE_UP`, `MOVE_DOWN`, `MOVE_LEFT`, `MOVE_RIGHT` ou `PLACE_BOMB` (`ACTION_TYPES`).
Une action envoyée hors salon ou hors partie en cours est ignorée. Le client envoie un déplacement par tick
(toutes les 50 ms) tant que la touche reste enfoncée ; le serveur applique la vitesse du joueur.

### `PING`, `LIST_ROOMS`, `CREATE_ROOM`

```json
{ "type": "PING", "payload": { "timestamp": 1734540000000 } }
{ "type": "LIST_ROOMS" }
{ "type": "CREATE_ROOM", "payload": { "name": "Salon du midi" } }
```

`CREATE_ROOM` tire un identifiant libre de la forme `ROOM-XXXX` mais n'y fait pas entrer le joueur :
il faut ensuite envoyer `JOIN` avec ce `roomId`. Un salon créé mais jamais rejoint reste réservé au moins 30 s ;
ensuite, il n'est libéré que si la limite de 20 salons est atteinte. Ces trois messages ne sont pas encore utilisés par
le client Electron.

## Messages du serveur vers le client

| Type                | Payload                                                                                    | Quand                                       |
| ------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `WELCOME`           | `{ playerId: string }`                                                                     | à la connexion                              |
| `LOBBY_STATE`       | `{ players: LobbyPlayer[], canStart: boolean, roomId?: string }`                           | à chaque changement du salon                |
| `GAME_START`        | `{ initialState: GameState, roomId?: string }`                                             | quand tous les joueurs sont prêts           |
| `GAME_STATE`        | `GameState`                                                                                | à chaque tick de la partie (20 par seconde) |
| `BOMB_EXPLODED`     | `{ bombId, ownerId, position, affectedCells: Position[] }`                                 | à chaque explosion                          |
| `PLAYER_ELIMINATED` | `{ playerId: string, killedBy?: string }`                                                  | à chaque élimination                        |
| `GAME_OVER`         | `{ winnerId: string \| null, winnerName?: string \| null, scores?: PlayerScoreSummary[] }` | à la fin de la partie                       |
| `ERROR`             | `{ message: string, code?: ErrorCode }`                                                    | requête refusée ou invalide                 |
| `PONG`              | `{ timestamp: number }`                                                                    | réponse à `PING`                            |
| `ROOM_LIST`         | `{ rooms: RoomSummary[] }`                                                                 | réponse à `LIST_ROOMS`                      |
| `ROOM_CREATED`      | `{ roomId: string, name: string }`                                                         | réponse à `CREATE_ROOM`                     |

Après un `GAME_OVER`, le serveur remet tous les joueurs « pas prêts » et diffuse un `LOBBY_STATE` :
le salon est prêt pour une nouvelle partie, et de nouveaux joueurs peuvent le rejoindre.

### Exemple de `LOBBY_STATE`

```json
{
  "type": "LOBBY_STATE",
  "payload": {
    "roomId": "default",
    "canStart": false,
    "players": [
      { "id": "3f1c...", "name": "Alice", "isReady": true },
      { "id": "9a7e...", "name": "Bob", "isReady": false }
    ]
  }
}
```

### Exemple de `GAME_STATE` (abrégé)

```json
{
  "type": "GAME_STATE",
  "payload": {
    "tick": 42,
    "status": "IN_PROGRESS",
    "grid": [
      [1, 1, 1],
      [1, 0, 2],
      [1, 0, 0]
    ],
    "players": {
      "3f1c...": {
        "id": "3f1c...",
        "name": "Alice",
        "position": { "x": 1, "y": 1 },
        "isAlive": true,
        "lives": 1,
        "score": 50,
        "maxBombs": 1,
        "bombStock": 0,
        "bombRange": 2,
        "speed": 1
      }
    },
    "bombs": [
      {
        "id": "b-7",
        "ownerId": "3f1c...",
        "position": { "x": 1, "y": 2 },
        "range": 2,
        "placedAtTick": 30,
        "explodeAtTick": 90
      }
    ],
    "explosions": [],
    "powerUps": [{ "id": "pu-3", "position": { "x": 2, "y": 2 }, "type": "EXTRA_RANGE" }]
  }
}
```

L'exemple omet quelques champs internes du joueur (`bombRechargeTicks`, `nextBombRechargeTick`, `nextMoveTick`,
`invulnerableUntilTick`). La définition complète est `PlayerState` dans [`shared/src/types/player.ts`](../shared/src/types/player.ts).

### Valeurs utiles

- `grid[y][x]` vaut `0` (case vide), `1` (mur indestructible) ou `2` (mur destructible) : enum `CellType`.
- `status` vaut `WAITING`, `STARTING`, `IN_PROGRESS` ou `FINISHED`.
- Types de bonus (`PowerUpType`) : `EXTRA_BOMB`, `EXTRA_RANGE`, `SPEED_UP`, `REDUCED_BOMB_DELAY`, `EXTRA_LIFE`.
- Points (`SCORE_VALUES`) : 50 par mur détruit, 200 par bonus ramassé, 500 par adversaire éliminé par une de ses
  bombes. Une élimination par sa propre bombe, par la mort subite ou par abandon ne rapporte rien.
- `PLAYER_ELIMINATED` prévoit un champ `killedBy`, que le serveur ne renseigne pas encore.

## Codes d'erreur

| Code                 | Signification                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `INVALID_JSON`       | le message n'est pas du JSON valide                                                        |
| `INVALID_MESSAGE`    | type inconnu ou payload non conforme (pseudo vide, `roomId` mal formé, action inconnue...) |
| `JOIN_REFUSED`       | salon complet ou partie en cours                                                           |
| `ROOM_LIMIT_REACHED` | nombre maximal de salons atteint sur le serveur                                            |
| `RATE_LIMITED`       | trop de messages de salon en peu de temps, message ignoré                                  |

Une erreur ne ferme jamais la connexion : seuls un message trop gros, un encodage invalide ou l'absence de réponse
au battement de cœur la ferment.

## Déroulé d'une partie

```mermaid
sequenceDiagram
    autonumber
    participant A as Client Alice
    participant S as Serveur
    participant B as Client Bob

    A->>S: connexion WebSocket
    S-->>A: WELCOME { playerId }
    A->>S: JOIN { name: "Alice" }
    S-->>A: LOBBY_STATE (Alice)
    B->>S: JOIN { name: "Bob" }
    S-->>A: LOBBY_STATE (Alice, Bob)
    S-->>B: LOBBY_STATE (Alice, Bob)
    A->>S: READY { isReady: true }
    B->>S: READY { isReady: true }
    S-->>A: GAME_START { initialState }
    S-->>B: GAME_START { initialState }
    loop 20 fois par seconde
        A->>S: ACTION { MOVE_RIGHT }
        S-->>A: GAME_STATE
        S-->>B: GAME_STATE
    end
    S-->>A: BOMB_EXPLODED, PLAYER_ELIMINATED
    S-->>B: BOMB_EXPLODED, PLAYER_ELIMINATED
    S-->>A: GAME_OVER { winnerId }
    S-->>B: GAME_OVER { winnerId }
    S-->>A: LOBBY_STATE (tout le monde « pas prêt »)
    S-->>B: LOBBY_STATE (tout le monde « pas prêt »)
```

## Côté client : validation des messages reçus

Le serveur fait autorité, mais le client ne lui fait pas confiance aveuglément : un serveur d'une autre version,
ou choisi avec le paramètre `?server=`, ne doit pas pouvoir faire planter l'interface.
[`client/src/network/serverMessage.ts`](../client/src/network/serverMessage.ts) vérifie chaque message reçu avant
qu'il n'atteigne les vues :

- Les messages simples (`WELCOME`, `ERROR`, `PLAYER_ELIMINATED`) sont reconstruits champ par champ.
- Les états riches (`LOBBY_STATE`, `GAME_STATE`, `GAME_OVER`) sont transmis tels quels, une fois vérifiés tous les
  champs que le client lit (grille, positions, compteurs du HUD).
- Un message invalide est ignoré avec un avertissement en console.
