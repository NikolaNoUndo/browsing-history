// /api/shot?url=… — hero screenshot of a site in the list, taken with Cloudflare Browser Rendering
// and cached in KV, so it only runs once per site.
import puppeteer from "@cloudflare/puppeteer";

const TTL = 60 * 60 * 24 * 60; // keep screenshots 60 days
const keyFor = (url) => "shot:" + url;
const image = (body) =>
  new Response(body, {
    headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=86400" }
  });

export async function capture(env, url) {
  const cached = await env.SITES.get(keyFor(url), "arrayBuffer");
  if (cached) return cached;
  if (!env.BROWSER) return null;

  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(url, { waitUntil: "networkidle2", timeout: 25000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1500)); // let hero animations settle
    const buf = await page.screenshot({ type: "jpeg", quality: 78 });
    await env.SITES.put(keyFor(url), buf, { expirationTtl: TTL });
    return buf;
  } finally {
    await browser.close().catch(() => {});
  }
}

export async function onShot({ request, env }) {
  const url = new URL(request.url).searchParams.get("url") || "";
  if (!env.SITES) return new Response("Not set up", { status: 503 });

  // Only sites that are actually in the list, so nobody can burn browser time
  const raw = await env.SITES.get("sites");
  let sites = [];
  try { sites = raw ? JSON.parse(raw) : []; } catch {}
  const norm = (u) => String(u).replace(/\/$/, "");
  if (!sites.some((s) => norm(s.url) === norm(url))) return new Response("Unknown site", { status: 404 });

  try {
    const buf = await capture(env, sites.find((s) => norm(s.url) === norm(url)).url);
    return buf ? image(buf) : new Response("No browser", { status: 503 });
  } catch (e) {
    return new Response("Screenshot failed", { status: 502 });
  }
}
