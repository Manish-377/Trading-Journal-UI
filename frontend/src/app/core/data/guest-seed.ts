import { calculatePnl, calculateRiskReward, Direction, TradeType } from '../logic/pnl-calculator';
import { Mistake, MistakeCategory, Severity } from '../models/mistake.model';
import { Trade } from '../models/trade.model';
import { UserData } from '../storage/local-db.service';

export const GUEST_USER_ID = 'guest';

type Row = {
  daysAgo: number;
  time: string; // HH:mm local
  symbol: string;
  type: TradeType;
  dir: Direction;
  entry: number;
  exit: number | null;
  qty: number;
  sl: number | null;
  tp: number | null;
  fees: number;
  strategy: number; // index into STRATEGIES, -1 for none
  holdMin: number;
  reviewed?: boolean;
  notes?: string;
  tags?: string[];
};

const STRATEGIES = [
  {
    name: 'Breakout Momentum',
    description: 'Trade breaks above resistance or below support on strong volume.',
    rules: ['Wait for a candle close beyond the level', 'Volume at least 1.5x average', 'Stop just inside the broken level', 'Minimum 2R target'],
    tags: ['breakout', 'momentum'],
    isActive: true,
  },
  {
    name: 'Mean Reversion',
    description: 'Fade over-extended moves back toward the VWAP / 20 EMA.',
    rules: ['Price at least 2 ATR from the 20 EMA', 'Look for a reversal candle', 'Take profit at the mean', 'Never add to a loser'],
    tags: ['reversion', 'intraday'],
    isActive: true,
  },
  {
    name: 'Trend Pullback',
    description: 'Enter in the direction of the higher-timeframe trend on a shallow pullback.',
    rules: ['Higher timeframe trend must be clear', 'Enter at the 50 EMA or prior support', 'Risk no more than 1% of the account'],
    tags: ['trend', 'swing'],
    isActive: true,
  },
  {
    name: 'News Scalp',
    description: 'Quick scalps around scheduled news. Paused until risk rules are tightened.',
    rules: ['Only trade high-impact events', 'Hard stop before entry'],
    tags: ['news', 'scalp'],
    isActive: false,
  },
];

