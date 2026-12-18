# Bomberman Arena

[![CI](https://github.com/MathieuSUEUR/Bomberbman/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/MathieuSUEUR/Bomberbman/actions/workflows/ci.yml)
[![Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=MathieuSUEUR_Bomberbman&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=MathieuSUEUR_Bomberbman)
[![Couverture](https://sonarcloud.io/api/project_badges/measure?project=MathieuSUEUR_Bomberbman&metric=coverage)](https://sonarcloud.io/summary/new_code?id=MathieuSUEUR_Bomberbman)

Jeu de bombes multijoueur en temps réel, de 2 à 4 joueurs, réalisé dans le cadre du **BUT 3 Informatique, Qualité de
Développement (UPJV)**.

- **Serveur** : Node.js et WebSocket (`ws`). Il fait autorité : il reçoit les intentions des joueurs, calcule la partie
  20 fois par seconde et diffuse l'état à tous.
- **Client** : application de bureau Electron, TypeScript et Canvas 2D.
- **Shared** : types et constantes du protocole JSON, partagés par les deux applications.

![Partie en cours](docs/images/partie-explosion.png)

## Fonctionnalités

- Salons de 2 à 4 joueurs : salon principal, ou salon privé rejoint avec un code. La partie démarre quand tous les
  joueurs sont prêts.
- Bombes avec réactions en chaîne, murs destructibles, cinq bonus (bombe en plus, portée, vitesse, recharge plus rapide,
  vie en plus).
- Scores (murs détruits, bonus ramassés, adversaires éliminés) et écran de fin de partie : victoire, défaite ou match nul.
- Mort subite après 2 minutes : des blocs tombent en spirale jusqu'à départager les joueurs.
- Mode **Entraînement** hors ligne, sur un serveur simulé dans le client.

| Menu                          | Salon                           | Fin de partie                                   |
| ----------------------------- | ------------------------------- | ----------------------------------------------- |
| ![Menu](docs/images/menu.png) | ![Salon](docs/images/salon.png) | ![Fin de partie](docs/images/fin-de-partie.png) |

## Prérequis

- [Node.js](https://nodejs.org/) 22.12 ou plus récent (version de la CI : `.nvmrc`), avec npm 10 ou plus récent.
- Git.
- Docker et Docker Compose v2, seulement pour lancer le serveur en conteneur.

## Démarrage rapide

```bash
git clone https://github.com/MathieuSUEUR/Bomberbman.git
cd Bomberbman
npm ci
npm run build
npm run dev
```

`npm run build` compile d'abord le paquet partagé `shared`, dont dépendent le serveur, le client et les tests.
`npm run dev` lance le serveur (port 3000) et le client Electron avec rechargement à chaud. Au premier lancement,
Electron télécharge son exécutable.

Pour jouer à deux sur le même poste, ouvrez une seconde fenêtre dans un autre terminal (Vite n'accepte qu'un serveur de
développement par projet, d'où le client compilé) :

```bash
npm run build --workspace=client
npx electron client
```

### Commandes

Toutes les commandes se lancent depuis la racine du dépôt.

| Commande                                   | Rôle                                                            |
| ------------------------------------------ | --------------------------------------------------------------- |
| `npm run dev`                              | serveur et client ensemble, avec rechargement à chaud           |
| `npm run dev:server`                       | serveur seul                                                    |
| `npm run dev:client`                       | client seul (Vite et Electron)                                  |
| `npm run build`                            | compile `shared`, puis `server` et `client`                     |
| `npm run lint`                             | analyse ESLint de tout le dépôt                                 |
| `npm run format` / `npm run format:check`  | formate le code avec Prettier / vérifie le formatage            |
| `npm test`                                 | tous les tests Vitest (après `npm run build`)                   |
| `npm run test:coverage --workspace=server` | tests du serveur avec seuils de couverture (idem avec `client`) |
| `npm run dist --workspace=client`          | installeur du client (voir [Packaging](#packaging-du-client))   |

## Commandes de jeu

| Touche                  | Action                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| Flèches, ou ZQSD / WASD | se déplacer (les lettres suivent la position physique des touches, quelle que soit la disposition du clavier) |
| Espace                  | poser une bombe                                                                                               |
| Échap                   | fermer l'écran de fin de partie et revenir au menu                                                            |

## Configuration

| Variable          | Côté                     | Défaut | Rôle                                                                                                         |
| ----------------- | ------------------------ | ------ | ------------------------------------------------------------------------------------------------------------ |
| `PORT`            | serveur                  | `3000` | port d'écoute préféré. S'il est occupé, le serveur essaie les 9 ports suivants et affiche celui qu'il a pris |
| `SERVER_PORT`     | Docker Compose           | `3000` | port de la machine hôte relié au port 3000 du conteneur                                                      |
| `VITE_SERVER_URL` | client, à la compilation |        | adresse du serveur, par exemple `ws://192.168.1.20:3000`                                                     |

Sans `VITE_SERVER_URL`, le client essaie `ws://localhost:3000` à `ws://localhost:3009` et se connecte au premier
serveur qui répond. En développement, le paramètre `?server=ws://localhost:3001` dans l'adresse de la page force un
serveur ; il n'accepte que les hôtes locaux (`localhost`, `127.0.0.1`, `[::1]`) ou l'hôte de la page, pour qu'un lien
piégé ne puisse pas envoyer le joueur vers un serveur inconnu.

Pour jouer en réseau local, compilez le client avec l'adresse du serveur :

```bash
VITE_SERVER_URL=ws://192.168.1.20:3000 npm run dist --workspace=client
```

## Serveur dans Docker

Seul le serveur est conteneurisé ; le client se lance à part et le trouve sur `ws://localhost:3000`.

```bash
docker compose up -d --build --wait   # construit l'image et attend que le conteneur soit « healthy »
docker compose logs -f                # suit les journaux du serveur
docker compose down                   # arrête et supprime le conteneur
```

Si le port 3000 est déjà pris sur la machine : `SERVER_PORT=3001 docker compose up -d --build --wait`.

L'image est construite depuis la racine du dépôt, car le serveur dépend du paquet `@bomberman/shared`. Sans Compose :
`docker build -f server/Dockerfile -t bomberman-arena-server .`. Le [Dockerfile](server/Dockerfile) compile en
plusieurs étapes et l'image finale ne contient que les dépendances de production, exécutées par l'utilisateur `node`.

Chaque version publiée est aussi disponible sur GitHub Container Registry :

```bash
docker run -p 3000:3000 ghcr.io/mathieusueur/bomberman-arena-server:1.0.0
```

## Packaging du client

```bash
npm run dist --workspace=client
```

Le fichier est produit dans `client/release/<version>/` :

- Windows : `Bomberman Arena-Windows-<version>-Setup.exe` (installeur NSIS, 64 bits) ;
- Linux : `Bomberman Arena-Linux-<version>.AppImage`.

L'installeur n'est pas signé : Windows SmartScreen affiche un avertissement au premier lancement (« Informations
complémentaires », puis « Exécuter quand même »). Les exécutables de chaque version sont joints à la
[release GitHub](https://github.com/MathieuSUEUR/Bomberbman/releases) correspondante.

## Tests et qualité

- **367 tests Vitest** : tests unitaires, et tests d'intégration qui ouvrent un vrai serveur WebSocket avec de vrais
  clients. La CI échoue si la couverture passe sous 90 % des instructions, des fonctions et des lignes, ou sous 80 %
  des branches.
- **ESLint** sans aucun warning toléré, **TypeScript** en mode strict, **Prettier** pour le formatage.
- **SonarCloud** analyse chaque PR ; la Quality Gate doit être au vert avant la fusion.
- La CI construit aussi l'image Docker et vérifie qu'elle démarre.

Détails : [plan de test](docs/plan-de-test.md) et [bilan qualitatif](docs/bilan-qualitatif.md).

## Structure du dépôt

```text
Bomberbman/
├── .github/            # workflows CI, release, conventions de PR ; Dependabot ; CODEOWNERS ; modèle de PR
├── client/             # client Electron
│   ├── electron/       # processus principal (fenêtre, sécurité)
│   ├── src/            # contrôleur, vues, réseau, clavier, serveur simulé
│   └── test/
├── server/             # serveur de jeu
│   ├── src/            # moteur, règles, carte, réseau, métriques
│   ├── test/
│   └── Dockerfile
├── shared/             # types et constantes du protocole
├── docs/               # documentation technique
└── docker-compose.yml
```

## Documentation

| Document                                          | Contenu                                                                          |
| ------------------------------------------------- | -------------------------------------------------------------------------------- |
| [Architecture](docs/architecture.md)              | vue d'ensemble, modules du serveur et du client, boucle de jeu, choix techniques |
| [Protocole WebSocket](docs/websocket-protocol.md) | messages JSON, limites, codes d'erreur, déroulé d'une partie                     |
| [GitFlow et contribution](docs/gitflow.md)        | branches, commits, PR, protection des branches, procédure de release             |
| [Plan de test](docs/plan-de-test.md)              | stratégie, inventaire des tests, scénarios manuels, traçabilité des exigences    |
| [Bilan qualitatif](docs/bilan-qualitatif.md)      | indicateurs, points forts et limites par axe, dette restante                     |

## Contribuer

1. Partir de `develop` : `git switch develop && git pull`, puis `git switch -c feature/ma-tache`.
2. Écrire des commits au format [Conventional Commits](https://www.conventionalcommits.org/fr/) :
   `feat(server): ajoute le heartbeat WebSocket`.
3. Avant de pousser : `npm run lint -- --max-warnings 0`, `npm run build` et `npm test`.
4. Ouvrir une PR vers `develop` en remplissant le modèle. Elle est fusionnée après 2 approbations, dont un membre du
   pôle DevOps & Qualité, et des checks au vert.

Les règles complètes sont dans [GitFlow et contribution](docs/gitflow.md).

## Équipe

Projet réalisé par une équipe de 7 étudiants, répartis en trois pôles : Backend / Serveur, Frontend / Client, DevOps &
Qualité.
