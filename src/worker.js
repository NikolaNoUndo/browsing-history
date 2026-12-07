import { onRequestGet, onRequestPost } from "./sites.js";
import { onShot } from "./shot.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/sites") {
      if (request.method === "GET") return onRequestGet({ env });
      if (request.method === "POST") return onRequestPost({ request, env, ctx });
      return new Response("Method not allowed", { status: 405 });
    }
    if (url.pathname === "/api/shot") return onShot({ request, env });
    return env.ASSETS.fetch(request);
  }
};
