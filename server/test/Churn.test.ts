import { describe, it, expect } from 'vitest';
import { parseGitNumstat } from '../src/metrics/churn.js';

const sample = [
  '10\t2\tserver/src/a.ts',
  '5\t0\tserver/src/b.ts',
  '3\t1\tserver/src/a.ts',
  '-\t-\tserver/src/logo.png',
  '7\t1\tclient/src/c.ts',
  '',
].join('\n');

describe('Churn - analyse du code modifié', () => {
  it('agrège le churn par fichier et filtre le périmètre', () => {
    expect(parseGitNumstat(sample, 'server/src/')).toEqual([
      { file: 'server/src/a.ts', added: 13, deleted: 3, churn: 16 },
      { file: 'server/src/b.ts', added: 5, deleted: 0, churn: 5 },
    ]);
  });

  it('trie par churn décroissant', () => {
    const files = parseGitNumstat(sample, 'server/src/');
    expect(files.map((file) => file.churn)).toEqual([16, 5]);
  });

  it('ignore les binaires', () => {
    const files = parseGitNumstat('-\t-\tserver/src/image.png\n', 'server/src/');
    expect(files).toEqual([]);
  });

  it('retourne un tableau vide pour une sortie vide', () => {
    expect(parseGitNumstat('', 'server/src/')).toEqual([]);
  });
});
