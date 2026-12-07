import { Injectable } from '@angular/core';
import { Mistake } from '../models/mistake.model';
import { Strategy } from '../models/strategy.model';
import { Trade } from '../models/trade.model';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  salt: string;
  hash: string;
}

export interface UserData {
  trades: Trade[];
  strategies: Omit<Strategy, '_count'>[];
  mistakes: Omit<Mistake, 'trade' | 'strategy'>[];
}

const DB_NAME = 'trade-journal';
const STORE = 'kv';
const USERS_KEY = 'users';
const dataKey = (userId: string) => `data:${userId}`;

/**
 * Browser-local persistence. Everything is kept in memory for synchronous access and
 * written through to IndexedDB (falls back to memory-only if IndexedDB is unavailable).
 */
@Injectable({ providedIn: 'root' })
export class LocalDbService {
  private idb: IDBDatabase | null = null;
  private users: UserRecord[] = [];
  private data = new Map<string, UserData>();

  async init(): Promise<void> {
    try {
      this.idb = await this.open();
      const entries = await this.readAll();
      this.users = (entries.get(USERS_KEY) as UserRecord[]) ?? [];
      for (const [key, value] of entries) {
        if (key.startsWith('data:')) this.data.set(key.slice(5), value as UserData);
      }
    } catch (err) {
      console.warn('IndexedDB unavailable, data will not persist across reloads.', err);
    }
  }

  findUserByEmail(email: string): UserRecord | undefined {
    return this.users.find((u) => u.email === email);
  }

  findUserById(id: string): UserRecord | undefined {
    return this.users.find((u) => u.id === id);
  }

  addUser(user: UserRecord): void {
    this.users.push(user);
    this.put(USERS_KEY, this.users);
  }

  getData(userId: string): UserData {
    let d = this.data.get(userId);
    if (!d) {
      d = { trades: [], strategies: [], mistakes: [] };
      this.data.set(userId, d);
    }
    return d;
  }

  setData(userId: string, data: UserData): void {
    this.data.set(userId, data);
    this.save(userId);
  }

  save(userId: string): void {
    this.put(dataKey(userId), this.getData(userId));
  }

  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  private readAll(): Promise<Map<string, unknown>> {
    return new Promise((resolve, reject) => {
      const out = new Map<string, unknown>();
      const req = this.idb!.transaction(STORE).objectStore(STORE).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          out.set(String(cursor.key), cursor.value);
          cursor.continue();
        } else {
          resolve(out);
        }
      };
      req.onerror = () => reject(req.error);
    });
  }

  private put(key: string, value: unknown): void {
    if (!this.idb) return;
    try {
      const tx = this.idb.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(structuredClone(value), key);
      tx.onerror = () => console.warn('Failed to persist data', tx.error);
    } catch (err) {
      console.warn('Failed to persist data', err);
    }
  }
}
