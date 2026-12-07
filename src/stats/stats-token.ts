// ── stats/stats-token.ts ─────────────────────────────────────
//  Vérifie le jeton d'accès aux statistiques (en-tête x-stats-token),
//  comparé à STATS_TOKEN en temps constant.
// ─────────────────────────────────────────────────────────────
import { createHash, timingSafeEqual } from 'crypto';

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest();

/** 'disabled' si STATS_TOKEN est absent ou trop court, sinon true/false. */
export function checkStatsToken(expected: string | undefined, given: unknown): boolean | 'disabled' {
  if (!expected || expected.length < 24) return 'disabled';
  if (typeof given !== 'string' || !given) return false;
  return timingSafeEqual(digest(expected), digest(given));
}
