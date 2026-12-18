# Plan de test

Ce plan décrit comment Bomberman Arena est vérifié : niveaux de test, outils, critères de réussite, inventaire des
tests automatisés, scénarios joués à la main et résultats de la dernière campagne.

## 1. Objectifs et périmètre

| Dans le périmètre                                                                                    | Hors périmètre                              |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Moteur de jeu du serveur : déplacements, bombes, explosions, bonus, vies, mort subite, fin de partie | Montée en charge au-delà de quelques salons |
| Salons : entrée, sortie, état prêt, lancement, retour au salon après la partie                       | Rendu au pixel près (vérifié à l'œil)       |
| Protocole WebSocket : validation des messages, erreurs, robustesse réseau                            | macOS (aucun exécutable produit)            |
| Client : machine d'états, bus d'événements, rendu Canvas, clavier, réseau, mode Entraînement         | Ergonomie et équilibrage du jeu             |
| Livrables : image Docker du serveur, exécutable Windows du client                                    |                                             |

## 2. Stratégie

| Niveau                 | Outil                                 | Ce qui est vérifié                                                                                                                       | Exécution                                                    |
| ---------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Unitaire               | Vitest                                | une classe isolée : `GameEngine`, `BombManager`, `RoomManager`, `AppController`, `EventBus`... Le DOM du client est simulé par happy-dom | à chaque push (CI)                                           |
| Intégration WebSocket  | Vitest + `ws`                         | un vrai serveur sur un port libre (port 0) et de vrais clients WebSocket : parties complètes, diffusion, erreurs, coupures               | à chaque push (CI)                                           |
| Contrat client-serveur | Vitest                                | le client accepte les messages réellement produits par le serveur (PR #83, en revue)                                                     | à chaque push (CI)                                           |
| Bout en bout           | Electron piloté + serveur Docker      | le parcours d'un joueur dans la vraie application : menu, Entraînement, salon à deux fenêtres, partie, fin de partie                     | avant chaque PR qui touche le parcours, et avant une release |
| Livrables              | Docker, electron-builder              | l'image démarre et passe son healthcheck ; l'exécutable généré se lance et se connecte au serveur                                        | CI (image) et avant une release (exécutable)                 |
| Analyse statique       | TypeScript strict, ESLint, SonarCloud | typage, règles de code, bugs, vulnérabilités, duplication, couverture du nouveau code                                                    | à chaque push (CI)                                           |

Chaque correction de bug commence par un test qui reproduit le problème (non-régression), par exemple
`GameEngineLoop`, `GameEngineOverlap` et `GameEngineFlames`.

## 3. Environnements

| Environnement          | Système                            | Node.js               | Outils                                   |
| ---------------------- | ---------------------------------- | --------------------- | ---------------------------------------- |
| CI GitHub Actions      | Ubuntu (runner `ubuntu-latest`)    | 22 (fichier `.nvmrc`) | Docker Compose, SonarCloud               |
| Poste de développement | Windows 11                         | 24.21                 | Docker Desktop 29.8, Electron 44         |
| Release                | Windows et Ubuntu (runners GitHub) | 22                    | electron-builder (`.exe` NSIS, AppImage) |

## 4. Critères d'entrée et de sortie

**Entrée** : la branche part de `develop` à jour, `npm ci` puis `npm run build` passent (les tests importent le
paquet `shared` compilé).

**Sortie** (une PR n'est fusionnable que si tout est vrai) :

- `npm run lint -- --max-warnings 0` : aucune erreur ni warning ;
- `npm run build` : les trois paquets compilent ;
- `npm run test:coverage --workspace=server` et `--workspace=client` (comme la CI ; le script de la racine n'applique
  pas de seuil) : tous les tests passent et la couverture reste au-dessus des seuils, identiques pour le serveur et le
  client : **90 % des instructions, 80 % des branches, 90 % des fonctions, 90 % des lignes**
  (`server/vitest.config.ts`, `client/vitest.config.ts`) ;
- l'image Docker démarre et devient `healthy` ;
- Quality Gate SonarCloud au vert sur le nouveau code : notes A en fiabilité, sécurité et maintenabilité, couverture
  d'au moins 80 %, duplication d'au plus 3 %, tous les points sensibles de sécurité revus ;
- pour une release : scénarios manuels de la section 7 joués sans échec.

## 5. Lancer les tests

```bash
npm ci
npm run build                              # compile shared, dont dépendent les tests
npm test                                   # tous les tests, sans seuil de couverture
npm run test:coverage --workspace=server   # serveur, avec seuils de couverture
npm run test:coverage --workspace=client   # client, avec seuils de couverture
npx vitest run test/RoomManager.test.ts    # un seul fichier, depuis server/ ou client/
```

Le rapport HTML de couverture est écrit dans `server/coverage/` et `client/coverage/`. Les tests d'intégration attendent
de vraies explosions (3 s de mèche) : leur délai maximal est de 15 s.

## 6. Tests automatisés

État au 18/12/2026, avec les PR #66, #67 et #68 intégrées : **36 fichiers, 367 tests, tous au vert.**

### Serveur : 22 fichiers, 210 tests

| Fichier                   | Tests | Ce qui est vérifié                                                                                                                           |
| ------------------------- | ----: | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `BombManager`             |    12 | pose (une bombe par case, stock et recharge), murs et bonus détruits par le souffle, élimination, points attribués                           |
| `GameEngine`              |    16 | état initial, apparition des joueurs, mort subite en spirale, fin de partie (victoire, match nul, classement), réinitialisation, déconnexion |
| `GameEngineActions`       |    25 | déplacements et collisions, vitesse, pose de bombe, explosion, éliminations, actions simultanées de plusieurs joueurs                        |
| `GameEngineFlames`        |     4 | une flamme ne retire qu'une vie, même sur plusieurs ticks (non-régression)                                                                   |
| `GameEngineLoop`          |     4 | 20 ticks par seconde, démarrage idempotent, arrêt propre (non-régression)                                                                    |
| `GameEngineOverlap`       |     5 | un joueur vivant bloque sa case, pas de permutation dans un même tick (non-régression)                                                       |
| `GameEngineQueue`         |     4 | file d'actions bornée par joueur et au total                                                                                                 |
| `PlayerDamage`            |     6 | dégâts d'explosion, invulnérabilité, élimination                                                                                             |
| `PowerUpManager`          |     9 | effet des cinq bonus, un seul joueur ramasse un bonus disputé                                                                                |
| `MapGenerator`            |     3 | dimensions de la grille, bordures indestructibles, coins de départ dégagés                                                                   |
| `RoomManager`             |    31 | salons : entrée, salon plein, partie en cours, prêt, lancement à 2 joueurs, limite de salons, délai de grâce, retour au salon                |
| `RoomManagerIds`          |     1 | un identifiant de salon déjà pris est tiré de nouveau                                                                                        |
| `ClientMessageParser`     |    42 | validation de chaque message client : enveloppe, types, bornes, nettoyage des pseudos                                                        |
| `TokenBucket`             |     4 | limiteur de débit (rafale, recharge)                                                                                                         |
| `PortResolver`            |     4 | bascule sur le port suivant quand le port est occupé                                                                                         |
| `SocketManager`           |    13 | WELCOME, JOIN, partie complète, PING, déconnexion en salon et en partie, JSON mal formé, CREATE_ROOM et LIST_ROOMS                           |
| `SocketManagerResilience` |     5 | UTF-8 invalide, message trop gros, heartbeat, quota de messages, LEAVE toujours accepté                                                      |
| `ProtocolIntegration`     |     7 | deux clients réels : diffusion des déplacements et des bombes, forfait, erreurs du protocole                                                 |
| `FullGameIntegration`     |     2 | partie complète jusqu'à la victoire, et match nul                                                                                            |
| `MetricsIntegration`      |     4 | compteurs alimentés par le moteur, les salons et le réseau                                                                                   |
| `ServerMetrics`           |     5 | compteurs de métriques                                                                                                                       |
| `Churn`                   |     4 | analyse du code modifié (outil de métriques)                                                                                                 |

### Client : 14 fichiers, 157 tests

| Fichier                 | Tests | Ce qui est vérifié                                                                                      |
| ----------------------- | ----: | ------------------------------------------------------------------------------------------------------- |
| `appController`         |    27 | machine d'états du joueur : menu, connexion, salon, partie, résultats, Entraînement, délai de JOIN      |
| `eventBus`              |     6 | abonnement, désabonnement, émission typée                                                               |
| `socketManager`         |    17 | couche réseau : connexion, envoi, réception, messages hors salon ignorés                                |
| `socketManagerFallback` |     2 | essaie les adresses candidates l'une après l'autre, reste hors ligne si toutes échouent                 |
| `serverMessage`         |    20 | validation de chaque message reçu du serveur                                                            |
| `serverUrl`             |    14 | choix de l'adresse du serveur, `?server=` limité aux hôtes locaux                                       |
| `mockServer`            |     9 | serveur simulé du mode Entraînement : déplacements, murs, bombes, arrêt et relance                      |
| `gameRenderer`          |     9 | rendu Canvas : taille de la grille, murs, joueurs et noms, bombes, explosions, bonus                    |
| `hudManager`            |    12 | HUD : chronomètre, score, vies, bombes, synchronisation sur l'état reçu                                 |
| `gameOverManager`       |    17 | écran de fin de partie : victoire, défaite, match nul, boutons « Rejouer » et « Menu principal », Échap |
| `inputManager`          |     7 | traduction du clavier en intentions (flèches, ZQSD/WASD, Espace)                                        |
| `directions`            |     6 | choix d'une direction quand plusieurs touches sont enfoncées                                            |
| `indexHtmlAndLobby`     |     9 | structure de la page et événements du salon                                                             |
| `dom`                   |     2 | accès typé aux éléments de la page                                                                      |

### Couverture mesurée

| Paquet  | Instructions | Branches | Fonctions |  Lignes |
| ------- | -----------: | -------: | --------: | ------: |
| Serveur |      97,84 % |  93,00 % |   97,57 % | 98,16 % |
| Client  |      97,68 % |  89,18 % |     100 % | 99,27 % |

Exclus de la couverture : les points d'entrée `server/src/index.ts` et `client/src/main.ts`, qui ne font qu'assembler
des composants testés séparément.

## 7. Scénarios manuels et de bout en bout

Campagne du 18/12/2026 sur Windows 11, sur `develop` avec les PR #66, #67 et #68 intégrées. Les parcours dans
l'application sont joués par un script qui pilote Electron (clics, touches, captures, erreurs de la console).

| ID  | Scénario             | Étapes                                                                         | Résultat attendu                                                                | Résultat |
| --- | -------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | -------- |
| M1  | Serveur en conteneur | `docker compose up -d --build --wait`                                          | conteneur `healthy`, processus lancé par l'utilisateur `node`, port 3000 ouvert | OK       |
| M2  | Connexion au serveur | lancer le client                                                               | statut « Serveur en ligne » sur le menu                                         | OK       |
| M3  | Mode Entraînement    | menu > Entraînement, flèche droite, Espace                                     | la grille s'affiche, le joueur bouge, la bombe explose au bout de 3 s           | OK       |
| M4  | Salon à deux joueurs | deux fenêtres, pseudos Alice et Bob, Rejoindre                                 | chacun voit les deux joueurs dans le salon                                      | OK       |
| M5  | Lancement de partie  | les deux joueurs cliquent sur Prêt                                             | la partie démarre dans les deux fenêtres                                        | OK       |
| M6  | Partie en ligne      | Alice se déplace et pose une bombe                                             | l'action s'affiche dans les deux fenêtres                                       | OK       |
| M7  | Victoire par forfait | Bob quitte la partie                                                           | Alice voit « VICTOIRE ! »                                                       | OK       |
| M8  | Aucune erreur        | console des fenêtres pendant M2 à M7                                           | aucune erreur JavaScript ni refus de la CSP                                     | OK       |
| M9  | Exécutable Windows   | `npm run dist --workspace=client`, lancer `Bomberman Arena.exe`                | l'application se connecte au serveur et l'Entraînement s'affiche                | OK       |
| M10 | Garde de navigation  | tenter d'ouvrir un fichier local, un site distant et une fenêtre `window.open` | les trois sont bloqués, le rechargement reste possible                          | OK       |
| M11 | Mode développement   | `npm run dev`                                                                  | serveur sur 3000, Vite sur 5173, fenêtre Electron ouverte                       | OK       |

La victoire par élimination (explosion) et le match nul sont couverts par `FullGameIntegration`.

## 8. Robustesse et sécurité

| Risque                                         | Protection                                                                                                                              | Test                                         |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Message malformé ou de type inconnu            | validation de chaque champ, réponse `ERROR INVALID_MESSAGE` sans couper la connexion                                                    | `ClientMessageParser`, `ProtocolIntegration` |
| Message géant                                  | limite de 4096 octets, fermeture 1009                                                                                                   | `SocketManagerResilience`                    |
| Texte en UTF-8 invalide                        | fermeture 1007, le serveur continue                                                                                                     | `SocketManagerResilience`                    |
| Client fantôme (réseau coupé)                  | heartbeat toutes les 30 s, fermeture sans réponse                                                                                       | `SocketManagerResilience`                    |
| Inondation de messages de salon                | quota par connexion (rafale de 10, puis 2 par seconde), LEAVE toujours accepté                                                          | `SocketManagerResilience`, `TokenBucket`     |
| Inondation d'actions de jeu                    | file bornée à 8 actions par joueur et 256 au total                                                                                      | `GameEngineQueue`                            |
| Création massive de salons                     | 20 salons au plus ; un salon supprimé dès qu'il se vide ; un salon créé mais jamais rejoint libéré après 30 s si la limite est atteinte | `RoomManager`                                |
| Pseudo piégé (balises, caractères de contrôle) | nettoyage puis limite de 16 caractères                                                                                                  | `ClientMessageParser`                        |
| Message serveur inattendu côté client          | validation avant tout traitement                                                                                                        | `serverMessage`                              |
| Adresse de serveur imposée par l'URL           | `?server=` limité aux hôtes locaux                                                                                                      | `serverUrl`                                  |
| Navigation hors de l'application               | navigation et `window.open` bloqués, CSP qui n'autorise que les scripts de l'application                                                | M10                                          |
| Conteneur compromis                            | image multi-étapes, utilisateur non root                                                                                                | M1                                           |

## 9. Traçabilité des exigences

| Exigence du sujet                                           | Vérification                                                                             |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Serveur autoritaire : le client n'envoie que des intentions | `GameEngineActions`, `ProtocolIntegration`, `ClientMessageParser`                        |
| Salon de 2 à 4 joueurs                                      | `RoomManager` (lancement à 2 joueurs prêts, salon plein), M4, M5                         |
| Bombes, explosions, murs destructibles                      | `BombManager`, `GameEngineFlames`, `PlayerDamage`, M3                                    |
| Bonus                                                       | `PowerUpManager`, `GameEngineActions`                                                    |
| Fin de partie et scores                                     | `FullGameIntegration`, `gameOverManager`, M7                                             |
| Client découplé (bus d'événements, réseau isolé du rendu)   | `eventBus`, `appController`, `socketManager`                                             |
| Mode hors ligne simulé                                      | `mockServer`, M3                                                                         |
| Rendu Canvas et clavier                                     | `gameRenderer`, `inputManager`, `directions`, M3, M6                                     |
| Protocole JSON documenté et validé                          | [`websocket-protocol.md`](websocket-protocol.md), `ClientMessageParser`, `serverMessage` |
| Serveur conteneurisé                                        | job CI « Image Docker du serveur », M1                                                   |
| Exécutable du client                                        | workflow `release.yml`, M9                                                               |

## 10. Anomalies connues

| Issue | Description                                                            | État au 18/12/2026         |
| ----- | ---------------------------------------------------------------------- | -------------------------- |
| #50   | collision : le personnage traverse partiellement certains murs         | ouverte                    |
| #76   | les bonus traversés à une vitesse supérieure à 1 ne sont pas ramassés  | correctif proposé (PR #78) |
| #77   | la mort subite pose un bloc sur une bombe ou un bonus sans les retirer | correctif proposé (PR #79) |

Une anomalie trouvée pendant une campagne fait l'objet d'une issue `[Bug]`, puis d'une branche `fix/...` dont le premier
commit ajoute le test qui la reproduit.
