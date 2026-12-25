import { createHash } from 'node:crypto';
import { Client } from '@gradio/client';
import {
  validateAndCapModelOutput,
  type ValidatedModelOutput,
} from './validation.ts';
import { ModelTimeoutError } from './limits.ts';

export type GradioApiInfo = Awaited<ReturnType<Client['view_api']>>;

export class ModelConfigError extends Error {
  readonly status = 503;

  constructor(message: string) {
    super(message);
    this.name = 'ModelConfigError';
  }
}

export class ModelAuthError extends Error {
  readonly status = 502;

  constructor(
    message = 'The Gradio backend rejected the login credentials. Verify GRADIO_USER and GRADIO_PASS on the server.',
  ) {
    super(message);
    this.name = 'ModelAuthError';
  }
}

export class ModelUpstreamError extends Error {
  readonly status = 502;
  readonly reason: string;

  constructor(
    message = 'The Gradio model backend is offline or could not be reached. Please try again when it is running.',
    reason = 'upstream_unreachable',
  ) {
    super(message);
    this.name = 'ModelUpstreamError';
    this.reason = reason;
  }
}

export interface GradioConfig {
  modelUrl: string;
  appUser: string;
  appPass: string;
  hfToken?: `hf_${string}`;
}

const HF_SPACE_WEB_PATH_RE =
  /^\/spaces\/([A-Za-z0-9][A-Za-z0-9._-]*)\/([A-Za-z0-9][A-Za-z0-9._-]*)\/?$/;

/**
 * Converts a Hugging Face Spaces web URL (https://huggingface.co/spaces/owner/name)
 * into the space ID ("owner/name") that @gradio/client natively resolves.
 * Returns the original URL unchanged for direct *.hf.space, *.gradio.live, or custom URLs.
 */
export function resolveGradioConnectTarget(modelUrl: string): string {
  try {
    const parsed = new URL(modelUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === 'huggingface.co' || host === 'www.huggingface.co') {
      const match = parsed.pathname.match(HF_SPACE_WEB_PATH_RE);
      if (match && !match[1].includes('..') && !match[2].includes('..')) {
        return `${match[1]}/${match[2]}`;
      }
    }
  } catch {
    // Keep original string if URL parsing fails
  }
  return modelUrl;
}

/**
 * Returns the HTTPS base URL for lightweight Gradio /config reachability probes,
 * converting https://huggingface.co/spaces/owner/name into https://owner-name.hf.space.
 */
export function resolveGradioProbeBaseUrl(modelUrl: string): string {
  const target = resolveGradioConnectTarget(modelUrl);
  if (target !== modelUrl && target.includes('/')) {
    const [owner, space] = target.split('/');
    const slug = `${owner}-${space}`.toLowerCase().replace(/[._]/g, '-');
    return `https://${slug}.hf.space`;
  }
  return modelUrl;
}

const BLOCKED_MODEL_HOSTS = new Set([
  '169.254.169.254',
  '169.254.170.2',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  '0.0.0.0',
]);

export function isBlockedModelHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized) return true;
  if (BLOCKED_MODEL_HOSTS.has(normalized)) return true;
  if (normalized.endsWith('.internal')) return true;
  if (normalized.startsWith('169.254.')) return true;
  if (normalized.startsWith('::ffff:169.254.')) return true;
  if (
    normalized.startsWith('fe80:') ||
    normalized.startsWith('fc00:') ||
    normalized.startsWith('fd00:')
  ) {
    return true;
  }
  return false;
}

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1'
  );
}

export function readGradioConfigFromEnv(): GradioConfig | null {
  const modelUrl = (
    process.env.GRADIO_URL ||
    process.env.MODEL_URL ||
    ''
  ).trim();
  const appUser = (
    process.env.GRADIO_USER ||
    process.env.APP_USER ||
    ''
  ).trim();
  const appPass = (
    process.env.GRADIO_PASS ||
    process.env.APP_PASS ||
    ''
  ).trim();

  if (!modelUrl) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(modelUrl);
  } catch {
    throw new ModelConfigError('Server GRADIO_URL configuration is invalid.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ModelConfigError('Server GRADIO_URL must use http or https.');
  }

  if (parsed.username || parsed.password) {
    throw new ModelConfigError(
      'Server GRADIO_URL must not embed credentials; use GRADIO_USER and GRADIO_PASS instead.',
    );
  }

  if (isBlockedModelHost(parsed.hostname)) {
    throw new ModelConfigError(
      'Server GRADIO_URL points to a restricted metadata or link-local address.',
    );
  }

  const isProd = process.env.NODE_ENV === 'production';
  const allowInsecure = process.env.ALLOW_INSECURE_MODEL_URL === 'true';
  if (
    isProd &&
    !allowInsecure &&
    parsed.protocol !== 'https:' &&
    !isLoopbackHost(parsed.hostname)
  ) {
    throw new ModelConfigError(
      'Server GRADIO_URL must use https in production.',
    );
  }

  if (!appUser || !appPass) {
    throw new ModelConfigError(
      'Server Gradio authentication (GRADIO_USER and GRADIO_PASS) is not configured.',
    );
  }

  const rawHfToken = (process.env.HF_TOKEN || '').trim();
  let hfToken: `hf_${string}` | undefined;
  if (rawHfToken) {
    if (!rawHfToken.startsWith('hf_')) {
      throw new ModelConfigError('Server HF_TOKEN must start with hf_.');
    }
    hfToken = rawHfToken as `hf_${string}`;
  }

  return {
    modelUrl: parsed.toString().replace(/\/$/, ''),
    appUser,
    appPass,
    ...(hfToken ? { hfToken } : {}),
  };
}

