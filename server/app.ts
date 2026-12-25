import fs from 'node:fs/promises';
import path from 'node:path';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import helmet from 'helmet';
import {
  BoundedConcurrencyQueue,
  ModelRateLimiter,
  ModelTimeoutError,
  QueueBusyError,
  RateLimitError,
} from './limits.ts';
import {
  GradioModelCaller,
  ModelAuthError,
  ModelConfigError,
  ModelUpstreamError,
  readGradioConfigFromEnv,
  resolveGradioProbeBaseUrl,
} from './gradioClient.ts';
import {
  resultsFileSchema,
  solveRequestSchema,
  validateAndCapModelOutput,
  type ValidatedModelOutput,
} from './validation.ts';

export type ModelCallFn = (
  puzzle: string,
  signal: AbortSignal,
) => Promise<ValidatedModelOutput>;

export interface CreateAppOptions {
  isDev?: boolean;
  enforceHttps?: boolean;
  trustProxy?: number | string | boolean;
  allowedOrigins?: string[];
  allowedHosts?: string[];
  resultsFilePath?: string;
  rateLimiter?: ModelRateLimiter;
  readRateLimiter?: ModelRateLimiter;
  concurrencyQueue?: BoundedConcurrencyQueue;
  callModel?: ModelCallFn;
  isModelConfigured?: () => boolean;
  isModelReachable?: () => Promise<boolean>;
  silentLogs?: boolean;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseTrustProxy(
  raw: string | undefined,
): number | string | boolean {
  const trimmed = (raw ?? '1').trim().toLowerCase();
  if (trimmed === 'false' || trimmed === '0') return false;
  if (trimmed === 'loopback') return 'loopback';
  const num = Number.parseInt(trimmed, 10);
  if (Number.isFinite(num) && num >= 1 && num <= 5) return num;
  return 1;
}

function extractOrigin(urlCandidate: string | undefined): string | null {
  if (!urlCandidate) return null;
  try {
    return new URL(urlCandidate.trim()).origin;
  } catch {
    return null;
  }
}

const SAFE_HOST_PATTERN = /^[a-z0-9.-]+(?::\d{1,5})?$/i;
const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function normalizeAllowedHost(candidate: string | undefined): string | null {
  if (!candidate) return null;
  const trimmed = candidate.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.includes('://')) {
    try {
      const parsed = new URL(trimmed);
      return SAFE_HOST_PATTERN.test(parsed.host) ? parsed.host.toLowerCase() : null;
    } catch {
      return null;
    }
  }
  return SAFE_HOST_PATTERN.test(trimmed) ? trimmed : null;
}

function sanitizeRedirectPath(rawUrl: string): string {
  if (!rawUrl || !rawUrl.startsWith('/')) return '/';
  if (rawUrl.startsWith('//') || rawUrl.includes('\\') || /[\u0000-\u001F\u007F]/.test(rawUrl)) {
    return '/';
  }
  return rawUrl;
}

function hasForbiddenObjectKey(value: unknown, depth = 0): boolean {
  if (depth > 16 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenObjectKey(item, depth + 1));
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) return true;
    if (hasForbiddenObjectKey(obj[key], depth + 1)) return true;
  }
  return false;
}

