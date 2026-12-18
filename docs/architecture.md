# Architecture

Bomberman Arena est un jeu multijoueur temps réel en architecture client-serveur stricte :

- le **serveur** (Node.js, TypeScript) fait autorité : il exécute toutes les règles du jeu ;
- le **client** (Electron, TypeScript, Canvas 2D) affiche l'état reçu et transmet les intentions du joueur ;
- les deux communiquent uniquement par **WebSocket**, en JSON (voir le [protocole](websocket-protocol.md)) ;
- le paquet **shared** contient le contrat commun : types des messages, de l'état de jeu, et constantes.

## Vue d'ensemble

```mermaid
flowchart LR
    subgraph Client["Client Electron (client/)"]
        direction TB
        Vues["Vues<br/>menu, salon, Canvas, HUD"]
        Ctrl["AppController"]
        Bus(("EventBus<br/>typé"))
        Input["InputManager<br/>clavier"]
        Net["SocketManager<br/>réseau"]
        Mock["MockServer<br/>entraînement hors ligne"]
        Vues <--> Bus
        Ctrl <--> Bus
        Input --> Bus
        Bus <--> Net
        Bus <--> Mock
    end

    subgraph Serveur["Serveur Node.js (server/)"]
        direction TB
        SM["SocketManager<br/>connexions, validation, quotas"]
        RM["RoomManager<br/>salons"]
        Room["Room<br/>salon et diffusion"]
        GE["GameEngine<br/>boucle à 20 ticks/s"]
        Regles["Règles<br/>bombes, dégâts, bonus"]
        SM --> RM --> Room --> GE --> Regles
    end

    Shared[["shared/<br/>types et constantes"]]

    Net <-->|"WebSocket JSON"| SM
    Client -. importe les types .-> Shared
    Serveur -. importe types et constantes .-> Shared
```

## Principes

1. **Le serveur fait autorité.** Le client n'envoie que des intentions (`JOIN`, `READY`, `ACTION`...). Déplacements,
   collisions, explosions, scores et fin de partie sont calculés par le serveur, qui diffuse l'état officiel à chaque tick.
   Un client modifié ne peut donc pas tricher.
2. **Un contrat unique.** Les messages et l'état de jeu sont typés dans `shared/`. Client et serveur compilent contre ces
   types : un changement de format incompatible casse la compilation, pas la partie.
3. **Aucune confiance aux frontières.** Chaque message entrant est validé à l'exécution, dans les deux sens
   (`ClientMessageParser` côté serveur, `serverMessage.ts` côté client), sans assertion de type.
4. **Le réseau est isolé du rendu.** Dans le client, seul `SocketManager` connaît le WebSocket. Les vues ne connaissent
   que le bus d'événements : elles affichent de la même façon un état venu du serveur ou du serveur simulé.
5. **Le client n'importe jamais de code serveur.** Il n'utilise de `shared/` que des types et des constantes de configuration.

## Monorepo

Le dépôt est un monorepo npm (`workspaces`) à trois paquets :

| Paquet                         | Rôle                                                  | Dépend de      |
| ------------------------------ | ----------------------------------------------------- | -------------- |
| `shared` (`@bomberman/shared`) | types du protocole et de l'état, configuration du jeu | rien           |
| `server`                       | serveur de jeu WebSocket                              | `shared`, `ws` |
| `client`                       | application de bureau Electron                        | `shared`       |

`shared` est compilé en premier (`shared/dist`) : les scripts `prebuild` et `pretest` de `server` et `client` s'en chargent.

## Serveur

### Modules

