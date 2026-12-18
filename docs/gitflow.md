# GitFlow et règles de contribution

## Branches

| Branche                           | Rôle                                                    | Créée depuis | Fusionnée dans          |
| --------------------------------- | ------------------------------------------------------- | ------------ | ----------------------- |
| `main`                            | versions livrées, chacune marquée d'un tag `vX.Y.Z`     |              |                         |
| `develop`                         | intégration continue des fonctionnalités                | `main`       | `main` (via `release/`) |
| `feature/<sujet>`                 | nouvelle fonctionnalité, documentation, outillage       | `develop`    | `develop`               |
| `fix/<sujet>` ou `bugfix/<sujet>` | correction de bug                                       | `develop`    | `develop`               |
| `release/<version>`               | préparation d'une version (numéro, derniers correctifs) | `develop`    | `main`, puis `develop`  |
| `hotfix/<sujet>`                  | correction urgente d'une version livrée                 | `main`       | `main`, puis `develop`  |

Le check « Conventions de PR / Branche et titre » vérifie le nom de chaque branche de PR :
`^(feature|fix|bugfix|hotfix|release)/[a-z0-9][a-z0-9._-]*$`, en minuscules avec des tirets.
Seules les branches `release/` et `hotfix/` peuvent cibler `main`. Les branches automatiques de Dependabot
(`dependabot/...`) et les retours arrière de GitHub (`revert-...`) sont acceptés.

```mermaid
gitGraph
    commit id: "v0.x"
    branch develop
    checkout develop
    commit id: "base"
    branch feature/salons
    checkout feature/salons
    commit id: "salons"
    commit id: "tests"
    checkout develop
    merge feature/salons
    branch fix/explosions
    checkout fix/explosions
    commit id: "correctif"
    checkout develop
    merge fix/explosions
    branch release/1.0.0
    checkout release/1.0.0
    commit id: "version 1.0.0"
    checkout main
    merge release/1.0.0 tag: "v1.0.0"
    checkout develop
    merge main
```

## Commits

Les messages suivent [Conventional Commits](https://www.conventionalcommits.org/fr/) : type en anglais, description en français.

```text
<type>(<portée facultative>): <description à l'infinitif ou au présent>

feat(server): ajoute le battement de cœur WebSocket
fix(client): garde le nom des joueurs de la première rangée dans le canevas
docs: décrit le protocole WebSocket
```

Types : `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
Un commit ne traite qu'un sujet ; le corps explique le « pourquoi » quand il n'est pas évident.

## Pull Requests

- Une tâche = une branche = une PR vers `develop`. Lier l'issue traitée dans la description (`Closes #70`).
- Le **titre** suit Conventional Commits : il est vérifié par le check « Branche et titre ».
- La description suit le modèle [`.github/pull_request_template.md`](../.github/pull_request_template.md) :
  description, type de changement, pôle concerné, checklist qualité, comment tester, issues liées.
- **2 approbations**, dont celle d'un propriétaire du code (pôle DevOps & Qualité, voir
  [`.github/CODEOWNERS`](../.github/CODEOWNERS)). L'auteur ne peut pas approuver sa propre PR.
- La PR n'est fusionnée que si tous les checks sont au vert, y compris la Quality Gate SonarCloud.
- Une branche déjà publiée ne se réécrit pas : pas de `git push --force`. Pour récupérer `develop`, on fusionne
  `develop` dans la branche (`git merge origin/develop`) et on résout les conflits localement.

### Avant de pousser

```bash
npm run lint -- --max-warnings 0
npm run format:check
npm run build
npm test
```

La CI rejoue le lint, le build et les tests (avec les seuils de couverture). Elle vérifie en plus que l'image Docker
démarre et que la Quality Gate SonarCloud passe (couverture du nouveau code, duplication, points sensibles).

## Protection des branches

Les branches sont protégées par un _ruleset_ GitHub (Settings > Rules > Rulesets, réservé aux administrateurs).

