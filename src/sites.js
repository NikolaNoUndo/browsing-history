import { capture } from "./shot.js";

// /api/sites handlers (used by src/worker.js)
// Needs a KV namespace bound as SITES and an env var ADD_CODE (the invite code).

const KEY = "sites";
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });

const read = async (env) => {
  const raw = await env.SITES.get(KEY);
  try { return raw ? JSON.parse(raw) : []; } catch { return []; }
};

// Sites to take off the list. On the next load they're deleted from storage for good.
const REMOVE = ["https://roadline.live/"];

export async function onRequestGet({ env }) {
  if (!env.SITES) return json([]);
  const sites = await read(env);
  const norm = (u) => String(u).replace(/\/$/, "");
  const drop = new Set(REMOVE.map(norm));
  const kept = sites.filter((s) => !drop.has(norm(s.url)));
  if (kept.length !== sites.length) {
    await env.SITES.put(KEY, JSON.stringify(kept));
    await Promise.all(sites.filter((s) => drop.has(norm(s.url))).map((s) => env.SITES.delete("shot:" + s.url)));
  }
  return json(kept);
}

export async function onRequestPost({ request, env, ctx }) {
  if (!env.SITES || !env.ADD_CODE) return json({ error: "Adding isn't set up yet." }, 503);

  let d;
  try { d = await request.json(); } catch { return json({ error: "Bad request." }, 400); }

  const clean = (v, max) => String(v ?? "").trim().slice(0, max);
  const site = {
    url: clean(d.url, 300),
    name: clean(d.name, 60)
  };

  if (clean(d.code, 60).toUpperCase() !== String(env.ADD_CODE).toUpperCase()) return json({ error: "Wrong code." }, 403);
  if (!site.url) return json({ error: "Paste a link." }, 400);

  if (site.url && !/^https?:\/\//i.test(site.url)) site.url = "https://" + site.url;
  let u;
  try { u = new URL(site.url); } catch { return json({ error: "That link doesn't look right." }, 400); }
  if (!/^https?:$/.test(u.protocol)) return json({ error: "That link doesn't look right." }, 400);
  site.url = u.href;
  if (!site.name) {
    const host = u.hostname.replace(/^www\./, "").split(".")[0];
    site.name = host.charAt(0).toUpperCase() + host.slice(1);
  }

  const sites = await read(env);
  if (sites.some((s) => s.url.replace(/\/$/, "") === site.url.replace(/\/$/, "")))
    return json({ error: "Someone already added that one." }, 409);

  site.added = new Date().toISOString();
  sites.push(site);
  await env.SITES.put(KEY, JSON.stringify(sites));
  // Take the hero screenshot right away, so it's ready on first hover
  if (ctx) ctx.waitUntil(capture(env, site.url).catch(() => {}));
  return json(site, 201);
}
