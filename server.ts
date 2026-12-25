import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApp } from './server/app.ts';

function parsePort(raw: string | undefined): number | null {
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535
    ? parsed
    : null;
}

function readCliArg(argv: string[], names: string[]): string | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (names.includes(arg)) {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) return next;
    }
    for (const name of names) {
      if (arg.startsWith(`${name}=`)) {
        return arg.slice(name.length + 1);
      }
    }
  }
  return undefined;
}

function resolvePort(isDev: boolean): number {
  const cliPort = parsePort(readCliArg(process.argv.slice(2), ['--port', '-p']));
  if (cliPort !== null) return cliPort;

  const envPort = parsePort(process.env.PORT);
  const nginxPort = parsePort(process.env.NGINX_PORT);
  if (isDev && envPort !== null && nginxPort !== null && envPort === nginxPort) {
    return parsePort(process.env.DEFAULT_APP_PORT) ?? 3000;
  }

  return envPort ?? parsePort(process.env.DEFAULT_APP_PORT) ?? 3000;
}

function resolveHost(): string {
  const cliHost = readCliArg(process.argv.slice(2), ['--host']);
  return cliHost && cliHost.trim().length > 0 ? cliHost.trim() : '0.0.0.0';
}

async function startServer() {
  const isDev = process.env.NODE_ENV !== 'production';
  const port = resolvePort(isDev);
  const host = resolveHost();
  const app = createApp({ isDev });
  const httpServer = http.createServer(app);
  let viteServer: Awaited<ReturnType<typeof createViteServer>> | null = null;

  if (isDev) {
    const disableHmr =
      process.env.DISABLE_HMR === 'true' ||
      Boolean(process.env.APP_URL?.includes('.run.app'));
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    httpServer.on('upgrade', (_req, socket) => {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
    });
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1h',
      }),
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.on('clientError', (_err, socket) => {
    if (socket.writable) {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    }
  });

  httpServer.listen(port, host, () => {
    console.log(`ClueLens listening on http://${host}:${port}`);
  });

  const shutdown = () => {
    httpServer.close(() => {
      if (viteServer) {
        void viteServer.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(0), 2_000).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err: unknown) => {
  const code =
    err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
      ? ` (${err.code})`
      : '';
  console.error(`[cluelens] failed_to_start_server${code}`);
  process.exit(1);
});
