// PowerSync connector. The browser talks ONLY to same-origin /api/* (Next.js
// proxies it to the backend at runtime — see app/api/[...path]/route.js). The
// PowerSync endpoint is delivered at runtime by /api/auth/token (no
// NEXT_PUBLIC_* baking).
//
// A VPN browser gets the public PowerSync host. A browser inside the cluster
// (the nightly E2E pod) cannot open that host — the corporate gateway redirects
// it to Okta — so the token response also carries powersync_path. When the page
// itself was served from an in-cluster name, the client uses that same-origin
// path instead. The SDK requires an absolute endpoint with no trailing slash
// and appends /sync/stream itself.

// The E2E pod opens http://retail-stock-take-frontend-web-app (short Service
// name, or the .svc.cluster.local form). A public ingress host never matches.
const IN_CLUSTER_HOST = /(\.svc\.cluster\.local|-web-app)$/;

function syncEndpoint(powersyncUrl, powersyncPath) {
  if (
    powersyncPath &&
    typeof window !== 'undefined' &&
    IN_CLUSTER_HOST.test(window.location.hostname)
  ) {
    return new URL(powersyncPath, window.location.origin).href.replace(/\/$/, '');
  }
  return powersyncUrl;
}

export class RetailBackendConnector {
  async fetchCredentials() {
    const res = await fetch('/api/auth/token', { method: 'POST' });
    if (!res.ok) {
      throw new Error(`auth/token ${res.status}: ${await res.text()}`);
    }
    const { token, powersync_url, powersync_path } = await res.json();
    const endpoint = syncEndpoint(powersync_url, powersync_path);
    if (!endpoint) {
      throw new Error('auth/token did not return powersync_url');
    }
    return { endpoint, token };
  }

  async uploadData(database) {
    // Phase 1: writes do not flow through the PowerSync upload queue.
    // Photo uploads go directly to /api/inventory/capture (multipart).
    // Phase 2 will route inventory edits through this hook.
    const tx = await database.getNextCrudTransaction();
    if (!tx) return;
    console.warn('[powersync] unexpected CRUD transaction; draining', tx.crud);
    await tx.complete();
  }
}
