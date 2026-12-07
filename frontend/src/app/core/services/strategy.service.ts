import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Strategy, CreateStrategyPayload, UpdateStrategyPayload } from '../models/strategy.model';
import { apiError, clone, newId, run } from '../storage/api-error';
import { LocalDbService } from '../storage/local-db.service';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class StrategyService {
  constructor(private db: LocalDbService, private auth: AuthService) {}

  getAll(activeOnly?: boolean): Observable<Strategy[]> {
    return run(() => {
      const data = this.data();
      return data.strategies
        .filter((s) => activeOnly === undefined || s.isActive === activeOnly)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((s) => this.withCounts(s.id));
    });
  }

  getOne(id: string): Observable<Strategy> {
    return run(() => this.withCounts(this.find(id).id));
  }

  create(payload: CreateStrategyPayload): Observable<Strategy> {
    return run(() => {
      const data = this.data();
      this.assertUniqueName(payload.name);
      const now = new Date().toISOString();
      const strategy = {
        id: newId(),
        userId: this.auth.requireUserId(),
        name: payload.name,
        description: payload.description ?? null,
        rules: payload.rules ?? [],
        tags: payload.tags ?? [],
        isActive: payload.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      };
      data.strategies.push(strategy);
      this.save();
      return this.withCounts(strategy.id);
    });
  }

  update(id: string, payload: UpdateStrategyPayload): Observable<Strategy> {
    return run(() => {
      const strategy = this.find(id);
      if (payload.name !== undefined && payload.name !== strategy.name) this.assertUniqueName(payload.name);
      Object.assign(strategy, payload, { updatedAt: new Date().toISOString() });
      this.save();
      return this.withCounts(id);
    });
  }

  delete(id: string): Observable<{ message: string }> {
    return run(() => {
      this.find(id);
      const data = this.data();
      data.strategies = data.strategies.filter((s) => s.id !== id);
      data.trades.forEach((t) => t.strategyId === id && (t.strategyId = null));
      data.mistakes.forEach((m) => m.strategyId === id && (m.strategyId = null));
      this.save();
      return { message: 'Strategy deleted' };
    });
  }

  private data() {
    return this.db.getData(this.auth.requireUserId());
  }

  private save() {
    this.db.save(this.auth.requireUserId());
  }

  private find(id: string) {
    const strategy = this.data().strategies.find((s) => s.id === id);
    if (!strategy) throw apiError(404, 'Strategy not found');
    return strategy;
  }

  private assertUniqueName(name: string) {
    if (this.data().strategies.some((s) => s.name === name)) {
      throw apiError(409, `Strategy "${name}" already exists`);
    }
  }

  private withCounts(id: string): Strategy {
    const data = this.data();
    const strategy = data.strategies.find((s) => s.id === id)!;
    return clone({
      ...strategy,
      _count: {
        trades: data.trades.filter((t) => t.strategyId === id).length,
        mistakes: data.mistakes.filter((m) => m.strategyId === id).length,
      },
    });
  }
}