export function discoverEndpointFromApiInfo(
  apiInfo: GradioApiInfo,
): string | number {
  const named = apiInfo?.named_endpoints ?? {};
  const namedKeys = Object.keys(named);

  // Prefer the standard /predict (from app.py) or /solve endpoint names
  if (named['/predict']) return '/predict';
  if (named['/solve']) return '/solve';

  // Otherwise pick the first named endpoint that returns at least 2 outputs
  for (const key of namedKeys) {
    const info = named[key];
    if (
      info &&
      Array.isArray(info.parameters) &&
      info.parameters.length >= 1 &&
      Array.isArray(info.returns) &&
      info.returns.length >= 2
    ) {
      return key;
    }
  }

  if (namedKeys.length > 0) {
    return namedKeys[0];
  }

  const unnamed = apiInfo?.unnamed_endpoints ?? {};
  const unnamedKeys = Object.keys(unnamed);
  if (unnamedKeys.length > 0) {
    const numericKey = Number(unnamedKeys[0]);
    return Number.isNaN(numericKey) ? unnamedKeys[0] : numericKey;
  }

  throw new ModelUpstreamError(
    'The Gradio backend is online, but no compatible /predict endpoint was found.',
    'endpoint_missing',
  );
}

function isAuthErrorMessage(rawMessage: string): boolean {
  return /\b(401|403)\b|unauthoriz|forbidden|invalid credentials|login failed|login credentials are required|incorrect username|incorrect password|authentication/i.test(
    rawMessage,
  );
}

function extractGradioTextCell(cell: unknown): unknown {
  if (typeof cell === 'string') return cell;
  if (
    cell &&
    typeof cell === 'object' &&
    'value' in cell &&
    typeof (cell as { value?: unknown }).value === 'string'
  ) {
    return (cell as { value: string }).value;
  }
  return cell;
}

function classifyGradioError(error: unknown): Error {
  if (
    error instanceof ModelTimeoutError ||
    error instanceof ModelConfigError ||
    error instanceof ModelAuthError ||
    error instanceof ModelUpstreamError
  ) {
    return error;
  }

  const rawMessage =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : '';

  if (isAuthErrorMessage(rawMessage)) {
    return new ModelAuthError();
  }

  if (/abort|timed?\s*out|ETIMEDOUT|timeout/i.test(rawMessage)) {
    return new ModelTimeoutError(
      'The Gradio model backend timed out before returning an answer. Please try again.',
    );
  }

  if (/INVALID_MODEL_RESPONSE/i.test(rawMessage)) {
    return new ModelUpstreamError(
      'The Gradio backend returned an unexpected response instead of base and fine-tuned answers.',
      'invalid_payload',
    );
  }

  if (/sleeping|paused|building|runtime_error|stopped/i.test(rawMessage)) {
    return new ModelUpstreamError(
      'The Gradio Space is currently sleeping or starting up. Wake the Space or switch to Sample mode.',
      'space_sleeping',
    );
  }

  if (/\b404\b|not found|could not be accessed/i.test(rawMessage)) {
    return new ModelUpstreamError(
      'The Gradio backend URL returned 404 (the tunnel or Space may have expired or stopped). Update GRADIO_URL or switch to Sample mode.',
      'status_404',
    );
  }

  if (/no api|endpoint|fn_index|cannot find/i.test(rawMessage)) {
    return new ModelUpstreamError(
      'The Gradio backend is online, but no compatible /predict endpoint was found.',
      'endpoint_missing',
    );
  }

  if (/space metadata could not be loaded|could not resolve app config/i.test(rawMessage)) {
    return new ModelUpstreamError(
      'The Gradio backend did not return a valid Gradio app config. Check that GRADIO_URL points to a running Gradio server, or switch to Sample mode.',
      'config_unavailable',
    );
  }

  return new ModelUpstreamError(
    'The Gradio model backend is offline or unreachable right now. Make sure your Gradio server is running, or switch to Sample mode.',
    'connect_failed',
  );
}

export class GradioModelCaller {
  private cachedClient: Client | null = null;
  private cachedEndpoint: string | number | null = null;
  private cachedSignature = '';

  private resetCache(): void {
    if (this.cachedClient) {
      try {
        this.cachedClient.close();
      } catch {
        // Ignore close errors during reset
      }
    }
    this.cachedClient = null;
    this.cachedEndpoint = null;
    this.cachedSignature = '';
  }

