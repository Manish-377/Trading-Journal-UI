import { asapScheduler, defer, Observable, of } from 'rxjs';
import { observeOn } from 'rxjs/operators';

/** Same shape components already read from HTTP errors: `err.error?.message`. */
export interface ApiError {
  status: number;
  error: { message: string };
}

export function apiError(status: number, message: string): ApiError {
  return { status, error: { message } };
}

/** Runs a synchronous operation lazily and emits its result (or thrown ApiError) asynchronously. */
export function run<T>(fn: () => T): Observable<T> {
  return defer(() => of(fn())).pipe(observeOn(asapScheduler));
}

export function clone<T>(value: T): T {
  return structuredClone(value);
}

export function newId(): string {
  return crypto.randomUUID();
}
