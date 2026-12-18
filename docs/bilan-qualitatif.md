# Bilan qualitatif

Synthèse de la qualité de Bomberman Arena au 18/12/2026, rédigée par le pôle DevOps & Qualité. Chaque pôle complète
sa section (partie 6) avec son retour d'expérience.

## 1. Synthèse

Le jeu fonctionne de bout en bout : serveur autoritaire en Node.js, client Electron, parties de 2 à 4 joueurs, mode
Entraînement hors ligne, image Docker et installeur Windows. La qualité repose sur trois garde-fous automatiques :
la CI (lint, build, tests avec seuils de couverture, image Docker), la Quality Gate SonarCloud et la revue obligatoire
de chaque PR par deux personnes, dont un membre du pôle DevOps & Qualité.

Les principaux chantiers restants sont la protection de `main`, la liste des checks obligatoires sur `develop`, et
la publication de la version 1.0.0 (partie 5).

## 2. Indicateurs

| Indicateur                                         | `develop` au 15/12/2026 | Après les PR #66, #67 et #68 | Objectif                 |
| -------------------------------------------------- | ----------------------- | ---------------------------- | ------------------------ |
| Couverture globale (SonarCloud)                    | 68,7 %                  | 94,7 %                       | 80 % sur le nouveau code |
| Couverture Vitest, instructions (serveur / client) |                         | 97,84 % / 97,68 %            | 90 %                     |
| Tests automatisés                                  |                         | 367 (36 fichiers)            |                          |
| Bugs (SonarCloud)                                  | 1                       | 0                            | 0                        |
| Vulnérabilités (SonarCloud)                        | 5                       | 0 une fois #82 fusionnée     | 0                        |
| Note de fiabilité                                  | C                       | A                            | A                        |
| Note de sécurité                                   | C                       | A                            | A                        |
| Note de maintenabilité                             | A (0 code smell)        | A (0 code smell)             | A                        |
| Duplication                                        | 0,3 %                   | 0,0 %                        | 3 % au plus              |
| Lignes de code (hors tests)                        | 6 311                   | 6 962                        |                          |
| `npm audit`, dépendances de production             |                         | 0 vulnérabilité              | 0                        |
| `npm audit`, outillage de développement            |                         | 13 (12 modérées, 1 élevée)   | 0 élevée                 |

