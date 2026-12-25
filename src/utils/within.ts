import { setTimeout as wait } from "node:timers/promises";

/** The promise's value, or undefined if it fails or takes longer than `ms`. */
export function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([promise.catch(() => undefined), wait(ms, undefined, { ref: false })]);
}
