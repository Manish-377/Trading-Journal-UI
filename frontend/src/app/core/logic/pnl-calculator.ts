export type TradeType = 'EQUITY' | 'OPTIONS' | 'FUTURES' | 'FOREX' | 'CRYPTO' | 'COMMODITY' | 'INDEX';
export type Direction = 'LONG' | 'SHORT';

export const TRADE_TYPES: TradeType[] = ['EQUITY', 'OPTIONS', 'FUTURES', 'FOREX', 'CRYPTO', 'COMMODITY', 'INDEX'];
export const DIRECTIONS: Direction[] = ['LONG', 'SHORT'];

export interface PnLInput {
  tradeType: TradeType;
  direction: Direction;
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  fees: number;
}

// Strategy Pattern: each trade type supplies its own contract multiplier.
interface PnLCalculator {
  calculate(input: PnLInput): number;
}

class MultiplierCalculator implements PnLCalculator {
  constructor(private readonly multiplier: number) {}

  calculate({ direction, entryPrice, exitPrice, quantity, fees }: PnLInput): number {
    const move = direction === 'LONG' ? exitPrice - entryPrice : entryPrice - exitPrice;
    return Math.round((move * quantity * this.multiplier - fees) * 100) / 100;
  }
}

const simple = new MultiplierCalculator(1);

const CALCULATORS: Record<TradeType, PnLCalculator> = {
  EQUITY: simple,
  OPTIONS: new MultiplierCalculator(100), // standard options contract
  FUTURES: new MultiplierCalculator(50), // e.g. ES mini
  FOREX: simple,
  CRYPTO: simple,
  COMMODITY: simple,
  INDEX: simple,
};

export function calculatePnl(input: PnLInput): number {
  return CALCULATORS[input.tradeType].calculate(input);
}

export function calculateRiskReward(entry: number, stopLoss: number, takeProfit: number): number | null {
  const risk = Math.abs(entry - stopLoss);
  const reward = Math.abs(takeProfit - entry);
  return risk > 0 ? Math.round((reward / risk) * 100) / 100 : null;
}