function isLocalHostname(hostHeader: string | undefined): boolean {
  const host = (hostHeader ?? '').toLowerCase().split(':')[0];
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function createApp(options: CreateAppOptions = {}): Express {
  const isDev = options.isDev ?? process.env.NODE_ENV !== 'production';
  const enforceHttps = options.enforceHttps ?? !isDev;
  const trustProxy =
    options.trustProxy !== undefined
      ? options.trustProxy
      : parseTrustProxy(process.env.TRUST_PROXY);

  const projectRoot = process.cwd();
  const resolvedResultsPath = path.resolve(
    options.resultsFilePath ?? path.join(projectRoot, 'results.json'),
  );

  const rateLimiter =
    options.rateLimiter ??
    new ModelRateLimiter({
      windowMs: 60_000,
      maxPerIp: parsePositiveInt(process.env.RATE_LIMIT_PER_IP, 10),
      maxGlobal: parsePositiveInt(process.env.RATE_LIMIT_GLOBAL, 60),
    });

  const readRateLimiter =
    options.readRateLimiter ??
    new ModelRateLimiter({
      windowMs: 60_000,
      maxPerIp: parsePositiveInt(process.env.READ_RATE_LIMIT_PER_IP, 300),
      maxGlobal: parsePositiveInt(process.env.READ_RATE_LIMIT_GLOBAL, 1500),
      lockoutAfterViolations: 20,
      lockoutMs: 30_000,
    });

  const concurrencyQueue =
    options.concurrencyQueue ??
    new BoundedConcurrencyQueue({
      maxConcurrent: parsePositiveInt(process.env.MAX_CONCURRENT_CALLS, 2),
      maxQueueSize: parsePositiveInt(process.env.MAX_QUEUE_SIZE, 4),
      queueTimeoutMs: parsePositiveInt(process.env.QUEUE_TIMEOUT_MS, 15_000),
      callTimeoutMs: parsePositiveInt(process.env.MODEL_TIMEOUT_MS, 120_000),
    });

  const defaultGradioCaller = new GradioModelCaller();
  const callModel: ModelCallFn =
    options.callModel ??
    ((puzzle, signal) => defaultGradioCaller.solve(puzzle, signal));

  const checkModelConfigured =
    options.isModelConfigured ??
    (() => {
      try {
        return readGradioConfigFromEnv() !== null;
      } catch {
        return false;
      }
    });

  let reachableCache: { url: string; value: boolean; expiresAt: number } | null = null;
  const checkModelReachable =
    options.isModelReachable ??
    (async () => {
      let config: ReturnType<typeof readGradioConfigFromEnv> = null;
      try {
        config = readGradioConfigFromEnv();
      } catch {
        return false;
      }
      if (!config) return false;
      const now = Date.now();
      if (
        reachableCache &&
        reachableCache.url === config.modelUrl &&
        now < reachableCache.expiresAt
      ) {
        return reachableCache.value;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2_500);
      try {
        const probeHeaders = config.hfToken
          ? { Authorization: `Bearer ${config.hfToken}` }
          : undefined;
        // Probe Gradio's /config (or /gradio_api/config) first so expired *.gradio.live 404 pages
        // or generic HTML redirects are not misreported as healthy.
        const probeBase = resolveGradioProbeBaseUrl(config.modelUrl);
        const probeUrls = [
          `${probeBase}/config`,
          `${probeBase}/gradio_api/config`,
        ];
        let ok = false;
        for (const probeUrl of probeUrls) {
          const resp = await fetch(probeUrl, {
            method: 'GET',
            redirect: 'manual',
            ...(probeHeaders ? { headers: probeHeaders } : {}),
            signal: controller.signal,
          });
          await resp.body?.cancel().catch(() => {});
          if (resp.status === 200 || resp.status === 401) {
            ok = true;
            break;
          }
        }
        reachableCache = { url: config.modelUrl, value: ok, expiresAt: now + 5_000 };
        return ok;
      } catch {
        reachableCache = { url: config.modelUrl, value: false, expiresAt: now + 5_000 };
        return false;
      } finally {
        clearTimeout(timer);
      }
    });

  const configuredOrigins = new Set<string>();
  const allowedRedirectHosts = new Set<string>();
  const appUrlOrigin = extractOrigin(process.env.APP_URL);
  if (appUrlOrigin) configuredOrigins.add(appUrlOrigin);
  const appUrlHost = normalizeAllowedHost(process.env.APP_URL);
  if (appUrlHost) allowedRedirectHosts.add(appUrlHost);

  for (const extra of options.allowedOrigins ?? []) {
    const parsed = extractOrigin(extra);
    if (parsed) configuredOrigins.add(parsed);
    const extraHost = normalizeAllowedHost(extra);
    if (extraHost) allowedRedirectHosts.add(extraHost);
  }
  for (const envHost of (process.env.ALLOWED_HOSTS ?? '').split(',')) {
    const normalized = normalizeAllowedHost(envHost);
    if (normalized) allowedRedirectHosts.add(normalized);
  }
  for (const optHost of options.allowedHosts ?? []) {
    const normalized = normalizeAllowedHost(optHost);
    if (normalized) allowedRedirectHosts.add(normalized);
  }

  const logEvent = (category: string) => {
    if (!options.silentLogs) {
      console.error(`[cluelens] ${category}`);
    }
  };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);

  // Enforce HTTPS in production using an exact host allowlist (blocks Host-header open redirects)
  if (enforceHttps) {
    app.use((req: Request, res: Response, next: NextFunction) => {
      const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
      const isHttps = req.secure || forwardedProto === 'https';
      if (isHttps || isLocalHostname(req.get('host'))) {
        next();
        return;
      }
      if (req.path.startsWith('/api/')) {
        res.status(426).json({ error: 'HTTPS is required in production.' });
        return;
      }
      const normalizedHost = normalizeAllowedHost(req.get('host'));
      if (normalizedHost && allowedRedirectHosts.has(normalizedHost)) {
        const safePath = sanitizeRedirectPath(req.originalUrl);
        res.redirect(301, `https://${normalizedHost}${safePath}`);
        return;
      }
      res.status(426).json({ error: 'HTTPS is required in production.' });
    });
  }

  // Strict Helmet security headers + CSP compatible with AI Studio preview iframe
  app.use(
    helmet({
      frameguard: false, // Controlled explicitly via CSP frame-ancestors
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts: !isDev
        ? { maxAge: 31_536_000, includeSubDomains: true }
        : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: isDev
            ? ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'blob:']
            : ["'self'"],
          styleSrc: isDev
            ? ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com']
            : ["'self'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: isDev ? ["'self'", 'data:', 'blob:'] : ["'self'", 'data:'],
          workerSrc: isDev ? ["'self'", 'blob:'] : ["'self'"],
          connectSrc: isDev ? ["'self'", 'ws:', 'wss:', 'https:'] : ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: [
            "'self'",
            'https://aistudio.google.com',
            'https://*.aistudio.google.com',
            'https://*.google.com',
            'https://*.googleusercontent.com',
            'https://*.usercontent.goog',
            'https://*.scf.usercontent.goog',
            'https://*.gstatic.com',
          ],
        },
      },
    }),
  );

  // Restrict sensitive browser hardware/payment APIs via Permissions-Policy
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    );
    next();
  });

  // Strict own-origin CORS enforcement on /api/*
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const originHeader = req.get('origin');
    if (originHeader) {
      const host = req.get('host');
      const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
      const proto = forwardedProto || req.protocol || 'http';

      const allowed = new Set<string>(configuredOrigins);
      if (host) {
        allowed.add(`${proto}://${host}`);
        allowed.add(`https://${host}`);
        if (isDev || isLocalHostname(host)) {
          allowed.add(`http://${host}`);
        }
      }

      if (!allowed.has(originHeader)) {
        res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
        return;
      }

      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  });

  // Enforce JSON Content-Type on state-changing /api requests (blocks XML/XXE and form-POST CSRF)
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
      const ct = (req.get('content-type') ?? '').toLowerCase();
      if (!ct.includes('application/json')) {
        res.status(415).json({
          error: 'Content-Type must be application/json.',
        });
        return;
      }
    }
    next();
  });

  // 10 KB strict JSON body limit
  app.use(
    '/api',
    express.json({
      limit: '10kb',
      strict: true,
    }),
  );

  // Reject prototype-pollution keys (__proto__, constructor, prototype) in body or query
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (hasForbiddenObjectKey(req.body) || hasForbiddenObjectKey(req.query)) {
      res.status(400).json({ error: 'Request contains forbidden property names.' });
      return;
    }
    next();
  });

  // Handle oversized bodies & malformed JSON before route handlers
  app.use(
    '/api',
    (
      err: unknown,
      _req: Request,
      res: Response,
      next: NextFunction,
    ) => {
      if (err && typeof err === 'object') {
        const status =
          'status' in err && typeof err.status === 'number'
            ? err.status
            : 'statusCode' in err && typeof err.statusCode === 'number'
              ? err.statusCode
              : undefined;
        const type =
          'type' in err && typeof err.type === 'string' ? err.type : undefined;

        if (status === 413 || type === 'entity.too.large') {
          res.status(413).json({
            error: 'Request payload is too large (10 KB maximum).',
          });
          return;
        }
        if (status === 400 || type === 'entity.parse.failed') {
          res.status(400).json({
            error: 'Request body must be valid JSON.',
          });
          return;
        }
      }
      next(err);
    },
  );

  app.get('/api/health', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    try {
      readRateLimiter.consume(clientIp);
    } catch (error) {
      if (error instanceof RateLimitError) {
        res.setHeader('Retry-After', String(error.retryAfterSeconds));
        res.status(error.status).json({ error: error.message });
        return;
      }
      throw error;
    }
    const modelConfigured = checkModelConfigured();
    const modelReachable = modelConfigured
      ? await checkModelReachable()
      : false;
    res.json({
      ok: true,
      modelConfigured,
      modelReachable,
    });
  });

  app.get('/api/results', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    try {
      readRateLimiter.consume(clientIp);
    } catch (error) {
      if (error instanceof RateLimitError) {
        res.setHeader('Retry-After', String(error.retryAfterSeconds));
        res.status(error.status).json({ error: error.message });
        return;
      }
      throw error;
    }
    try {
      const raw = await fs.readFile(resolvedResultsPath, 'utf-8');
      const parsedJson: unknown = JSON.parse(raw);
      const validated = resultsFileSchema.safeParse(parsedJson);
      if (!validated.success) {
        logEvent('results_schema_invalid');
        res.json({
          status: 'invalid',
          rows: [],
          message: 'Not measured yet (results.json is invalid).',
        });
        return;
      }
      const rows = validated.data.rows;
      res.json({
        status: rows.length > 0 ? 'measured' : 'empty',
        rows,
      });
    } catch {
      res.json({
        status: 'empty',
        rows: [],
        message: 'Not measured yet.',
      });
    }
  });

  app.post('/api/solve', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const parsed = solveRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      let message = 'Invalid puzzle input.';
      if (firstIssue?.code === 'unrecognized_keys') {
        message = 'Request contains unsupported fields.';
      } else if (firstIssue?.message) {
        message = firstIssue.message;
      }
      res.status(400).json({ error: message });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    try {
      rateLimiter.consume(clientIp);
    } catch (error) {
      if (error instanceof RateLimitError) {
        res.setHeader('Retry-After', String(error.retryAfterSeconds));
        res.status(error.status).json({ error: error.message });
        return;
      }
      throw error;
    }

    try {
      const output = await concurrencyQueue.run(async (signal) => {
        const rawOutput = await callModel(parsed.data.puzzle, signal);
        return validateAndCapModelOutput(rawOutput);
      });

      res.json({
        base: output.base,
        fineTuned: output.fineTuned,
      });
    } catch (error) {
      if (error instanceof QueueBusyError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      if (error instanceof ModelTimeoutError) {
        logEvent('solve_timeout');
        res.status(error.status).json({ error: error.message });
        return;
      }
      if (error instanceof ModelConfigError) {
        logEvent('solve_not_configured');
        res.status(error.status).json({ error: error.message });
        return;
      }
      if (error instanceof ModelAuthError) {
        logEvent('solve_auth_rejected');
        res.status(error.status).json({ error: error.message });
        return;
      }
      if (error instanceof ModelUpstreamError) {
        logEvent(`solve_upstream_error:${error.reason}`);
        res.status(error.status).json({ error: error.message });
        return;
      }
      logEvent('solve_unexpected_error');
      res.status(502).json({
        error: 'The Gradio model backend could not be reached or returned an invalid response.',
      });
    }
  });

  // Unknown API routes return clean JSON 404
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Final generic error handler (no stack traces, no secrets, no puzzle text)
  app.use(
    (
      _err: unknown,
      _req: Request,
      res: Response,
      _next: NextFunction,
    ) => {
      logEvent('unhandled_server_error');
      res.status(500).json({ error: 'An unexpected server error occurred.' });
    },
  );

  return app;
}
