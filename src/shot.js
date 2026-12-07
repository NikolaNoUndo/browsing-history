// /api/shot?url=… — hero screenshot of a site in the list.
// Taken once by Microlink (real headless Chrome, waits for the page to load), then cached in KV.

const TTL = 60 * 60 * 24 * 60; // keep screenshots 60 days
const keyFor = (url) => "shot:" + url;
const image = (body, type = "image/jpeg") =>
  new Response(body, {
    headers: { "content-type": type, "cache-control": "public, max-age=86400" }
  });

const microlink = (url) =>
  "https://api.microlink.io/?" +
  new URLSearchParams({
    url,
    screenshot: "true",
    meta: "false",
    embed: "screenshot.url",
    type: "jpeg",
    "viewport.width": "1440",
    "viewport.height": "900",
    waitUntil: "networkidle2",
    waitForTimeout: "1500"
  });

export async function capture(env, url) {
  const cached = await env.SITES.get(keyFor(url), "arrayBuffer");
  if (cached) return cached;

  const r = await fetch(microlink(url), { redirect: "follow" });
  const type = r.headers.get("content-type") || "";
  if (!r.ok || !type.startsWith("image/")) return null;
  const buf = await r.arrayBuffer();
  if (buf.byteLength < 2000) return null; // blank or broken image — don't keep it
  await env.SITES.put(keyFor(url), buf, { expirationTtl: TTL });
  return buf;
}

export async function onShot({ request, env }) {
  const url = new URL(request.url).searchParams.get("url") || "";
  if (!env.SITES) return new Response("Not set up", { status: 503 });

  // Only sites that are actually in the list
  const raw = await env.SITES.get("sites");
  let sites = [];
  try { sites = raw ? JSON.parse(raw) : []; } catch {}
  const norm = (u) => String(u).replace(/\/$/, "");
  const site = sites.find((s) => norm(s.url) === norm(url));
  if (!site) return new Response("Unknown site", { status: 404 });

  try {
    const buf = await capture(env, site.url);
    return buf ? image(buf) : new Response("Screenshot not ready", { status: 502 });
  } catch {
    return new Response("Screenshot failed", { status: 502 });
  }
}