| Module                                                                           | Responsabilité                                                                        |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [`index.ts`](../server/src/index.ts)                                             | point d'entrée : choix du port, démarrage, arrêt propre sur `SIGTERM`/`SIGINT`        |
| [`network/SocketManager.ts`](../server/src/network/SocketManager.ts)             | connexions WebSocket, validation, quotas, battement de cœur, aiguillage des messages  |
| [`network/ClientMessageParser.ts`](../server/src/network/ClientMessageParser.ts) | validation et reconstruction de chaque message client                                 |
| [`network/TokenBucket.ts`](../server/src/network/TokenBucket.ts)                 | quota de messages de salon par connexion (seau à jetons)                              |
| [`network/RoomManager.ts`](../server/src/network/RoomManager.ts)                 | création, recherche et suppression des salons (20 au plus)                            |
| [`network/Room.ts`](../server/src/network/Room.ts)                               | un salon : joueurs, état « prêt », démarrage, diffusion des événements du moteur      |
| [`network/PortResolver.ts`](../server/src/network/PortResolver.ts)               | recherche d'un port libre si le port demandé est occupé                               |
| [`engine/GameEngine.ts`](../server/src/engine/GameEngine.ts)                     | boucle de jeu d'une partie : file d'actions, déplacements, mort subite, fin de partie |
| [`rules/BombManager.ts`](../server/src/rules/BombManager.ts)                     | bombes, explosions en croix, réactions en chaîne, murs détruits                       |
| [`rules/PlayerDamage.ts`](../server/src/rules/PlayerDamage.ts)                   | dégâts, invulnérabilité temporaire, élimination                                       |
| [`rules/PowerUpManager.ts`](../server/src/rules/PowerUpManager.ts)               | apparition et effet des bonus                                                         |
| [`map/MapGenerator.ts`](../server/src/map/MapGenerator.ts)                       | génération du plateau 15 × 13 avec coins de départ dégagés                            |
| [`metrics/ServerMetrics.ts`](../server/src/metrics/ServerMetrics.ts)             | compteurs d'observabilité (connexions, messages, parties, erreurs)                    |

### Salons et parties

- Chaque `Room` possède son propre `GameEngine` : plusieurs parties tournent en parallèle sans se gêner.
  Le salon principal `default` est permanent ; les autres sont supprimés dès qu'ils se vident. Un salon créé par
  `CREATE_ROOM` mais jamais rejoint n'est libéré qu'au besoin : quand la limite de 20 salons est atteinte et qu'il a
  plus de 30 s.
- Le moteur émet des événements (`tick`, `bombExploded`, `playerEliminated`, `gameOver`) que la `Room` diffuse
  à ses joueurs. Le moteur ne connaît ni le réseau ni les salons.
- Après une partie, la `Room` remet les joueurs « pas prêts » : le même salon peut enchaîner les parties.

```mermaid
stateDiagram-v2
    [*] --> WAITING: salon créé
    WAITING --> IN_PROGRESS: 2 à 4 joueurs, tous prêts
    IN_PROGRESS --> FINISHED: un seul survivant, ou aucun
    FINISHED --> IN_PROGRESS: tous prêts à nouveau (le plateau est régénéré)
```

### Boucle de jeu

À chaque tick (20 par seconde), le moteur :

1. traite la file d'actions (bornée à 8 actions par joueur et 256 au total). Un déplacement avance le joueur d'une
   case par point de vitesse, puis impose un délai avant le suivant : 0,2 s au départ, moins avec les bonus de vitesse ;
2. fait ramasser les bonus ;
3. fait exploser les bombes arrivées à échéance (60 ticks, soit 3 s), propage les flammes et applique les dégâts ;
4. après 2 minutes de jeu, déclenche la mort subite : un bloc indestructible tombe toutes les 0,5 s, en spirale
   vers le centre ;
5. termine la partie s'il reste un survivant (victoire) ou aucun (match nul), puis diffuse le nouvel état.

Les valeurs de réglage sont centralisées dans `DEFAULT_GAME_CONFIG` ([`shared/src/types/game.ts`](../shared/src/types/game.ts)).

## Client

### Couches