| Règle                                       | Cible                                                     | `develop` au 18/12/2026      | `main` au 18/12/2026 |
| ------------------------------------------- | --------------------------------------------------------- | ---------------------------- | -------------------- |
| Pull Request obligatoire                    | 2 approbations, dont un propriétaire du code (CODEOWNERS) | en place                     | absente              |
| Suppression et push forcé                   | interdits                                                 | en place                     | absente              |
| Checks obligatoires                         | liste ci-dessous, branche à jour avant fusion             | règle active mais liste vide | absente              |
| Approbations invalidées par un nouveau push | activé                                                    | désactivé                    | absente              |

Reste à faire par un administrateur : appliquer le même ruleset à `main`, et déclarer les checks obligatoires :

- `Lint`, `Build & tests (server)`, `Build & tests (client)`, `Image Docker du serveur`, `SonarCloud` (workflow CI) ;
- `SonarCloud Code Analysis` (Quality Gate) ;
- `Branche et titre` (workflow Conventions de PR).

> **Attention aux filtres de chemins.** Le workflow CI ne se lance que si la PR modifie du code ou de la
> configuration (`paths`). Une PR qui ne touche que la documentation ne produit donc aucun de ses checks : si ces
> checks sont obligatoires, elle reste bloquée en « Expected - Waiting for status ». Il faut soit retirer le filtre
> `paths` du déclencheur `pull_request`, soit ne rendre obligatoires que des checks toujours lancés.

## Version et release

Les versions suivent [SemVer](https://semver.org/lang/fr/) : `MAJEUR.MINEUR.CORRECTIF`.

1. Depuis `develop` à jour, créer `release/1.0.0`.
2. Y aligner la version des quatre paquets sur `1.0.0`. Le nom de l'installeur en dépend
   (`Bomberman Arena-Windows-1.0.0-Setup.exe`). La commande met aussi à jour `package-lock.json` :
   ```bash
   npm version 1.0.0 --workspace=client --no-git-tag-version
   ```
   Faire de même pour `server` et `shared` (`--workspace=server`, `--workspace=shared`) et pour la racine (sans
   `--workspace`), s'ils ne portent pas déjà ce numéro.
3. Ouvrir une PR `release/1.0.0` vers `main` ; seuls des correctifs de dernière minute y sont ajoutés.
4. Après fusion, poser le tag sur `main` :
   ```bash
   git checkout main
   git pull
   git tag -a v1.0.0 -m "Bomberman Arena 1.0.0"
   git push origin v1.0.0
   ```
5. Le tag déclenche le workflow [`release.yml`](../.github/workflows/release.yml) :
   - release GitHub avec l'installeur Windows (`.exe`) et l'AppImage Linux ;
   - image Docker du serveur publiée sur `ghcr.io/mathieusueur/bomberman-arena-server`, tags `1.0.0`, `1.0` et `latest`.
6. Fusionner `main` dans `develop` pour y reporter le numéro de version.
7. Vérifier les livrables : installer l'exécutable, puis lancer l'image avec
   `docker run -p 3000:3000 ghcr.io/mathieusueur/bomberman-arena-server:1.0.0`.
   Après la première publication, rendre le paquet GHCR public (Package settings > Change visibility).

Un `hotfix/<sujet>` suit le même chemin depuis `main`, avec un numéro de correctif (`v1.0.1`).

## Automatisation

| Outil                                                           | Rôle                                                                                                                                                                               |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`ci.yml`](../.github/workflows/ci.yml)                         | lint, build et tests avec couverture (serveur et client), image Docker démarrée, analyse SonarCloud                                                                                |
| [`pr-conventions.yml`](../.github/workflows/pr-conventions.yml) | nom de branche GitFlow et titre Conventional Commits                                                                                                                               |
| [`release.yml`](../.github/workflows/release.yml)               | exécutables du client et image Docker du serveur                                                                                                                                   |
| [`dependabot.yml`](../.github/dependabot.yml)                   | mises à jour hebdomadaires (npm, GitHub Actions, Docker) proposées en PR vers `develop`                                                                                            |
| SonarCloud                                                      | Quality Gate sur le nouveau code : fiabilité, sécurité et maintenabilité notées A, couverture d'au moins 80 %, au plus 3 % de duplication, points sensibles de sécurité tous revus |
