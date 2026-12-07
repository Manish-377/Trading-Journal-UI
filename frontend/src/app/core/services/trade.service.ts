import { Injectable } from '@angular/core';
import { defer, from, Observable } from 'rxjs';
import { Trade, TradeImage, TradeListResponse, CreateTradePayload } from '../models/trade.model';
import { calculatePnl, calculateRiskReward, DIRECTIONS, TRADE_TYPES } from '../logic/pnl-calculator';
import { TradeStateMachine } from '../logic/trade-state-machine';
import { analyzeTrades, TradeMistakeSuggestion } from '../logic/trade-analysis';
import { apiError, clone, newId, run } from '../storage/api-error';
import { LocalDbService } from '../storage/local-db.service';
import { AuthService } from './auth.service';

const MAX_IMAGE_EDGE = 1280;

/** Downscales screenshots so many of them fit comfortably in browser storage. */
async function toCompressedDataUrl(file: File): Promise<{ dataUrl: string; mimeType: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.8), mimeType: 'image/jpeg' };
}

@Injectable({ providedIn: 'root' })
export class TradeService {
  constructor(private db: LocalDbService, private auth: AuthService) {}

  getAll(filters?: Record<string, string>): Observable<TradeListResponse> {
    return run(() => {
      const page = parseInt(filters?.['page'] || '1');
      const limit = parseInt(filters?.['limit'] || '20');

      const matches = this.trades()
        .filter(
          (t) =>
            (!filters?.['status'] || t.status === filters['status']) &&
            (!filters?.['tradeType'] || t.tradeType === filters['tradeType']) &&
            (!filters?.['symbol'] || t.symbol === filters['symbol'].toUpperCase()) &&
            (!filters?.['strategyId'] || t.strategyId === filters['strategyId']) &&
            (!filters?.['from'] || new Date(t.openedAt) >= new Date(filters['from'])) &&
            (!filters?.['to'] || new Date(t.openedAt) <= new Date(filters['to'])),
        )
        .sort((a, b) => b.openedAt.localeCompare(a.openedAt));

      return clone({
        data: matches.slice((page - 1) * limit, page * limit),
        meta: { total: matches.length, page, limit, totalPages: Math.ceil(matches.length / limit) },
      });
    });
  }

  getOne(id: string): Observable<Trade> {
    return run(() => clone(this.find(id)));
  }

  create(payload: CreateTradePayload): Observable<Trade> {
    return run(() => clone(this.createTrade(payload)));
  }

  update(id: string, payload: Partial<CreateTradePayload>): Observable<Trade> {
    return run(() => {
      const trade = this.find(id);

      const entryPrice = payload.entryPrice ?? trade.entryPrice;
      const exitPrice = payload.exitPrice ?? (trade.exitPrice || undefined);
      const stopLoss = payload.stopLoss ?? (trade.stopLoss || undefined);
      const takeProfit = payload.takeProfit ?? (trade.takeProfit || undefined);

      let pnl = trade.pnl;
      if (exitPrice) {
        pnl = calculatePnl({
          tradeType: trade.tradeType,
          direction: trade.direction,
          entryPrice,
          exitPrice,
          quantity: payload.quantity ?? trade.quantity,
          fees: payload.fees ?? trade.fees,
        });
      }
      const riskRewardRatio = stopLoss && takeProfit ? calculateRiskReward(entryPrice, stopLoss, takeProfit) : trade.riskRewardRatio;

      const { openedAt: _ignored, ...fields } = payload;
      Object.assign(trade, fields, { pnl, riskRewardRatio, updatedAt: new Date().toISOString() });
      this.save();
      return clone(trade);
    });
  }

  close(id: string, exitPrice: number, closedAt?: string): Observable<Trade> {
    return run(() => {
      const trade = this.find(id);
      trade.status = TradeStateMachine.transition(trade.status, 'CLOSED');
      trade.exitPrice = exitPrice;
      trade.pnl = calculatePnl({
        tradeType: trade.tradeType,
        direction: trade.direction,
        entryPrice: trade.entryPrice,
        exitPrice,
        quantity: trade.quantity,
        fees: trade.fees,
      });
      trade.closedAt = closedAt ? new Date(closedAt).toISOString() : new Date().toISOString();
      trade.updatedAt = new Date().toISOString();
      this.save();
      return clone(trade);
    });
  }

  review(id: string, notes?: string): Observable<Trade> {
    return run(() => {
      const trade = this.find(id);
      trade.status = TradeStateMachine.transition(trade.status, 'REVIEWED');
      trade.notes = notes ?? trade.notes;
      trade.reviewedAt = new Date().toISOString();
      trade.updatedAt = trade.reviewedAt;
      this.save();
      return clone(trade);
    });
  }