Sources : tableau de bord SonarCloud du projet `MathieuSUEUR_Bomberbman` (branche `develop`, analyse de la PR #68) et
campagne de test du [plan de test](plan-de-test.md).

Origine des anomalies relevées sur `develop` :

- **bug S1848** : des objets construits sans être gardés (`new InputManager()`). Corrigé dans #68, et la règle
  ESLint `no-new` l'empêche désormais en local ;
- **4 vulnérabilités S6505** : `npm ci` exécutait les scripts d'installation des dépendances dans la CI et le
  Dockerfile. Corrigé dans #66 par `--ignore-scripts` ;
- **1 vulnérabilité S7637** : une action GitHub référencée par un tag modifiable. Corrigé dans #82 par un épinglage
  sur un SHA de commit.

## 3. Bilan par axe

### Architecture client-serveur

**Points forts**

- Le serveur est la seule source de vérité : le client n'envoie que des intentions (`MOVE_UP`, `PLACE_BOMB`), le
  moteur décide à 20 ticks par seconde et diffuse l'état complet.
- Les messages sont validés aux deux frontières : `ClientMessageParser` côté serveur, `parseServerMessage` côté client.
  Un message invalide est refusé sans faire tomber la connexion.
- Le contrat est typé une seule fois dans `@bomberman/shared` et utilisé par les deux applications.
- Le client est découplé par un bus d'événements typé : le rendu, le HUD, le clavier et le réseau ne se connaissent
  pas. Le `MockServer` du mode Entraînement remplace le réseau sans changer le reste.

**Limites**

- La validation existe en deux exemplaires (serveur et client). Les tests de contrat de la PR #83 vérifient que les
  deux restent d'accord.
- Une coupure réseau renvoie le joueur au menu avec un message, mais le client ne se reconnecte pas : après un
  redémarrage du serveur, il faut relancer l'application.

Détails : [architecture](architecture.md), [protocole WebSocket](websocket-protocol.md).

### DevOps et GitFlow

**Points forts**

- GitFlow vérifié automatiquement : nom de branche et titre de PR (check « Branche et titre »), PR vers `main`
  réservées aux branches `release/` et `hotfix/`.
- CI en quatre jobs : lint sans warning, build et tests avec couverture (serveur et client), image Docker démarrée
  avec son healthcheck, analyse SonarCloud.
- Release automatisée sur tag : installeur Windows, AppImage Linux, image Docker sur GHCR.
- Image serveur multi-étapes, exécutée par un utilisateur non root. Dependabot propose les mises à jour chaque
  semaine.

**Limites**

- `main` n'est pas encore protégée, et la liste des checks obligatoires de `develop` est vide : aujourd'hui, seule
  la revue humaine bloque une PR en échec.
- Le workflow CI filtre par chemins : rendre ses checks obligatoires bloquerait les PR de documentation seule
  (voir [GitFlow](gitflow.md#protection-des-branches)).
- Le formatage Prettier n'est pas encore vérifié en CI.

Détails : [GitFlow et contribution](gitflow.md).

### Tests

**Points forts**

- 367 tests, une couverture d'environ 98 % des instructions, et des seuils qui font échouer la CI s'ils ne sont
  plus atteints.
- Les tests d'intégration ouvrent un vrai serveur et de vrais clients WebSocket : partie complète, forfait, match nul,
  messages malformés, quotas, heartbeat.
- Chaque bug corrigé laisse un test de non-régression (flammes, chevauchement, boucle de jeu).
- Le parcours dans l'application réelle est joué avant chaque release : deux fenêtres Electron contre le serveur
  Docker, puis l'exécutable packagé.

**Limites**

- Les tests de bout en bout sont pilotés par script mais lancés à la main : ils ne tournent pas encore en CI.
- Aucun test de charge (nombre de salons et de joueurs simultanés).

Détails : [plan de test](plan-de-test.md).

### Collaboration et documentation

**Points forts**

- Modèle de PR (type, pôle, checklist qualité, étapes de test), CODEOWNERS, deux approbations par PR.
- Documentation tenue dans le dépôt : README, architecture, protocole, GitFlow, plan de test, ce bilan.
- Les modules réseau, le contrôleur du client et le contrat partagé sont commentés en JSDoc.

**Limites**

- 85 des 117 commits de `develop` (hors fusions) suivent Conventional Commits : les premiers ont été écrits avant que
  la convention soit vérifiée. Le check « Branche et titre » l'impose désormais au titre des PR, mais pas à chaque
  commit.
- Six classes n'ont pas encore de commentaire JSDoc de classe : `GameEngine`, `Map`, `BombManager`,
  `PowerUpManager`, `HudManager` et `GameOverManager`.

## 4. Difficultés rencontrées

| Difficulté                                                       | Cause                                                    | Solution retenue                                                            |
| ---------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------- |
| Un joueur perdait plusieurs vies dans une seule flamme           | les dégâts étaient appliqués à chaque tick               | invulnérabilité temporaire après un coup, test `GameEngineFlames`           |
| Deux joueurs pouvaient se chevaucher ou échanger leurs cases     | collisions vérifiées sur les murs seulement              | case d'un joueur vivant bloquante, test `GameEngineOverlap`                 |
| Joueur « fantôme » resté dans un salon                           | LEAVE refusé quand le quota de messages était épuisé     | LEAVE exempté du quota, test `SocketManagerResilience`                      |
| Client saturant le serveur                                       | aucune limite de débit ni de taille                      | quota par connexion, messages de 4096 octets au plus, file d'actions bornée |
| Quality Gate en échec sur un constructeur appelé sans être gardé | règle Sonar S1848 sans équivalent dans le lint           | règle ESLint `no-new`, qui la signale avant le push                         |
| Tout le dépôt signalé par Prettier sous Windows                  | conversion automatique des fins de ligne en CRLF par Git | fins de ligne LF imposées par `.gitattributes`                              |
| Checks obligatoires et PR de documentation                       | les filtres de chemins de la CI                          | à trancher avec l'administrateur du dépôt (partie 5)                        |

## 5. Dette restante et suites

| Sujet                                                                                        | Priorité | Suite                                                                         |
| -------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------- |
| Protéger `main` et déclarer les checks obligatoires                                          | haute    | ruleset à étendre par un administrateur                                       |
| Publier la version 1.0.0                                                                     | haute    | branche `release/1.0.0`, tag `v1.0.0` (issue #69)                             |
| Bonus non ramassés à grande vitesse                                                          | moyenne  | issue #76, correctif en revue (PR #78)                                        |
| Bloc de mort subite posé sur une bombe ou un bonus                                           | moyenne  | issue #77, correctif en revue (PR #79)                                        |
| Personnage traversant partiellement certains murs                                            | moyenne  | issue #50                                                                     |
| Formatage Prettier vérifié en CI                                                             | moyenne  | issue #71                                                                     |
| Tests de bout en bout automatisés en CI                                                      | basse    | script Electron existant à brancher sur la CI                                 |
| Reconnexion automatique du client                                                            | basse    |                                                                               |
| Vulnérabilités de l'outillage de packaging (`tar`, `glob`, `minimatch` via electron-builder) | basse    | mises à jour proposées par Dependabot ; rien n'est embarqué dans le jeu livré |
| Installeur non signé (avertissement SmartScreen à l'installation)                            | basse    | certificat de signature de code, hors budget du projet                        |

## 6. Retours par pôle

Chaque pôle complète sa section : ce qui a bien marché, ce qui a été difficile, ce qu'il referait autrement.

### Pôle Backend / Serveur

_À compléter par le pôle._

### Pôle Frontend / Client

_À compléter par le pôle._

### Pôle DevOps & Qualité

_À compléter par le pôle._
