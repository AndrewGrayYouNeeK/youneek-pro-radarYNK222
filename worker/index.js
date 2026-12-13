import { onRequestGet as getAlerts } from "../functions/api/alerts.js";
import { onRequestGet as getActiveStorms } from "../functions/api/getActiveStorms.js";
import { onRequestGet as getWeather } from "../functions/api/weather.js";
import { onRequestGet as getLightning } from "../functions/api/lightning.js";
import { onRequestGet as getNews } from "../functions/api/news.js";
import { onRequestGet as getWildfires } from "../functions/api/wildfires.js";
import { onRequestGet as getFires } from "../functions/api/fires.js";
import { onRequestGet as getOutlook } from "../functions/api/outlook.js";
import { onRequestGet as getTile } from "../functions/api/tile.js";
import { onRequestGet as getPointAlerts } from "../functions/api/point-alerts.js";
import { onRequestGet as getSite } from "../functions/api/site.js";
import { onRequestGet as getWeatherStatus } from "../functions/api/weather-status.js";
import { handleNwsRequest } from "../server/nwsApi.js";
import { finalizeAssetResponse } from "./serveAssets.js";
import { applyCors } from "../functions/_lib/cors.js";
import { handlePushRegister, handlePushUnregister } from "../functions/_lib/push/register.js";
import { runPushCron } from "../functions/_lib/push/cron.js";
import { RAIN_CRON, runRainSoonCron } from "../functions/_lib/push/rain.js";

async function handle(request, env) {
    const { pathname } = new URL(request.url);

    if (request.method === "GET" && pathname === "/api/alerts") {
      return getAlerts({ request });
    }

    if (request.method === "GET" && pathname === "/api/getActiveStorms") {
      return getActiveStorms();
    }

    if (request.method === "GET" && pathname === "/api/weather") {
      return getWeather({ request, env });
    }

    if (request.method === "GET" && pathname === "/api/lightning") {
      return getLightning();
    }

    if (request.method === "GET" && pathname === "/api/news") {
      return getNews();
    }

    if (request.method === "GET" && pathname === "/api/wildfires") {
      return getWildfires();
    }

    if (request.method === "GET" && pathname === "/api/fires") {
      return getFires();
    }

    if (request.method === "GET" && pathname === "/api/outlook") {
      return getOutlook({ request });
    }

    if (request.method === "GET" && pathname === "/api/tile") {
      return getTile({ request });
    }

    if (request.method === "OPTIONS" && pathname.startsWith("/api/")) {
      return applyCors(request, new Response(null, { status: 204 }));
    }

    if (request.method === "GET" && pathname === "/api/point-alerts") {
      return getPointAlerts({ request });
    }

    if (request.method === "GET" && pathname === "/api/site") {
      return getSite({ env });
    }

    if (request.method === "GET" && pathname === "/api/weather-status") {
      return getWeatherStatus({ env });
    }

    if (request.method === "POST" && pathname === "/api/nws") {
      try {
        const params = await request.json();
        const data = await handleNwsRequest(params);
        return Response.json({ data });
      } catch (error) {
        return Response.json(
          { error: error.message || "NWS request failed" },
          { status: error.status || 500 }
        );
      }
    }

    if (request.method === "POST" && pathname === "/api/push/register") {
      return handlePushRegister(request, env);
    }

    if (request.method === "POST" && pathname === "/api/push/unregister") {
      return handlePushUnregister(request, env);
    }

    if (request.method === "GET" && pathname === "/sw.js") {
      const assetResponse = await env.ASSETS.fetch(request);
      const headers = new Headers(assetResponse.headers);
      headers.set("Cache-Control", "no-cache");
      headers.set("Service-Worker-Allowed", "/");
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    }

    // /privacy is served by the assets binding's clean-URL handling (privacy.html).
    // Do not rewrite it to /privacy.html: assets 307-redirects that back to /privacy and loops.

    const assetResponse = await env.ASSETS.fetch(request);
    return finalizeAssetResponse(request, assetResponse);
}

export default {
  async fetch(request, env) {
    const response = await handle(request, env);
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/")) return applyCors(request, response);
    return response;
  },

  // Live warnings to phones (cron in wrangler.toml). No-ops until PUSH_KV and push secrets exist.
  // The 5-minute cron is the opt-in "Rain starting in X min" push; it never touches warning pushes.
  async scheduled(controller, env, ctx) {
    if (controller?.cron === RAIN_CRON) {
      ctx.waitUntil(
        runRainSoonCron(env, { log: (line) => console.log(line) }).catch((error) => {
          console.log("rain-soon cron failed: " + (error?.message || error));
        })
      );
      return;
    }
    ctx.waitUntil(
      runPushCron(env, { log: (line) => console.log(line) }).catch((error) => {
        console.log(`push cron failed: ${error?.message || error}`);
      })
    );
  },
};
