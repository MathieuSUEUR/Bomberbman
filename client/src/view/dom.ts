/**
 * Récupère un élément de la page par son id et vérifie son type à l'exécution.
 * Remplace les assertions `as HTMLInputElement` : si index.html change, l'erreur est
 * explicite au démarrage au lieu d'un plantage plus loin.
 *
 * @param id - L'attribut id de l'élément.
 * @param type - Le constructeur attendu (HTMLButtonElement, HTMLInputElement...).
 * @param root - Le document dans lequel chercher.
 */
export function getElement<T extends HTMLElement>(
  id: string,
  type: { new (): T; prototype: T },
  root: Document = document,
): T {
  const element = root.getElementById(id);
  if (!(element instanceof type)) {
    throw new Error(`Élément #${id} introuvable dans la page ou de type inattendu.`);
  }
  return element;
}
