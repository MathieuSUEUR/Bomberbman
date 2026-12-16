// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { getElement } from '../src/view/dom';

describe('getElement - accès typé aux éléments de la page', () => {
  beforeEach(() => {
    document.body.innerHTML = '<input id="pseudo" /><div id="zone"></div>';
  });

  it('retourne l élément quand son type correspond', () => {
    expect(getElement('pseudo', HTMLInputElement)).toBeInstanceOf(HTMLInputElement);
  });

  it('échoue explicitement si l élément est absent ou d un autre type', () => {
    expect(() => getElement('absent', HTMLDivElement)).toThrow(/#absent/);
    expect(() => getElement('zone', HTMLInputElement)).toThrow(/#zone/);
  });
});
