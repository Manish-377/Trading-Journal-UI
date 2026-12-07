import { apiError } from '../storage/api-error';

export type TradeStatus = 'OPEN' | 'CLOSED' | 'REVIEWED';

const TRANSITIONS: Record<TradeStatus, TradeStatus[]> = {
  OPEN: ['CLOSED'],
  CLOSED: ['REVIEWED'],
  REVIEWED: [],
};

export class TradeStateMachine {
  static canTransition(from: TradeStatus, to: TradeStatus): boolean {
    return TRANSITIONS[from].includes(to);
  }

  static transition(current: TradeStatus, target: TradeStatus): TradeStatus {
    if (!this.canTransition(current, target)) {
      throw apiError(400, `Cannot transition from ${current} to ${target}`);
    }
    return target;
  }
}
