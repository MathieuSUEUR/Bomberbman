import { readFileSync } from 'node:fs';
import { parseGitNumstat } from '../src/metrics/churn.js';

/**
 * Rapport de churn du code serveur.
 *
 * Lit une sortie `git log --numstat --pretty=format:` sur stdin et affiche les
 * fichiers les plus modifiés (lignes ajoutées + supprimées), triés par churn.
 *
 * Usage :
 *   git -C .. log --numstat --pretty=format: -- server/src | tsx scripts/churn-report.ts
 */
const input = readFileSync(0, 'utf8');
const scope = process.argv[2] ?? 'server/src/';
const files = parseGitNumstat(input, scope);

if (files.length === 0) {
  console.info(`Aucune modification trouvée pour "${scope}".`);
  process.exit(0);
}

const totalChurn = files.reduce((sum, file) => sum + file.churn, 0);

console.info(`Churn ${scope} — ${files.length} fichier(s), ${totalChurn} lignes modifiées\n`);
console.info('Ajoutées  Supprimées  Churn  Fichier');
for (const file of files) {
  console.info(
    `${String(file.added).padStart(8)}  ${String(file.deleted).padStart(10)}  ${String(
      file.churn,
    ).padStart(5)}  ${file.file}`,
  );
}