  delete(id: string): Observable<{ message: string }> {
    return run(() => {
      this.find(id);
      const data = this.db.getData(this.auth.requireUserId());
      data.trades = data.trades.filter((t) => t.id !== id);
      data.mistakes.forEach((m) => m.tradeId === id && (m.tradeId = null));
      this.save();
      return { message: 'Trade deleted' };
    });
  }

  uploadImage(tradeId: string, file: File): Observable<TradeImage> {
    return defer(() => from(this.addImage(tradeId, file)));
  }

  deleteImage(tradeId: string, imageId: string): Observable<{ message: string }> {
    return run(() => {
      const trade = this.find(tradeId);
      if (!trade.images.some((i) => i.id === imageId)) throw apiError(404, 'Image not found');
      trade.images = trade.images.filter((i) => i.id !== imageId);
      this.save();
      return { message: 'Image deleted' };
    });
  }

  getInsights(): Observable<TradeMistakeSuggestion[]> {
    return run(() => analyzeTrades(this.trades()));
  }

  importTrades(trades: any[]): Observable<{ imported: number; failed: number; errors: string[] }> {
    return run(() => {
      const result = { imported: 0, failed: 0, errors: [] as string[] };
      trades.forEach((row, i) => {
        try {
          this.createTrade(row);
          result.imported++;
        } catch (err: any) {
          result.failed++;
          result.errors.push(`Row ${i + 1}: ${err?.error?.message || err?.message || 'Unknown error'}`);
        }
      });
      return result;
    });
  }

  private createTrade(dto: CreateTradePayload): Trade {
    if (!dto.symbol?.trim()) throw apiError(400, 'Symbol is required');
    if (!TRADE_TYPES.includes(dto.tradeType)) throw apiError(400, 'Invalid trade type');
    if (!DIRECTIONS.includes(dto.direction)) throw apiError(400, 'Invalid direction');
    if (!(dto.entryPrice > 0)) throw apiError(400, 'Entry price must be a positive number');
    if (!(dto.quantity > 0)) throw apiError(400, 'Quantity must be a positive number');
    if (!dto.openedAt || isNaN(new Date(dto.openedAt).getTime())) throw apiError(400, 'Invalid open date');

    const fees = dto.fees || 0;
    const closed = !!dto.exitPrice;
    const now = new Date().toISOString();

    const trade: Trade = {
      id: newId(),
      userId: this.auth.requireUserId(),
      symbol: dto.symbol.trim().toUpperCase(),
      tradeType: dto.tradeType,
      direction: dto.direction,
      status: closed ? 'CLOSED' : 'OPEN',
      entryPrice: dto.entryPrice,
      exitPrice: dto.exitPrice ?? null,
      quantity: dto.quantity,
      stopLoss: dto.stopLoss ?? null,
      takeProfit: dto.takeProfit ?? null,
      pnl: closed
        ? calculatePnl({
            tradeType: dto.tradeType,
            direction: dto.direction,
            entryPrice: dto.entryPrice,
            exitPrice: dto.exitPrice!,
            quantity: dto.quantity,
            fees,
          })
        : null,
      fees,
      riskRewardRatio: dto.stopLoss && dto.takeProfit ? calculateRiskReward(dto.entryPrice, dto.stopLoss, dto.takeProfit) : null,
      strategyId: dto.strategyId ?? null,
      notes: dto.notes ?? null,
      tags: dto.tags ?? [],
      openedAt: new Date(dto.openedAt).toISOString(),
      closedAt: dto.closedAt ? new Date(dto.closedAt).toISOString() : null,
      reviewedAt: null,
      createdAt: now,
      updatedAt: now,
      images: [],
    };

    this.trades().push(trade);
    this.save();
    return trade;
  }

  private async addImage(tradeId: string, file: File): Promise<TradeImage> {
    const trade = this.find(tradeId);
    const { dataUrl, mimeType } = await toCompressedDataUrl(file);
    const image: TradeImage = {
      id: newId(),
      tradeId,
      filePath: dataUrl,
      originalName: file.name,
      mimeType,
      fileSize: Math.round(dataUrl.length * 0.75),
      createdAt: new Date().toISOString(),
    };
    trade.images.push(image);
    this.save();
    return clone(image);
  }

  private trades(): Trade[] {
    return this.db.getData(this.auth.requireUserId()).trades;
  }

  private save() {
    this.db.save(this.auth.requireUserId());
  }

  private find(id: string): Trade {
    const trade = this.trades().find((t) => t.id === id);
    if (!trade) throw apiError(404, 'Trade not found');
    return trade;
  }
}
