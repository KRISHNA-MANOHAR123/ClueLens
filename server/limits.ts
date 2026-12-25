export class RateLimitError extends Error {
  readonly status = 429;
  readonly retryAfterSeconds: number;
  readonly scope: 'ip' | 'global' | 'lockout';

  constructor(scope: 'ip' | 'global' | 'lockout', retryAfterSeconds: number) {
    super(
      scope === 'lockout'
        ? 'Too many repeated limit violations from your connection. Temporarily locked out — please wait before trying again.'
        : scope === 'ip'
          ? 'Rate limit reached for your connection. Please wait a minute and try again.'
          : 'Global model request limit reached. Please wait a minute and try again.',
    );
    this.name = 'RateLimitError';
    this.scope = scope;
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}

export class QueueBusyError extends Error {
  readonly status = 503;

  constructor(message = 'Model server is busy. Please try again shortly.') {
    super(message);
    this.name = 'QueueBusyError';
  }
}

export class ModelTimeoutError extends Error {
  readonly status = 504;

  constructor(message = 'The model timed out before returning an answer.') {
    super(message);
    this.name = 'ModelTimeoutError';
  }
}

export interface RateLimiterOptions {
  windowMs: number;
  maxPerIp: number;
  maxGlobal: number;
  lockoutAfterViolations?: number;
  lockoutMs?: number;
  now?: () => number;
}

export class ModelRateLimiter {
  private readonly windowMs: number;
  private readonly maxPerIp: number;
  private readonly maxGlobal: number;
  private readonly lockoutAfterViolations: number;
  private readonly lockoutMs: number;
  private readonly now: () => number;
  private readonly ipTimestamps = new Map<string, number[]>();
  private readonly ipViolations = new Map<string, number[]>();
  private readonly ipLockoutUntil = new Map<string, number>();
  private globalTimestamps: number[] = [];

  constructor(options: RateLimiterOptions) {
    this.windowMs = options.windowMs;
    this.maxPerIp = options.maxPerIp;
    this.maxGlobal = options.maxGlobal;
    this.lockoutAfterViolations = options.lockoutAfterViolations ?? 5;
    this.lockoutMs = options.lockoutMs ?? 5 * 60_000;
    this.now = options.now ?? (() => Date.now());
  }

  private prune(timestamps: number[], cutoff: number): number[] {
    let idx = 0;
    while (idx < timestamps.length && timestamps[idx] <= cutoff) {
      idx += 1;
    }
    return idx === 0 ? timestamps : timestamps.slice(idx);
  }

  private pruneStaleIps(cutoff: number, current: number): void {
    if (this.ipTimestamps.size < 256 && this.ipLockoutUntil.size < 256) return;
    for (const [key, list] of this.ipTimestamps.entries()) {
      const pruned = this.prune(list, cutoff);
      if (pruned.length === 0) {
        this.ipTimestamps.delete(key);
      } else {
        this.ipTimestamps.set(key, pruned);
      }
    }
    for (const [key, until] of this.ipLockoutUntil.entries()) {
      if (until <= current) {
        this.ipLockoutUntil.delete(key);
      }
    }
    const violationCutoff = current - this.windowMs * 2;
    for (const [key, list] of this.ipViolations.entries()) {
      const pruned = this.prune(list, violationCutoff);
      if (pruned.length === 0) {
        this.ipViolations.delete(key);
      } else {
        this.ipViolations.set(key, pruned);
      }
    }
  }

  private recordViolation(ipKey: string, current: number): number | null {
    const violationCutoff = current - this.windowMs * 2;
    const recent = this.prune(this.ipViolations.get(ipKey) ?? [], violationCutoff);
    recent.push(current);
    if (recent.length >= this.lockoutAfterViolations) {
      const lockedUntil = current + this.lockoutMs;
      this.ipLockoutUntil.set(ipKey, lockedUntil);
      this.ipViolations.delete(ipKey);
      return (lockedUntil - current) / 1000;
    }
    this.ipViolations.set(ipKey, recent);
    return null;
  }

  consume(ipKey: string): void {
    const current = this.now();
    const cutoff = current - this.windowMs;

    const lockedUntil = this.ipLockoutUntil.get(ipKey);
    if (lockedUntil !== undefined) {
      if (current < lockedUntil) {
        throw new RateLimitError('lockout', (lockedUntil - current) / 1000);
      }
      this.ipLockoutUntil.delete(ipKey);
    }

    this.globalTimestamps = this.prune(this.globalTimestamps, cutoff);
    if (this.globalTimestamps.length >= this.maxGlobal) {
      const oldest = this.globalTimestamps[0];
      const retrySec = (oldest + this.windowMs - current) / 1000;
      throw new RateLimitError('global', retrySec);
    }

    const existingIp = this.prune(this.ipTimestamps.get(ipKey) ?? [], cutoff);
    if (existingIp.length >= this.maxPerIp) {
      this.ipTimestamps.set(ipKey, existingIp);
      const lockoutSec = this.recordViolation(ipKey, current);
      if (lockoutSec !== null) {
        throw new RateLimitError('lockout', lockoutSec);
      }
      const oldest = existingIp[0];
      const retrySec = (oldest + this.windowMs - current) / 1000;
      throw new RateLimitError('ip', retrySec);
    }

    existingIp.push(current);
    this.ipTimestamps.set(ipKey, existingIp);
    this.globalTimestamps.push(current);
    this.pruneStaleIps(cutoff, current);
  }
}

export interface ConcurrencyQueueOptions {
  maxConcurrent: number;
  maxQueueSize: number;
  queueTimeoutMs: number;
  callTimeoutMs: number;
}

interface QueuedTask {
  start: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class BoundedConcurrencyQueue {
  private readonly maxConcurrent: number;
  private readonly maxQueueSize: number;
  private readonly queueTimeoutMs: number;
  private readonly callTimeoutMs: number;
  private activeCount = 0;
  private readonly queue: QueuedTask[] = [];

  constructor(options: ConcurrencyQueueOptions) {
    this.maxConcurrent = options.maxConcurrent;
    this.maxQueueSize = options.maxQueueSize;
    this.queueTimeoutMs = options.queueTimeoutMs;
    this.callTimeoutMs = options.callTimeoutMs;
  }

  get stats(): { active: number; queued: number } {
    return { active: this.activeCount, queued: this.queue.length };
  }

  private acquireSlot(): Promise<void> {
    if (this.activeCount < this.maxConcurrent) {
      this.activeCount += 1;
      return Promise.resolve();
    }
    if (this.queue.length >= this.maxQueueSize) {
      return Promise.reject(
        new QueueBusyError('Too many puzzles are queued right now. Please try again shortly.'),
      );
    }
    return new Promise<void>((resolve, reject) => {
      const entry: QueuedTask = {
        start: () => {
          clearTimeout(entry.timer);
          this.activeCount += 1;
          resolve();
        },
        reject,
        timer: setTimeout(() => {
          const index = this.queue.indexOf(entry);
          if (index !== -1) {
            this.queue.splice(index, 1);
          }
          reject(
            new QueueBusyError('Request waited too long in queue. Please try again.'),
          );
        }, this.queueTimeoutMs),
      };
      this.queue.push(entry);
    });
  }

  private releaseSlot(): void {
    this.activeCount = Math.max(0, this.activeCount - 1);
    const next = this.queue.shift();
    if (next) {
      next.start();
    }
  }

  async run<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> {
    await this.acquireSlot();
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new ModelTimeoutError());
        }, this.callTimeoutMs);
      });

      return await Promise.race([task(controller.signal), timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
      this.releaseSlot();
    }
  }
}