const ROWS: Row[] = [
  { daysAgo: 72, time: '10:05', symbol: 'AAPL', type: 'EQUITY', dir: 'LONG', entry: 182.4, exit: 189.1, qty: 30, sl: 179, tp: 192, fees: 2, strategy: 0, holdMin: 2880, reviewed: true, notes: 'Clean breakout above 182 resistance on strong volume. Followed the plan.', tags: ['breakout'] },
  { daysAgo: 70, time: '09:45', symbol: 'TSLA', type: 'EQUITY', dir: 'SHORT', entry: 245, exit: 238.2, qty: 20, sl: 250, tp: 235, fees: 2, strategy: 1, holdMin: 360, tags: ['reversion'] },
  { daysAgo: 68, time: '11:20', symbol: 'NVDA', type: 'EQUITY', dir: 'LONG', entry: 118.5, exit: 114.9, qty: 40, sl: 116, tp: 125, fees: 2, strategy: 0, holdMin: 240, reviewed: true, notes: 'Failed breakout, stop hit. Loss was contained as planned.' },
  { daysAgo: 66, time: '08:30', symbol: 'EURUSD', type: 'FOREX', dir: 'LONG', entry: 1.085, exit: 1.0905, qty: 10000, sl: 1.082, tp: 1.092, fees: 3, strategy: 2, holdMin: 600 },
  { daysAgo: 64, time: '14:00', symbol: 'BTCUSD', type: 'CRYPTO', dir: 'LONG', entry: 61200, exit: 63900, qty: 0.4, sl: 60000, tp: 65000, fees: 12, strategy: 0, holdMin: 4320, reviewed: true, notes: 'Held through the weekend per plan. Great risk/reward.', tags: ['swing'] },
  { daysAgo: 62, time: '10:15', symbol: 'MSFT', type: 'EQUITY', dir: 'LONG', entry: 410, exit: 417.6, qty: 15, sl: 405, tp: 425, fees: 2, strategy: 2, holdMin: 1500 },
  { daysAgo: 60, time: '13:10', symbol: 'XAUUSD', type: 'COMMODITY', dir: 'LONG', entry: 2310, exit: 2296, qty: 5, sl: null, tp: null, fees: 4, strategy: -1, holdMin: 300, notes: 'Held through news with no stop. Never again.' },
  { daysAgo: 58, time: '09:50', symbol: 'SPY', type: 'EQUITY', dir: 'LONG', entry: 521, exit: 524.5, qty: 25, sl: 517, tp: 530, fees: 2, strategy: 2, holdMin: 420 },
  { daysAgo: 56, time: '15:00', symbol: 'ETHUSD', type: 'CRYPTO', dir: 'SHORT', entry: 3350, exit: 3210, qty: 2, sl: 3420, tp: 3150, fees: 6, strategy: 1, holdMin: 900 },
  { daysAgo: 55, time: '10:40', symbol: 'AAPL', type: 'EQUITY', dir: 'LONG', entry: 190, exit: 187.4, qty: 50, sl: null, tp: null, fees: 2, strategy: -1, holdMin: 180, notes: 'Entered on impulse, no plan, no stop.' },
  { daysAgo: 52, time: '09:40', symbol: 'TSLA', type: 'EQUITY', dir: 'LONG', entry: 252, exit: 262.5, qty: 15, sl: 247, tp: 270, fees: 2, strategy: 0, holdMin: 1440 },
  { daysAgo: 50, time: '09:35', symbol: 'ES', type: 'FUTURES', dir: 'LONG', entry: 5180, exit: 5192, qty: 1, sl: 5165, tp: 5230, fees: 5, strategy: 2, holdMin: 120, notes: 'Took profit way too early, target was 5230.' },
  { daysAgo: 48, time: '08:45', symbol: 'GBPUSD', type: 'FOREX', dir: 'SHORT', entry: 1.27, exit: 1.2652, qty: 10000, sl: 1.274, tp: 1.26, fees: 3, strategy: 1, holdMin: 480 },
  { daysAgo: 46, time: '10:00', symbol: 'NVDA', type: 'EQUITY', dir: 'LONG', entry: 121, exit: 128.4, qty: 30, sl: 118, tp: 135, fees: 2, strategy: 0, holdMin: 2000, tags: ['breakout'] },
  { daysAgo: 44, time: '12:30', symbol: 'BTCUSD', type: 'CRYPTO', dir: 'LONG', entry: 66000, exit: 65200, qty: 0.3, sl: null, tp: null, fees: 10, strategy: -1, holdMin: 700, notes: 'Felt calm so skipped the stop. Bad idea.' },
  { daysAgo: 42, time: '10:20', symbol: 'SPY', type: 'OPTIONS', dir: 'LONG', entry: 3.2, exit: 4.6, qty: 3, sl: 2.5, tp: 6, fees: 4, strategy: 2, holdMin: 1700 },
  { daysAgo: 40, time: '09:55', symbol: 'AMZN', type: 'EQUITY', dir: 'LONG', entry: 178, exit: 181.5, qty: 30, sl: 174, tp: 190, fees: 2, strategy: 0, holdMin: 200, notes: 'Closed after a small pop. Left money on the table.' },
  { daysAgo: 38, time: '11:05', symbol: 'MSFT', type: 'EQUITY', dir: 'SHORT', entry: 425, exit: 431, qty: 20, sl: 429, tp: 415, fees: 2, strategy: 1, holdMin: 260 },
  { daysAgo: 36, time: '09:30', symbol: 'XAUUSD', type: 'COMMODITY', dir: 'LONG', entry: 2340, exit: 2368, qty: 4, sl: 2320, tp: 2400, fees: 4, strategy: 0, holdMin: 1900 },
  { daysAgo: 34, time: '09:32', symbol: 'AAPL', type: 'EQUITY', dir: 'LONG', entry: 195, exit: 191, qty: 60, sl: 192, tp: 203, fees: 2, strategy: 0, holdMin: 150, notes: 'Chased the gap-up open. FOMO entry.' },
  // A busy day: five trades in one session
  { daysAgo: 30, time: '09:35', symbol: 'SPY', type: 'EQUITY', dir: 'LONG', entry: 530, exit: 531, qty: 20, sl: 528, tp: 534, fees: 2, strategy: 1, holdMin: 20 },
  { daysAgo: 30, time: '10:05', symbol: 'SPY', type: 'EQUITY', dir: 'SHORT', entry: 531.5, exit: 532.2, qty: 30, sl: 533, tp: 528, fees: 2, strategy: 1, holdMin: 25 },
  { daysAgo: 30, time: '10:40', symbol: 'TSLA', type: 'EQUITY', dir: 'LONG', entry: 248, exit: 246.5, qty: 40, sl: 246, tp: 254, fees: 2, strategy: 1, holdMin: 30 },
  { daysAgo: 30, time: '11:15', symbol: 'TSLA', type: 'EQUITY', dir: 'LONG', entry: 247, exit: 245.8, qty: 70, sl: 245.5, tp: 253, fees: 2, strategy: 1, holdMin: 25, notes: 'Doubled up right after the last loss to "win it back".' },
  { daysAgo: 30, time: '13:30', symbol: 'NVDA', type: 'EQUITY', dir: 'LONG', entry: 125, exit: 126.1, qty: 20, sl: 123.5, tp: 129, fees: 2, strategy: 0, holdMin: 20 },
  { daysAgo: 26, time: '10:00', symbol: 'BTCUSD', type: 'CRYPTO', dir: 'LONG', entry: 64000, exit: 68200, qty: 0.3, sl: 62500, tp: 70000, fees: 12, strategy: 0, holdMin: 5000, tags: ['swing', 'breakout'] },
  { daysAgo: 22, time: '08:40', symbol: 'EURUSD', type: 'FOREX', dir: 'SHORT', entry: 1.092, exit: 1.087, qty: 15000, sl: 1.095, tp: 1.085, fees: 4, strategy: 1, holdMin: 720 },
  { daysAgo: 18, time: '10:10', symbol: 'AAPL', type: 'EQUITY', dir: 'LONG', entry: 201, exit: 207.5, qty: 25, sl: 197, tp: 215, fees: 2, strategy: 2, holdMin: 3000 },
  { daysAgo: 14, time: '09:45', symbol: 'ETHUSD', type: 'CRYPTO', dir: 'LONG', entry: 3100, exit: 3290, qty: 3, sl: 3000, tp: 3400, fees: 8, strategy: 0, holdMin: 2600 },
  { daysAgo: 10, time: '10:30', symbol: 'SPY', type: 'OPTIONS', dir: 'LONG', entry: 5.1, exit: 3.3, qty: 4, sl: 3.5, tp: 8, fees: 4, strategy: 2, holdMin: 600, notes: 'Sized up too much on an options play and held past the stop.' },
  { daysAgo: 7, time: '10:00', symbol: 'NVDA', type: 'EQUITY', dir: 'LONG', entry: 132, exit: 138.5, qty: 30, sl: 128, tp: 145, fees: 2, strategy: 0, holdMin: 1800, reviewed: true, notes: 'Textbook trade. Waited for the retest, sized correctly, let it run.', tags: ['breakout'] },
  { daysAgo: 4, time: '09:50', symbol: 'TSLA', type: 'EQUITY', dir: 'SHORT', entry: 262, exit: 258.5, qty: 20, sl: 266, tp: 250, fees: 2, strategy: 1, holdMin: 300 },
  { daysAgo: 2, time: '10:15', symbol: 'MSFT', type: 'EQUITY', dir: 'LONG', entry: 432.5, exit: null, qty: 20, sl: 427, tp: 445, fees: 2, strategy: 2, holdMin: 0, notes: 'Pullback to the 50 EMA in an uptrend.' },
  { daysAgo: 1, time: '14:20', symbol: 'BTCUSD', type: 'CRYPTO', dir: 'LONG', entry: 68000, exit: null, qty: 0.2, sl: 66500, tp: 72000, fees: 8, strategy: 0, holdMin: 0 },
  { daysAgo: 0, time: '08:05', symbol: 'EURUSD', type: 'FOREX', dir: 'SHORT', entry: 1.088, exit: null, qty: 10000, sl: 1.091, tp: 1.082, fees: 3, strategy: 1, holdMin: 0 },
];

