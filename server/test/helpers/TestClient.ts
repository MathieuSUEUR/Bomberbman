import { WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '@bomberman/shared';

type MessageOfType<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

/**
 * Client WebSocket de test : se connecte au serveur, mémorise les messages reçus
 * et permet d'attendre un message précis (par type et prédicat optionnel).
 */
export class TestClient {
  public readonly ws: WebSocket;
  private readonly received: ServerMessage[] = [];
  private readonly waiters: Array<{
    predicate: (message: ServerMessage) => boolean;
    resolve: (message: ServerMessage) => void;
  }> = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    this.ws.on('message', (data) => this.dispatch(JSON.parse(data.toString())));
  }

  /**
   * Ouvre une connexion et attend le WELCOME du serveur.
   * @param port - Port du serveur de test.
   * @param options - Options transmises au WebSocket (ex. autoPong: false).
   */
  public static async connect(
    port: number,
    options: { autoPong?: boolean } = {},
  ): Promise<{ client: TestClient; playerId: string }> {
    const client = new TestClient(new WebSocket(`ws://localhost:${port}`, options));
    const welcome = await client.waitFor('WELCOME');
    return { client, playerId: welcome.payload.playerId };
  }

  /**
   * Attend le prochain message d'un type donné (éventuellement filtré), en consommant
   * d'abord les messages déjà reçus.
   */
  public waitFor<T extends ServerMessage['type']>(
    type: T,
    predicate: (message: MessageOfType<T>) => boolean = () => true,
  ): Promise<MessageOfType<T>> {
    const matches = (message: ServerMessage): message is MessageOfType<T> =>
      message.type === type && predicate(message as MessageOfType<T>);

    const index = this.received.findIndex(matches);
    if (index !== -1) {
      return Promise.resolve(this.received.splice(index, 1)[0] as MessageOfType<T>);
    }

    return new Promise((resolve) => {
      this.waiters.push({ predicate: matches, resolve: (message) => resolve(message as MessageOfType<T>) });
    });
  }

  /** Attend la fermeture de la connexion et retourne son code. */
  public waitForClose(): Promise<number> {
    if (this.ws.readyState === WebSocket.CLOSED) return Promise.resolve(this.ws.readyState);
    return new Promise((resolve) => this.ws.once('close', (code) => resolve(code)));
  }

  public send(message: ClientMessage): void {
    this.ws.send(JSON.stringify(message));
  }

  public sendRaw(data: string): void {
    this.ws.send(data);
  }

  public close(): void {
    this.ws.terminate();
  }

  private dispatch(message: ServerMessage): void {
    const index = this.waiters.findIndex((waiter) => waiter.predicate(message));
    if (index === -1) {
      this.received.push(message);
      return;
    }

    this.waiters.splice(index, 1)[0].resolve(message);
  }
}