```mermaid
flowchart TB
    subgraph Entrees["Entrées"]
        Clavier["InputManager"]
        Clics["Boutons des vues"]
    end
    subgraph Controleur["Contrôleur"]
        App["AppController<br/>parcours du joueur"]
    end
    Bus(("EventBus&lt;ClientEvents&gt;"))
    subgraph Sources["Sources d'état de jeu"]
        Socket["SocketManager<br/>+ serverMessage (validation)"]
        Simu["MockServer"]
    end
    subgraph Vues["Vues"]
        Menu["MenuView"]
        Salon["LobbyView"]
        Ecrans["ScreenManager"]
        Rendu["GameRenderer<br/>Canvas 2D"]
        Hud["HudManager"]
        Fin["GameOverManager"]
    end

    Clavier -->|USER_ACTION| Bus
    Clics --> App
    App -->|JOIN_LOBBY, SET_READY, LEAVE_ROOM,<br/>START_TRAINING, STOP_TRAINING| Bus
    Bus -->|intentions| Socket
    Bus -->|intentions| Simu
    Socket -->|LOBBY_STATE, GAME_START,<br/>GAME_STATE_UPDATE, GAME_OVER, SERVER_ERROR| Bus
    Simu -->|GAME_STATE_UPDATE| Bus
    Bus --> App
    Bus --> Rendu
    Bus --> Hud
    App --> Menu
    App --> Salon
    App --> Ecrans
    App --> Fin
```

### Modules

| Module                                                                     | Responsabilité                                                                            |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [`main.ts`](../client/src/main.ts)                                         | point d'assemblage : crée chaque couche et les relie au bus, sans logique propre          |
| [`core/EventBus.ts`](../client/src/core/EventBus.ts)                       | bus générique typé : nom d'événement et contenu vérifiés à la compilation                 |
| [`core/events.ts`](../client/src/core/events.ts)                           | catalogue `ClientEvents` de tous les événements du client                                 |
| [`core/InputManager.ts`](../client/src/core/InputManager.ts)               | clavier lu par position physique (flèches, ZQSD ou WASD, Espace)                          |
| [`network/SocketManager.ts`](../client/src/network/SocketManager.ts)       | seul module qui touche au WebSocket ; essaie plusieurs ports si besoin                    |
| [`network/serverMessage.ts`](../client/src/network/serverMessage.ts)       | validation de chaque message reçu                                                         |
| [`network/serverUrl.ts`](../client/src/network/serverUrl.ts)               | construction des URL du serveur à essayer                                                 |
| [`controller/AppController.ts`](../client/src/controller/AppController.ts) | parcours du joueur ; ne connaît que le bus et les vues                                    |
| [`view/`](../client/src/view)                                              | `MenuView`, `LobbyView`, `ScreenManager`, `GameRenderer`, `HudManager`, `GameOverManager` |
| [`mock/MockServer.ts`](../client/src/mock/MockServer.ts)                   | serveur simulé du mode Entraînement, au format du protocole                               |
| [`electron/main.ts`](../client/electron/main.ts)                           | processus principal Electron : fenêtre isolée et navigation bloquée                       |

### Bus d'événements

Le bus est typé par la carte `ClientEvents` : émettre un événement inconnu, ou avec un contenu mal formé, ne compile pas.

| Famille                         | Événements                                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Réseau vers application         | `SERVER_STATUS`, `WELCOME`, `LOBBY_STATE`, `GAME_START`, `GAME_STATE_UPDATE`, `BOMB_EXPLODED`, `PLAYER_ELIMINATED`, `GAME_OVER`, `SERVER_ERROR` |
| Application vers réseau         | `JOIN_LOBBY`, `SET_READY`, `LEAVE_ROOM`, `USER_ACTION`                                                                                          |
| Application vers serveur simulé | `START_TRAINING`, `STOP_TRAINING`                                                                                                               |
| HUD                             | `HUD_UPDATE_SCORE`, `HUD_UPDATE_LIVES`, `HUD_UPDATE_BOMBS`, `HUD_TIMER_START`, `HUD_TIMER_STOP`, `HUD_TIMER_RESET`                              |

### Parcours du joueur

