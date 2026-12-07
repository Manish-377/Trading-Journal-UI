import { Trade } from '../models/trade.model';

export interface TradeMistakeSuggestion {
  category: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  tradeIds: string[];
}

const byClosedDesc = (a: Trade, b: Trade) =>
  new Date(b.closedAt ?? 0).getTime() - new Date(a.closedAt ?? 0).getTime();
const byOpenedDesc = (a: Trade, b: Trade) =>
  new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime();

/** Rule-based detection of common trading mistakes from a user's recent closed trades. */
export function analyzeTrades(allTrades: Trade[]): TradeMistakeSuggestion[] {
  const trades = allTrades
    .filter((t) => t.status === 'CLOSED')
    .sort(byClosedDesc)
    .slice(0, 50);

  if (trades.length < 3) return [];

  const suggestions: TradeMistakeSuggestion[] = [];

  // 1. Losing trades without a stop loss
  const noStopLoss = trades.filter((t) => !t.stopLoss && t.pnl !== null && t.pnl < 0);
  if (noStopLoss.length >= 2) {
    suggestions.push({
      category: 'NO_STOP_LOSS',
      severity: noStopLoss.length >= 5 ? 'HIGH' : 'MEDIUM',
      description: `${noStopLoss.length} losing trades had no stop loss set. Always define your risk before entering.`,
      tradeIds: noStopLoss.slice(0, 5).map((t) => t.id),
    });
  }

  // 2. Revenge trading: consecutive losses with a larger position shortly after
  const chronological = [...trades].reverse();
  const revengeTrades: string[] = [];
  for (let i = 1; i < chronological.length; i++) {
    const prev = chronological[i - 1];
    const curr = chronological[i];
    if (
      prev.pnl !== null && prev.pnl < 0 &&
      curr.pnl !== null && curr.pnl < 0 &&
      curr.quantity > prev.quantity * 1.3 &&
      prev.closedAt && curr.openedAt &&
      new Date(curr.openedAt).getTime() - new Date(prev.closedAt).getTime() < 2 * 60 * 60 * 1000
    ) {
      revengeTrades.push(curr.id);
    }
  }
  if (revengeTrades.length >= 1) {
    suggestions.push({
      category: 'REVENGE_TRADE',
      severity: revengeTrades.length >= 3 ? 'CRITICAL' : 'HIGH',
      description: `${revengeTrades.length} trade(s) appear to be revenge trades — larger positions taken shortly after losses.`,
      tradeIds: revengeTrades.slice(0, 5),
    });
  }

  // 3. Overtrading: many trades in one day (open trades included)
  const tradeDays: Record<string, string[]> = {};
  for (const t of [...allTrades].sort(byOpenedDesc).slice(0, 100)) {
    const day = new Date(t.openedAt).toISOString().slice(0, 10);
    (tradeDays[day] ??= []).push(t.id);
  }
  const overtradedDays = Object.entries(tradeDays).filter(([, ids]) => ids.length >= 5);
  if (overtradedDays.length >= 1) {
    suggestions.push({
      category: 'OVERTRADING',
      severity: overtradedDays.length >= 3 ? 'HIGH' : 'MEDIUM',
      description: `${overtradedDays.length} day(s) with 5+ trades detected. Overtrading often leads to impulsive decisions.`,
      tradeIds: overtradedDays.flatMap(([, ids]) => ids).slice(0, 5),
    });
  }

  // 4. Early exits: winners closed at under 40% of the distance to take profit
  const earlyExits = trades.filter((t) => {
    if (!t.takeProfit || !t.exitPrice || !t.pnl || t.pnl <= 0) return false;
    const targetMove = Math.abs(t.takeProfit - t.entryPrice);
    const actualMove = Math.abs(t.exitPrice - t.entryPrice);
    return actualMove < targetMove * 0.4;
  });
  if (earlyExits.length >= 2) {
    suggestions.push({
      category: 'EARLY_EXIT',
      severity: 'MEDIUM',
      description: `${earlyExits.length} winning trades were closed well before reaching take profit. Consider letting winners run.`,
      tradeIds: earlyExits.slice(0, 5).map((t) => t.id),
    });
  }

  // 5. Position sizing: losses much larger than the average loss
  const withPnl = trades.filter((t) => t.pnl !== null);
  if (withPnl.length >= 5) {
    const losses = withPnl.filter((t) => t.pnl! < 0);
    const avgLoss = losses.reduce((sum, t) => sum + Math.abs(t.pnl!), 0) / (losses.length || 1);
    const oversized = losses.filter((t) => Math.abs(t.pnl!) > avgLoss * 2.5);
    if (oversized.length >= 1) {
      suggestions.push({
        category: 'POSITION_SIZE',
        severity: oversized.length >= 3 ? 'HIGH' : 'MEDIUM',
        description: `${oversized.length} trade(s) had losses 2.5x larger than your average loss. Review position sizing rules.`,
        tradeIds: oversized.slice(0, 5).map((t) => t.id),
      });
    }
  }

  // 6. FOMO: losing re-entry on the same symbol within 30 min of a win
  const fomoTrades: string[] = [];
  for (let i = 1; i < chronological.length; i++) {
    const prev = chronological[i - 1];
    const curr = chronological[i];
    if (
      prev.pnl !== null && prev.pnl > 0 &&
      curr.symbol === prev.symbol &&
      curr.pnl !== null && curr.pnl < 0 &&
      prev.closedAt && curr.openedAt &&
      new Date(curr.openedAt).getTime() - new Date(prev.closedAt).getTime() < 30 * 60 * 1000
    ) {
      fomoTrades.push(curr.id);
    }
  }
  if (fomoTrades.length >= 1) {
    suggestions.push({
      category: 'FOMO',
      severity: 'MEDIUM',
      description: `${fomoTrades.length} losing trade(s) were opened on the same symbol within 30 min of a win. Possible FOMO re-entry.`,
      tradeIds: fomoTrades.slice(0, 5),
    });
  }

  const order = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
  return suggestions.sort((a, b) => order[a.severity] - order[b.severity]);
}
