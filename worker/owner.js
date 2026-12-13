import { finalizeAssetResponse } from "./serveAssets.js";

/**
 * Owner's Edition Worker (proradar-owner): serves the fully unlocked web build from ./dist and forwards
 * every /api/* request to the public YNK222 Worker, so WeatherKit and the other APIs work without
 * copying any secrets. No cron: the 2-minute push cron stays on the main Worker only.
 */
export const UPSTREAM_ORIGIN = "https://youneek-pro-radarynk222.youneekartifacts.workers.dev";

// Hop-by-hop / host headers that must not be forwarded to the upstream.
const DROP_REQUEST_HEADERS = ["host", "connection", "keep-alive", "transfer-encoding", "upgrade", "cf-connecting-ip", "cf-ray", "cf-visitor", "cf-ipcountry", "x-forwarded-host"];

export async function proxyApi(request, fetchImpl = fetch) {
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, UPSTREAM_ORIGIN);
  const headers = new Headers(request.headers);
  for (const name of DROP_REQUEST_HEADERS) headers.delete(name);
  const init = { method: request.method, headers, redirect: "manual" };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
  }
  const upstream = await fetchImpl(new Request(target.toString(), init));
  const out = new Headers(upstream.headers);
  out.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out });
}

export function withNoIndex(response) {
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function handle(request, env) {
  const { pathname } = new URL(request.url);
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return proxyApi(request);
  }
  if (pathname === "/robots.txt") {
    return new Response("User-agent: *\nDisallow: /\n", {
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" },
    });
  }
  if (pathname === "/sw.js") {
    const assetResponse = await env.ASSETS.fetch(request);
    const headers = new Headers(assetResponse.headers);
    headers.set("Cache-Control", "no-cache");
    headers.set("Service-Worker-Allowed", "/");
    return withNoIndex(new Response(assetResponse.body, { status: assetResponse.status, statusText: assetResponse.statusText, headers }));
  }
  const assetResponse = await env.ASSETS.fetch(request);
  return withNoIndex(finalizeAssetResponse(request, assetResponse));
}

export default {
  fetch(request, env) {
    return handle(request, env);
  },
};
