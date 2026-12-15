import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const INDEX_HTML_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../index.html');

/**
 * Charge le contenu du <body> de index.html dans le document de test (environnement
 * happy-dom). Le <head> (polices distantes) et les scripts sont écartés : chaque test
 * assemble lui-même les composants qu'il vérifie.
 */
export function loadIndexHtml(): void {
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf-8');
  const bodyStart = html.indexOf('>', html.indexOf('<body')) + 1;
  const bodyEnd = html.indexOf('</body>');
  if (bodyStart === 0 || bodyEnd === -1) throw new Error('index.html sans <body> lisible');

  const body = html.slice(bodyStart, bodyEnd).replace(/<script[\s\S]*?<\/script>/g, '');
  document.body.innerHTML = body;
}

/** Récupère un élément de la page de test par son id, ou échoue explicitement. */
export function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} absent de index.html`);
  return element;
}

/** Simule un clic utilisateur sur un élément de la page. */
export function click(id: string): void {
  byId(id).click();
}