// [row index (1-based as listed above), category, severity, description, lesson]
const MISTAKES: [number, MistakeCategory, Severity, string, string][] = [
  [7, 'NO_STOP_LOSS', 'HIGH', 'Held gold through a news release without any stop loss.', 'Place the stop before the entry order, every time.'],
  [10, 'NO_STOP_LOSS', 'MEDIUM', 'Impulse entry on AAPL with no stop and no plan.', 'If I cannot write down the invalidation level, I do not take the trade.'],
  [12, 'EARLY_EXIT', 'MEDIUM', 'Closed the ES long at 12 points when the target was 50.', 'Trail the stop to break-even instead of closing at the first sign of profit.'],
  [20, 'FOMO', 'MEDIUM', 'Chased AAPL after a gap-up open and bought the high.', 'Wait for the first pullback. Missing a move is cheaper than chasing it.'],
  [24, 'REVENGE_TRADE', 'CRITICAL', 'Nearly doubled position size on TSLA right after a loss.', 'After two losses in a row, step away for 30 minutes.'],
  [22, 'OVERTRADING', 'MEDIUM', 'Five trades before lunch, mostly low-conviction setups.', 'Cap the day at three A+ setups.'],
  [30, 'POSITION_SIZE', 'HIGH', 'Oversized an options position and ignored the stop on the way down.', 'Risk a fixed 1% per trade. Options size is premium at risk, not share equivalent.'],
  [15, 'EMOTIONAL', 'LOW', 'Felt overconfident after a winning streak and dropped my usual process.', 'Confidence is not an edge. Follow the checklist.'],
];