  private async connectWithAuthFallback(config: GradioConfig): Promise<Client> {
    const target = resolveGradioConnectTarget(config.modelUrl);
    const tokenOpt = config.hfToken ? { token: config.hfToken } : {};

    try {
      return await Client.connect(target, {
        auth: [config.appUser, config.appPass],
        ...tokenOpt,
      });
    } catch (authConnectError) {
      const msg =
        authConnectError instanceof Error
          ? `${authConnectError.name} ${authConnectError.message}`
          : String(authConnectError ?? '');
      // If the Gradio server explicitly rejected credentials (401/403), fail immediately as auth error.
      if (isAuthErrorMessage(msg)) {
        throw authConnectError;
      }
      // Some public Gradio servers / Spaces without auth= return 404/405 on POST /login,
      // which @gradio/client surfaces as "Space metadata could not be loaded." Retry without auth.
      try {
        return await Client.connect(target, tokenOpt);
      } catch (publicConnectError) {
        const pubMsg =
          publicConnectError instanceof Error
            ? `${publicConnectError.name} ${publicConnectError.message}`
            : String(publicConnectError ?? '');
        if (isAuthErrorMessage(pubMsg)) {
          throw publicConnectError;
        }
        throw authConnectError;
      }
    }
  }

  private async getClientAndEndpoint(
    config: GradioConfig,
    signal?: AbortSignal,
  ): Promise<{ client: Client; endpoint: string | number }> {
    const signature = createHash('sha256')
      .update(`${config.modelUrl}\0${config.appUser}\0${config.appPass}\0${config.hfToken ?? ''}`)
      .digest('hex');
    if (
      this.cachedClient &&
      this.cachedEndpoint !== null &&
      this.cachedSignature === signature &&
      !this.cachedClient.closed
    ) {
      return { client: this.cachedClient, endpoint: this.cachedEndpoint };
    }

    this.resetCache();

    const client = await this.connectWithAuthFallback(config);

    if (signal?.aborted) {
      try {
        client.close();
      } catch {
        // Ignore close errors on aborted connect
      }
      throw new ModelTimeoutError(
        'The Gradio model backend timed out before returning an answer. Please try again.',
      );
    }

    let endpoint: string | number = '/predict';
    try {
      const apiInfo = await client.view_api();
      endpoint = discoverEndpointFromApiInfo(apiInfo);
    } catch {
      // Fallback directly to /predict when view_api metadata is omitted
      endpoint = '/predict';
    }

    if (signal?.aborted) {
      try {
        client.close();
      } catch {
        // Ignore close errors on aborted connect
      }
      throw new ModelTimeoutError(
        'The Gradio model backend timed out before returning an answer. Please try again.',
      );
    }

    this.cachedClient = client;
    this.cachedEndpoint = endpoint;
    this.cachedSignature = signature;

    return { client, endpoint };
  }

  async solve(puzzle: string, signal: AbortSignal): Promise<ValidatedModelOutput> {
    const config = readGradioConfigFromEnv();
    if (!config) {
      throw new ModelConfigError(
        'Gradio backend is not configured. Add GRADIO_URL, GRADIO_USER, and GRADIO_PASS to server secrets.',
      );
    }

    if (signal.aborted) {
      throw new ModelTimeoutError(
        'The Gradio model backend timed out before returning an answer. Please try again.',
      );
    }

    let onAbort: (() => void) | null = null;
    const abortPromise = new Promise<never>((_, reject) => {
      onAbort = () =>
        reject(
          new ModelTimeoutError(
            'The Gradio model backend timed out before returning an answer. Please try again.',
          ),
        );
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    });

    try {
      const result = await Promise.race([
        (async () => {
          const { client, endpoint } = await this.getClientAndEndpoint(
            config,
            signal,
          );
          if (signal.aborted) {
            throw new ModelTimeoutError(
              'The Gradio model backend timed out before returning an answer. Please try again.',
            );
          }
          try {
            return await client.predict(endpoint, [puzzle]);
          } catch (predictErr) {
            const pMsg =
              predictErr instanceof Error ? predictErr.message : String(predictErr ?? '');
            if (endpoint !== 0 && /no api|endpoint|not found|404/i.test(pMsg)) {
              const fallbackRes = await client.predict(0, [puzzle]);
              this.cachedEndpoint = 0;
              return fallbackRes;
            }
            throw predictErr;
          }
        })(),
        abortPromise,
      ]);

      const data = Array.isArray(result?.data) ? result.data : null;
      if (!data || data.length < 2) {
        throw new ModelUpstreamError(
          'The Gradio backend did not return both base and fine-tuned answers.',
          'invalid_payload',
        );
      }

      return validateAndCapModelOutput({
        base: extractGradioTextCell(data[0]),
        fineTuned: extractGradioTextCell(data[1]),
      });
    } catch (error) {
      const classified = classifyGradioError(error);
      if (
        classified instanceof ModelTimeoutError ||
        classified instanceof ModelConfigError
      ) {
        throw classified;
      }
      // Reset cached connection on auth/upstream failure so the next attempt reconnects cleanly
      this.resetCache();
      throw classified;
    } finally {
      if (onAbort) {
        signal.removeEventListener('abort', onAbort);
      }
    }
  }
}
