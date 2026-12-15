export interface FileChurn {
  file: string;
  added: number;
  deleted: number;
  churn: number;
}

/**
 * Agrège une sortie `git log --numstat --pretty=format:` en churn par fichier.
 *
 * Le churn est la somme des lignes ajoutées et supprimées. Les entrées binaires
 * (`-` à la place des nombres) et les fichiers hors du périmètre demandé sont
 * ignorés. Le résultat est trié par churn décroissant.
 *
 * @param output Sortie brute de git numstat
 * @param scopePrefix Préfixe de chemin à conserver (ex. `server/src/`)
 */
export function parseGitNumstat(output: string, scopePrefix = 'server/src/'): FileChurn[] {
  const byFile = new Map<string, FileChurn>();

  for (const line of output.split(/\r?\n/)) {
    const match = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line.trimEnd());
    if (!match) continue;

    const [, addedRaw, deletedRaw, file] = match;
    if (addedRaw === '-' || deletedRaw === '-') continue;
    if (!file.startsWith(scopePrefix)) continue;

    const added = Number(addedRaw);
    const deleted = Number(deletedRaw);
    const existing = byFile.get(file);

    if (existing) {
      existing.added += added;
      existing.deleted += deleted;
      existing.churn += added + deleted;
    } else {
      byFile.set(file, { file, added, deleted, churn: added + deleted });
    }
  }

  return [...byFile.values()].sort((a, b) => b.churn - a.churn || a.file.localeCompare(b.file));
}
