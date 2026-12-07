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
    colorScheme: "dark",          // sites with a dark theme show it
    type: "jpeg",
    "viewport.width": "1440",
    "viewport.height": "900",
    waitUntil: "networkidle2",
    waitForTimeout: "2000"
  });

// Returns { buf } on success or { error } explaining what went wrong
export async function take(url) {
  const r = await fetch(microlink(url), { headers: { accept: "application/json" } });
  const data = await r.json().catch(() => null);
  const shotUrl = data?.data?.screenshot?.url;
  if (!r.ok || !shotUrl) {
    return { error: `microlink ${r.status}: ${data?.code || ""} ${data?.message || ""}`.trim() };
  }
  const img = await fetch(shotUrl);
  if (!img.ok) return { error: `image ${img.status}` };
  const buf = await img.arrayBuffer();
  if (buf.byteLength < 2000) return { error: "blank image" };
  return { buf };
}

export async function capture(env, url, { fresh = false } = {}) {
  if (!fresh) {
    const cached = await env.SITES.get(keyFor(url), "arrayBuffer");
    if (cached) return cached;
  }
  const { buf } = await take(url);
  if (!buf) return null;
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

  // /api/shot?url=…&debug=1 shows why a screenshot failed
  if (new URL(request.url).searchParams.has("debug")) {
    const out = await take(site.url).catch((e) => ({ error: String(e) }));
    if (out.buf) await env.SITES.put(keyFor(site.url), out.buf, { expirationTtl: TTL });
    return new Response(JSON.stringify({ url: site.url, ok: !!out.buf, bytes: out.buf?.byteLength, error: out.error }), {
      headers: { "content-type": "application/json" }
    });
  }

  try {
    const buf = await capture(env, site.url);
    return buf ? image(buf) : new Response("Screenshot not ready", { status: 502 });
  } catch {
    return new Response("Screenshot failed", { status: 502 });
  }
}
