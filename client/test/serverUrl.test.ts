import { describe, expect, it } from 'vitest';
import {
  buildServerUrls,
  DEFAULT_PORT_ATTEMPTS,
  DEFAULT_SERVER_HOST,
  DEFAULT_SERVER_PORT,
} from '../src/network/serverUrl';

describe('buildServerUrls', () => {
  it("donne la priorité à l'URL d'environnement", () => {
    expect(buildServerUrls({ envUrl: 'ws://example.test:4444' })).toEqual([
      'ws://example.test:4444',
    ]);
  });

  it('accepte une URL explicite via le paramètre ?server=', () => {
    expect(buildServerUrls({ search: '?server=ws://localhost:3100' })).toEqual([
      'ws://localhost:3100',
    ]);
  });

  it("balaye les ports par défaut quand aucune URL n'est fournie", () => {
    const urls = buildServerUrls({ search: '' });

    expect(urls).toHaveLength(DEFAULT_PORT_ATTEMPTS);
    expect(urls[0]).toBe(`ws://${DEFAULT_SERVER_HOST}:${DEFAULT_SERVER_PORT}`);
    expect(urls[1]).toBe(`ws://${DEFAULT_SERVER_HOST}:${DEFAULT_SERVER_PORT + 1}`);
  });

  it('respecte un hôte, un port et un nombre de tentatives personnalisés', () => {
    expect(
      buildServerUrls({ search: '', host: '10.0.0.5', preferredPort: 4000, attempts: 3 }),
    ).toEqual(['ws://10.0.0.5:4000', 'ws://10.0.0.5:4001', 'ws://10.0.0.5:4002']);
  });

  it("ignore une URL d'environnement vide", () => {
    expect(buildServerUrls({ envUrl: '   ', search: '' })[0]).toContain(':3000');
  });
});
