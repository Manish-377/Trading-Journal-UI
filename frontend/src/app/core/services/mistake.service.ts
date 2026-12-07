import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Mistake, CreateMistakePayload, UpdateMistakePayload, MistakeStats } from '../models/mistake.model';
import { apiError, clone, newId, run } from '../storage/api-error';
import { LocalDbService } from '../storage/local-db.service';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class MistakeService {
  constructor(private db: LocalDbService, private auth: AuthService) {}

  getAll(params?: { category?: string; severity?: string; tradeId?: string; strategyId?: string }): Observable<Mistake[]> {
    return run(() =>
      this.data()
        .mistakes.filter(
          (m) =>
            (!params?.category || m.category === params.category) &&
            (!params?.severity || m.severity === params.severity) &&
            (!params?.tradeId || m.tradeId === params.tradeId) &&
            (!params?.strategyId || m.strategyId === params.strategyId),
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((m) => this.hydrate(m)),
    );
  }

  getOne(id: string): Observable<Mistake> {
    return run(() => this.hydrate(this.find(id)));
  }

  getStats(): Observable<MistakeStats> {
    return run(() => {
      const mistakes = this.data().mistakes;
      const count = <K extends 'category' | 'severity'>(key: K) => {
        const counts = new Map<string, number>();
        mistakes.forEach((m) => counts.set(m[key], (counts.get(m[key]) ?? 0) + 1));
        return [...counts.entries()].sort((a, b) => b[1] - a[1]);
      };
      return {
        total: mistakes.length,
        byCategory: count('category').map(([category, n]) => ({ category, _count: { id: n } })) as MistakeStats['byCategory'],
        bySeverity: count('severity').map(([severity, n]) => ({ severity, _count: { id: n } })) as MistakeStats['bySeverity'],
      };
    });
  }

  create(payload: CreateMistakePayload): Observable<Mistake> {
    return run(() => {
      const now = new Date().toISOString();
      const mistake = {
        id: newId(),
        userId: this.auth.requireUserId(),
        category: payload.category,
        description: payload.description,
        lesson: payload.lesson ?? null,
        severity: payload.severity ?? 'MEDIUM',
        tradeId: payload.tradeId ?? null,
        strategyId: payload.strategyId ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.data().mistakes.push(mistake);
      this.save();
      return this.hydrate(mistake);
    });
  }

  update(id: string, payload: UpdateMistakePayload): Observable<Mistake> {
    return run(() => {
      const mistake = this.find(id);
      Object.assign(mistake, payload, { updatedAt: new Date().toISOString() });
      this.save();
      return this.hydrate(mistake);
    });
  }

  delete(id: string): Observable<{ message: string }> {
    return run(() => {
      this.find(id);
      const data = this.data();
      data.mistakes = data.mistakes.filter((m) => m.id !== id);
      this.save();
      return { message: 'Mistake deleted' };
    });
  }

  private data() {
    return this.db.getData(this.auth.requireUserId());
  }

  private save() {
    this.db.save(this.auth.requireUserId());
  }

  private find(id: string) {
    const mistake = this.data().mistakes.find((m) => m.id === id);
    if (!mistake) throw apiError(404, 'Mistake not found');
    return mistake;
  }

  private hydrate(m: ReturnType<MistakeService['find']>): Mistake {
    const data = this.data();
    const trade = m.tradeId ? data.trades.find((t) => t.id === m.tradeId) : undefined;
    const strategy = m.strategyId ? data.strategies.find((s) => s.id === m.strategyId) : undefined;
    return clone({
      ...m,
      trade: trade ? { id: trade.id, symbol: trade.symbol } : null,
      strategy: strategy ? { id: strategy.id, name: strategy.name } : null,
    });
  }
}
