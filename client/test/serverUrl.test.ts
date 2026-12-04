import { describe, expect, it } from 'vitest';
import {
  buildServerUrls,
  DEFAULT_PORT_ATTEMPTS,
  DEFAULT_SERVER_HOST,
  DEFAULT_SERVER_PORT,
  sanitizeExplicitUrl,
} from '../src/network/serverUrl';

describe('sanitizeExplicitUrl', () => {
  it('accepte une URL ws locale', () => {
    expect(sanitizeExplicitUrl('ws://localhost:3100')).toBe('ws://localhost:3100');
  });

  it('accepte une URL wss locale', () => {
    expect(sanitizeExplicitUrl('wss://localhost:4443')).toBe('wss://localhost:4443');
  });

  it('accepte 127.0.0.1 et [::1]', () => {
    expect(sanitizeExplicitUrl('ws://127.0.0.1:3001')).toBe('ws://127.0.0.1:3001');
    expect(sanitizeExplicitUrl('ws://[::1]:3001')).toBe('ws://[::1]:3001');
  });

  it("accepte le nom d'hôte de la page courante", () => {
    expect(sanitizeExplicitUrl('wss://game.example.com:4443', 'game.example.com')).toBe(
      'wss://game.example.com:4443',
    );
  });

  it('rejette un protocole non WebSocket', () => {
    expect(sanitizeExplicitUrl('http://localhost:3000')).toBeNull();
    expect(sanitizeExplicitUrl('javascript:alert(1)')).toBeNull();
  });

  it("rejette un hôte qui n'est ni local ni celui de la page", () => {
    expect(sanitizeExplicitUrl('ws://evil.example:3000')).toBeNull();
    expect(sanitizeExplicitUrl('ws://localhost.evil.example:3000')).toBeNull();
  });

  it('rejette une URL invalide ou contenant des identifiants', () => {
    expect(sanitizeExplicitUrl('not a url')).toBeNull();
    expect(sanitizeExplicitUrl('ws://user:pass@localhost:3000')).toBeNull();
    expect(sanitizeExplicitUrl('')).toBeNull();
  });
});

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

  it('ignore un paramètre ?server= invalide et retombe sur les ports par défaut', () => {
    const urls = buildServerUrls({ search: '?server=ws://evil.example:3000' });

    expect(urls).toHaveLength(DEFAULT_PORT_ATTEMPTS);
    expect(urls[0]).toBe(`ws://${DEFAULT_SERVER_HOST}:${DEFAULT_SERVER_PORT}`);
  });

  it("accepte ?server= quand l'hôte correspond à celui de la page", () => {
    expect(
      buildServerUrls({
        search: '?server=wss://game.example.com:4443',
        pageHostname: 'game.example.com',
      }),
    ).toEqual(['wss://game.example.com:4443']);
  });
});
