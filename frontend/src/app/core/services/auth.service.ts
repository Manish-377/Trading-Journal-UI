import { Injectable, signal, computed } from '@angular/core';
import { Router } from '@angular/router';
import { defer, from, Observable } from 'rxjs';
import { User } from '../models/user.model';
import { apiError, newId } from '../storage/api-error';
import { LocalDbService } from '../storage/local-db.service';
import { buildGuestData, GUEST_USER_ID } from '../data/guest-seed';

const SESSION_KEY = 'tj_session';
const PBKDF2_ITERATIONS = 100_000;

const GUEST_USER: User = {
  id: GUEST_USER_ID,
  email: 'guest@tradejournal.demo',
  name: 'Guest Trader',
  isGuest: true,
};

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function hashPassword(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key,
    256,
  );
  return toBase64(new Uint8Array(bits));
}

/** Accounts live only in this browser (IndexedDB); there is no server. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly sessionUserId = signal<string | null>(localStorage.getItem(SESSION_KEY));

  readonly user = computed<User | null>(() => {
    const id = this.sessionUserId();
    if (!id) return null;
    if (id === GUEST_USER_ID) return GUEST_USER;
    const record = this.db.findUserById(id);
    return record ? { id: record.id, email: record.email, name: record.name } : null;
  });
  readonly isAuthenticated = computed(() => !!this.user());

  constructor(private db: LocalDbService, private router: Router) {}

  /** Id of the signed-in user; data services call this to scope every read and write. */
  requireUserId(): string {
    const user = this.user();
    if (!user) throw apiError(401, 'Not signed in');
    return user.id;
  }

  signup(email: string, password: string, name: string): Observable<User> {
    return defer(() => from(this.doSignup(email, password, name)));
  }

  login(email: string, password: string): Observable<User> {
    return defer(() => from(this.doLogin(email, password)));
  }

  /** Opens the demo account with freshly seeded sample data. */
  loginAsGuest(): Observable<User> {
    return defer(() => {
      this.db.setData(GUEST_USER_ID, buildGuestData());
      this.startSession(GUEST_USER_ID);
      return from(Promise.resolve(GUEST_USER));
    });
  }

  logout(): void {
    localStorage.removeItem(SESSION_KEY);
    this.sessionUserId.set(null);
    this.router.navigate(['/login']);
  }

  private async doSignup(email: string, password: string, name: string): Promise<User> {
    const normalized = email.trim().toLowerCase();
    if (this.db.findUserByEmail(normalized) || normalized === GUEST_USER.email) {
      throw apiError(409, 'An account with this email already exists in this browser');
    }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const record = {
      id: newId(),
      email: normalized,
      name: name.trim(),
      salt: toBase64(salt),
      hash: await hashPassword(password, salt),
    };
    this.db.addUser(record);
    this.startSession(record.id);
    return { id: record.id, email: record.email, name: record.name };
  }

  private async doLogin(email: string, password: string): Promise<User> {
    const record = this.db.findUserByEmail(email.trim().toLowerCase());
    const invalid = apiError(401, 'Invalid email or password');
    if (!record) throw invalid;
    if ((await hashPassword(password, fromBase64(record.salt))) !== record.hash) throw invalid;
    this.startSession(record.id);
    return { id: record.id, email: record.email, name: record.name };
  }

  private startSession(userId: string): void {
    localStorage.setItem(SESSION_KEY, userId);
    this.sessionUserId.set(userId);
  }
}
