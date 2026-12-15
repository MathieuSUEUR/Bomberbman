/**
 * Faux WebSocket pour tester la couche réseau du client sans serveur :
 * le test décide quand la connexion s'ouvre et quels messages arrivent.
 * À installer avec vi.stubGlobal('WebSocket', FakeWebSocket).
 */
export class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  /** Toutes les instances créées depuis le dernier reset(), dans l'ordre. */
  static instances: FakeWebSocket[] = [];

  public readyState = FakeWebSocket.CONNECTING;
  public readonly sent: string[] = [];
  public onopen: (() => void) | null = null;
  public onerror: (() => void) | null = null;
  public onclose: (() => void) | null = null;
  public onmessage: ((event: { data: string }) => void) | null = null;

  constructor(public readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  static reset(): void {
    FakeWebSocket.instances = [];
  }

  /** Dernière connexion ouverte par le client. */
  static latest(): FakeWebSocket {
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error('Aucun WebSocket créé.');
    return socket;
  }

  public send(data: string): void {
    this.sent.push(data);
  }

  public close(): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }

  /** Simule l'ouverture de la connexion par le serveur. */
  public open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  /** Simule la réception d'un message du serveur (sérialisé en JSON). */
  public receive(message: unknown): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  /** Messages envoyés au serveur, désérialisés. */
  public sentMessages(): unknown[] {
    return this.sent.map((data) => JSON.parse(data));
  }
}