`AppController` est une petite machine à états. Une réponse du serveur n'est prise en compte qu'à l'étape où elle a
du sens : un `GAME_START` reçu hors du salon, par exemple, est ignoré.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> menu
    menu --> joining: Rejoindre
    joining --> lobby: LOBBY_STATE
    joining --> menu: échec
    lobby --> online_game: GAME_START
    online_game --> online_results: GAME_OVER
    online_results --> lobby: Rejouer
    lobby --> menu: Retour
    online_game --> menu: Quitter
    online_results --> menu: Menu principal
    menu --> training: Entraînement
    training --> menu: Quitter
    state "online-game" as online_game
    state "online-results" as online_results
```

| Transition                                                         | Précision                                                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `menu` vers `joining`                                              | bouton « Rejoindre », seulement si le serveur est en ligne et le code de salon valide            |
| `joining` vers `menu`                                              | réponse `ERROR`, ou 5 s sans réponse : le client envoie alors `LEAVE` pour ne pas rester inscrit |
| retour au `menu` depuis `lobby`, `online-game` ou `online-results` | le client envoie `LEAVE`                                                                         |
| coupure du serveur pendant une étape en ligne                      | retour au `menu` avec le message « Connexion au serveur perdue. »                                |

### Mode Entraînement

`MockServer` simule un serveur hors ligne : plateau déterministe, déplacements, bombes, explosions et murs
destructibles. Il publie des `GameState` au même format que le vrai serveur, sur le même bus : le rendu n'a qu'un seul
chemin, et l'interface se teste sans réseau. Le joueur y est invulnérable.

### Sécurité du client

- **Electron** :
  - pas de preload, la page n'a accès à aucune API Node ou Electron ;
  - fenêtre isolée (`contextIsolation`, `sandbox`, sans `nodeIntegration`) ;
  - Content-Security-Policy qui n'autorise que les scripts de l'application ;
  - toute navigation et toute nouvelle fenêtre sont bloquées, seul le rechargement de la page est permis.
- **Interface** : les pseudos sont insérés avec `textContent`, jamais `innerHTML`, ce qui exclut l'injection de HTML.
- **Réseau** : les messages du serveur sont validés avant d'atteindre les vues, et l'URL passée par `?server=` est
  restreinte aux hôtes locaux ou à l'hôte de la page.

## D'une touche à l'écran

```mermaid
sequenceDiagram
    participant K as InputManager
    participant B as EventBus
    participant N as SocketManager
    participant S as Serveur
    participant R as GameRenderer

    K->>B: USER_ACTION { MOVE_START, RIGHT }
    B->>N: USER_ACTION
    loop toutes les 50 ms tant que la touche est enfoncée
        N->>S: ACTION { MOVE_RIGHT }
    end
    S->>S: tick : validation, déplacement, collisions
    S-->>N: GAME_STATE
    N->>N: validation du message
    N->>B: GAME_STATE_UPDATE
    B->>R: GAME_STATE_UPDATE
    R->>R: dessin du plateau sur le Canvas
```

## Choix techniques

| Choix                             | Raison                                                        | Alternative écartée                                               |
| --------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------- |
| Serveur autoritaire à ticks fixes | état identique pour tous, triche impossible côté client       | simulation côté client : désynchronisations et triche             |
| WebSocket natif (`ws`)            | léger, bidirectionnel, sans couche propriétaire               | Socket.IO : protocole et dépendances en plus, inutiles ici        |
| Bus d'événements typé             | réseau, mock et vues interchangeables et testables séparément | appels directs entre modules : couplage fort, mock impossible     |
| Canvas 2D                         | suffisant pour une grille de 15 × 13 cases, aucune dépendance | moteur de rendu (PixiJS...) : poids et complexité inutiles        |
| Validation par fonctions de garde | aucune dépendance, contrôle fin des messages                  | bibliothèque de schémas : dépendance de plus pour peu de messages |
| Monorepo npm workspaces           | un seul `npm ci`, types partagés sans publication             | dépôts séparés : contrat dupliqué et versions à synchroniser      |
