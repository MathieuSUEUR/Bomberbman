import type { ClientEvents } from './events';

/** Arguments d'un événement : aucun si son contenu est `void`, sinon exactement un. */
type PayloadArgs<Payload> = [Payload] extends [void] ? [] : [payload: Payload];

type Listener<Payload> = (...args: PayloadArgs<Payload>) => void;

/**
 * Bus d'événements typé (publication / abonnement).
 *
 * Chaque événement est associé à un type de contenu dans `Events` : le compilateur refuse
 * un nom d'événement inconnu ou un contenu du mauvais type, à l'émission comme à l'écoute.
 */
export class EventBus<Events> {
  private listeners: { [Name in keyof Events]?: Array<Listener<Events[Name]>> } = {};

  /**
   * Abonne un écouteur à un événement.
   *
   * @returns Une fonction qui désabonne l'écouteur.
   */
  public on<Name extends keyof Events>(event: Name, listener: Listener<Events[Name]>): () => void {
    this.listeners[event] = [...(this.listeners[event] ?? []), listener];
    return () => this.off(event, listener);
  }

  /** Désabonne un écouteur précédemment abonné avec on(). */
  public off<Name extends keyof Events>(event: Name, listener: Listener<Events[Name]>): void {
    this.listeners[event] = this.listeners[event]?.filter((candidate) => candidate !== listener);
  }

  /**
   * Diffuse un événement à tous ses écouteurs, dans leur ordre d'abonnement.
   * La liste est figée au début de la diffusion : un écouteur qui s'abonne ou se
   * désabonne pendant la diffusion ne perturbe pas les autres.
   */
  public emit<Name extends keyof Events>(event: Name, ...args: PayloadArgs<Events[Name]>): void {
    const snapshot = this.listeners[event] ?? [];
    snapshot.forEach((listener) => listener(...args));
  }

  /** Retire tous les écouteurs (utile entre deux tests). */
  public clear(): void {
    this.listeners = {};
  }
}

/** Bus partagé par toute l'application. */
export const eventBus = new EventBus<ClientEvents>();
