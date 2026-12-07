import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { DashboardStats, DailyPnl, SymbolBreakdown, StrategyPerformance } from '../models/dashboard.model';
import { Trade } from '../models/trade.model';
import { run } from '../storage/api-error';
import { LocalDbService } from '../storage/local-db.service';
import { AuthService } from './auth.service';

const round2 = (n: number) => Math.round(n * 100) / 100;
const isClosed = (t: Trade) => t.status === 'CLOSED' || t.status === 'REVIEWED';

/** All metrics are computed on demand from the user's trades. */
@Injectable({ providedIn: 'root' })
export class DashboardService {
  constructor(private db: LocalDbService, private auth: AuthService) {}

  getOverview(): Observable<DashboardStats> {
    return run(() => {
      const trades = this.trades();
      const closed = trades.filter(isClosed);

      let wins = 0, losses = 0, breakeven = 0;
      let totalPnl = 0, grossWin = 0, grossLoss = 0, largestWin = 0, largestLoss = 0;

      for (const t of closed) {
        const pnl = t.pnl ?? 0;
        totalPnl += pnl;
        if (pnl > 0) {
          wins++;
          grossWin += pnl;
          largestWin = Math.max(largestWin, pnl);
        } else if (pnl < 0) {
          losses++;
          grossLoss += Math.abs(pnl);
          largestLoss = Math.min(largestLoss, pnl);
        } else {
          breakeven++;
        }
      }

      const n = closed.length;
      return {
        totalTrades: trades.length,
        openTrades: trades.filter((t) => t.status === 'OPEN').length,
        closedTrades: n,
        wins,
        losses,
        breakeven,
        winRate: round2(n > 0 ? (wins / n) * 100 : 0),
        totalPnl: round2(totalPnl),
        largestWin: round2(largestWin),
        largestLoss: round2(largestLoss),
        averagePnl: round2(n > 0 ? totalPnl / n : 0),
        profitFactor: round2(grossLoss > 0 ? grossWin / grossLoss : grossWin),
      };
    });
  }

  getDailyPnl(): Observable<DailyPnl[]> {
    return run(() => {
      const byDay = new Map<string, number>();
      for (const t of this.trades().filter((t) => isClosed(t) && t.closedAt)) {
        const day = t.closedAt!.substring(0, 10);
        byDay.set(day, (byDay.get(day) ?? 0) + (t.pnl ?? 0));
      }
      let cumulative = 0;
      return [...byDay.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, pnl]) => {
          cumulative += pnl;
          return { date, pnl: round2(pnl), cumulative: round2(cumulative) };
        });
    });
  }

  getSymbolBreakdown(): Observable<SymbolBreakdown[]> {
    return run(() => {
      const counts = new Map<string, number>();
      for (const t of this.trades()) counts.set(t.symbol, (counts.get(t.symbol) ?? 0) + 1);
      return [...counts.entries()]
        .map(([symbol, count]) => ({ symbol, count }))
        .sort((a, b) => b.count - a.count);
    });
  }

  getStrategyPerformance(): Observable<StrategyPerformance[]> {
    return run(() => {
      const map = new Map<string, { tradeCount: number; pnl: number }>();
      for (const t of this.trades().filter((t) => t.strategyId)) {
        const entry = map.get(t.strategyId!) ?? { tradeCount: 0, pnl: 0 };
        entry.tradeCount++;
        if (isClosed(t) && t.pnl !== null) entry.pnl += t.pnl;
        map.set(t.strategyId!, entry);
      }
      return [...map.entries()].map(([strategyId, v]) => ({ strategyId, tradeCount: v.tradeCount, pnl: round2(v.pnl) }));
    });
  }

  private trades(): Trade[] {
    return this.db.getData(this.auth.requireUserId()).trades;
  }
}
