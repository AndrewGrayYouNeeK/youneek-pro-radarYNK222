import { fetchWeatherKit, isWeatherKitConfigured } from "../_lib/weatherkit.js";

export async function onRequestGet(context) {
  const { env, request } = context;

  if (!isWeatherKitConfigured(env)) {
    return Response.json(
      {
        error: "WeatherKit is not configured",
        hint: "Set WEATHERKIT_* secrets in Cloudflare or .env for local dev — see WEATHERKIT.md",
      },
      { status: 503 }
    );
  }

  const url = new URL(request.url);
  const lat = url.searchParams.get("lat");
  const lon = url.searchParams.get("lon");
  const dataSets = url.searchParams.get("dataSets");
  const country = url.searchParams.get("country");
  const timezone = url.searchParams.get("timezone");

  if (!lat || !lon) {
    return Response.json({ error: "lat and lon are required" }, { status: 400 });
  }

  try {
    const data = await fetchWeatherKit(env, lat, lon, {
      dataSets: dataSets || undefined,
      country: country || undefined,
      timezone: timezone || undefined,
    });
    return Response.json(data, {
      headers: {
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch (err) {
    const message = err.message || "WeatherKit request failed";
    const hint = /PKCS#8|\.p8|private key/i.test(message)
      ? "Edit WEATHERKIT_PRIVATE_KEY on Worker youneek-pro-radarynk222 and paste the entire .p8 file, then retry the deploy."
      : undefined;
    return Response.json({ error: message, hint }, { status: 502 });
  }
}
