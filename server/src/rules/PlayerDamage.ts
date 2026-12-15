import { PlayerState } from '@bomberman/shared';

/**
 * Résultat de l'application de dégâts d'explosion.
 * - `ignored`    : joueur mort ou encore invulnérable, aucun changement.
 * - `damaged`    : une vie retirée, le joueur survit et devient invulnérable.
 * - `eliminated` : une vie retirée, le joueur tombe à 0 vie.
 */
export type ExplosionDamageResult = 'ignored' | 'damaged' | 'eliminated';

/**
 * Applique les dégâts d'une flamme à un joueur.
 *
 * Cette fonction est l'unique source de vérité pour les dégâts d'explosion :
 * elle est utilisée à la fois par `BombManager` (joueur présent au moment de
 * l'explosion) et par `GameEngine` (joueur qui marche dans une flamme active).
 *
 * Règles :
 * - un joueur mort ou invulnérable ne subit aucun dégât ;
 * - une flamme ne retire qu'une seule vie par appel ;
 * - un joueur qui survit devient invulnérable pendant la durée configurée,
 *   ce qui empêche une même flamme de retirer plusieurs vies ;
 * - à 0 vie, le joueur est éliminé et ses vies sont bornées à 0.
 *
 * @param player Le joueur ciblé
 * @param currentTick Le tick courant du moteur
 * @param invulnerabilityDurationTicks Durée d'invulnérabilité accordée en cas de survie
 */
export function applyExplosionDamage(
  player: PlayerState,
  currentTick: number,
  invulnerabilityDurationTicks: number,
): ExplosionDamageResult {
  if (!player.isAlive) return 'ignored';
  if (currentTick < player.invulnerableUntilTick) return 'ignored';

  player.lives -= 1;

  if (player.lives <= 0) {
    player.lives = 0;
    player.isAlive = false;
    return 'eliminated';
  }

  player.invulnerableUntilTick = currentTick + invulnerabilityDurationTicks;
  return 'damaged';
}