export function buildGuestData(userId: string = GUEST_USER_ID): UserData {
  const now = new Date();
  const iso = (d: Date) => d.toISOString();
  const tradeIds = ROWS.map((_, i) => `seed-trade-${i + 1}`);
  const strategyIds = STRATEGIES.map((_, i) => `seed-strategy-${i + 1}`);

  const strategies = STRATEGIES.map((s, i) => {
    const created = new Date(now.getTime() - 80 * 86400000);
    return { id: strategyIds[i], userId, ...s, createdAt: iso(created), updatedAt: iso(created) };
  });

  const trades: Trade[] = ROWS.map((r, i) => {
    const [h, m] = r.time.split(':').map(Number);
    const opened = new Date(now);
    opened.setDate(opened.getDate() - r.daysAgo);
    opened.setHours(h, m, 0, 0);

    const isClosed = r.exit !== null;
    const closed = isClosed ? new Date(opened.getTime() + r.holdMin * 60000) : null;
    const pnl = isClosed
      ? calculatePnl({ tradeType: r.type, direction: r.dir, entryPrice: r.entry, exitPrice: r.exit!, quantity: r.qty, fees: r.fees })
      : null;
    const rr = r.sl && r.tp ? calculateRiskReward(r.entry, r.sl, r.tp) : null;

    return {
      id: tradeIds[i],
      userId,
      symbol: r.symbol,
      tradeType: r.type,
      direction: r.dir,
      status: !isClosed ? 'OPEN' : r.reviewed ? 'REVIEWED' : 'CLOSED',
      entryPrice: r.entry,
      exitPrice: r.exit,
      quantity: r.qty,
      stopLoss: r.sl,
      takeProfit: r.tp,
      pnl,
      fees: r.fees,
      riskRewardRatio: rr,
      strategyId: r.strategy >= 0 ? strategyIds[r.strategy] : null,
      notes: r.notes ?? null,
      tags: r.tags ?? [],
      openedAt: iso(opened),
      closedAt: closed ? iso(closed) : null,
      reviewedAt: r.reviewed && closed ? iso(new Date(closed.getTime() + 3600000)) : null,
      createdAt: iso(opened),
      updatedAt: iso(closed ?? opened),
      images: [],
    };
  });

  const mistakes: Omit<Mistake, 'trade' | 'strategy'>[] = MISTAKES.map(([row, category, severity, description, lesson], i) => {
    const trade = trades[row - 1];
    const at = trade.closedAt ?? trade.openedAt;
    return {
      id: `seed-mistake-${i + 1}`,
      userId,
      category,
      description,
      lesson,
      severity,
      tradeId: trade.id,
      strategyId: trade.strategyId,
      createdAt: at,
      updatedAt: at,
    };
  });

  return { trades, strategies, mistakes };
}
