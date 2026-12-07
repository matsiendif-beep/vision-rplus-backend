// ── stats/stats.controller.ts ────────────────────────────────
//  GET /api/v1/stats/overview — en-tête x-stats-token obligatoire.
//  Désactivé (503) tant que STATS_TOKEN n'est pas défini.
// ─────────────────────────────────────────────────────────────
import { Controller, Get, Headers, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { StatsService } from './stats.service';
import { checkStatsToken } from './stats-token';

@Controller('stats')
export class StatsController {
  constructor(private stats: StatsService) {}

  @Get('overview')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  async overview(@Headers('x-stats-token') token?: string) {
    const ok = checkStatsToken(process.env.STATS_TOKEN, token);
    if (ok === 'disabled') throw new ServiceUnavailableException('Statistiques désactivées');
    if (!ok) throw new UnauthorizedException('Jeton invalide');
    return this.stats.overview();
  }
}
