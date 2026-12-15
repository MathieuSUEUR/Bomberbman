/**
 * Limiteur de débit « seau à jetons » : autorise une rafale de `capacity` requêtes,
 * puis `refillPerSecond` requêtes par seconde en régime continu.
 *
 * Le SocketManager en attribue un à chaque connexion pour borner les messages coûteux
 * (création ou destruction de salon, diffusion de l'état du lobby).
 */
export class TokenBucket {
    private tokens: number;
    private lastRefillAt: number;

    /**
     * @param capacity - Nombre maximal de requêtes autorisées d'affilée.
     * @param refillPerSecond - Nombre de jetons regagnés par seconde.
     * @param now - Horloge en millisecondes (injectable pour les tests).
     */
    constructor(
        private readonly capacity: number,
        private readonly refillPerSecond: number,
        private readonly now: () => number = Date.now
    ) {
        this.tokens = capacity;
        this.lastRefillAt = now();
    }

    /**
     * Consomme un jeton s'il en reste un.
     *
     * @returns true si la requête est autorisée, false si la limite est dépassée.
     */
    public tryConsume(): boolean {
        this.refill();
        if (this.tokens < 1) return false;

        this.tokens -= 1;
        return true;
    }

    /** Ajoute les jetons gagnés depuis le dernier passage, sans dépasser la capacité. */
    private refill(): void {
        const now = this.now();
        const elapsedSeconds = Math.max(0, now - this.lastRefillAt) / 1000;
        this.tokens = Math.min(this.capacity, this.tokens + elapsedSeconds * this.refillPerSecond);
        this.lastRefillAt = now;
    }
}
