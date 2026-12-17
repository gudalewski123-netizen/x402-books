import { createServer } from 'node:http';

/** Starts the app. `stop()` refuses new visitors, lets work in progress finish, then closes. */
export async function serve(app, { port, host }) {
  const server = createServer(app);
  server.keepAliveTimeout = 65_000; // longer than the host's 60 seconds, so it never reuses a line we just closed
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  const stop = () => new Promise((resolve) => {
    const sweep = setInterval(() => server.closeIdleConnections(), 100);
    server.close(() => { clearInterval(sweep); resolve(); });
  });
  return { server, stop };
}

/** The address people use. Railway supplies its own; PUBLIC_URL overrides it. */
export function publicUrl(env) {
  const url = env.PUBLIC_URL ?? (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : null);
  return url ? url.replace(/\/+$/, '') : null;
}
