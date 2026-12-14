// Same-origin PowerSync proxy. The client posts /sync/stream (and fetches
// /probes/*) against this path when the page was served from an in-cluster
// host. Node's fetch forwards the long-lived sync response body; it does not
// need a WebSocket upgrade — @powersync/web 1.20 streams over HTTP fetch.
//
// POWERSYNC_URL is the in-cluster Service. Cloud Services with ingress are
// `<release>-web-app` (no port suffix). Local kind sets ingress:false, so its
// Service keeps the `-80` suffix — override POWERSYNC_URL there.

const POWERSYNC = process.env.POWERSYNC_URL || 'http://localhost:8080';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Build the upstream URL from POWERSYNC first, then set the path. Next.js
// decodes catch-all segments, so joining them into `new URL(path, base)` lets
// a segment of `//host` replace the upstream origin. Encoding each segment
// keeps `/` inside the path, and the origin check rejects anything else.
function upstreamUrl(segments, search) {
  const dest = new URL(POWERSYNC);
  const origin = dest.origin;
  // Drop empty segments. A decoded `%2F` arrives as "" and would otherwise
  // rebuild a leading "//", which the URL parser reads as a new host.
  const parts = (segments || []).filter((segment) => segment !== '');
  dest.pathname = `/${parts.map((segment) => encodeURIComponent(segment)).join('/')}`;
  dest.search = search;
  if (dest.origin !== origin) {
    return null;
  }
  return dest;
}

async function proxy(request, { params }) {
  const { path } = await params;
  const destUrl = upstreamUrl(path, new URL(request.url).search);
  if (!destUrl) {
    return new Response('invalid path', { status: 400 });
  }

  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.delete('connection');

  const init = { method: request.method, headers };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
    init.duplex = 'half';
  }

  const res = await fetch(destUrl.toString(), init);
  const out = new Headers(res.headers);
  // Node fetch decompresses the body but leaves content-encoding set, which
  // makes the browser fail to read the stream. Drop the encoding headers.
  out.delete('content-encoding');
  out.delete('content-length');
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: out,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
