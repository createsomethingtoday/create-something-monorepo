/**
 * Start limit for the routes that begin a crawl. These routes need no login,
 * and one start can read up to 1000 pages. One network address may begin
 * START_LIMIT runs in START_LIMIT_WINDOW_MS.
 *
 * Mode (variable GSAP_START_LIMIT_MODE):
 * - "off" (default): no count.
 * - "shadow": count, and log a start that "on" would refuse. Never refuse.
 * - "on": refuse the start with HTTP 429.
 *
 * A server caller that sends the shared key (secret GSAP_CALLER_KEY, header
 * X-Gsap-Caller-Key) is not counted. Many people reach the worker through one
 * server address, so a count by address would stop all of them together.
 *
 * A request with no client address is not limited, and a failure of the
 * counter never blocks a run.
 */

export const START_LIMIT = 10;
export const START_LIMIT_WINDOW_MS = 60_000;
export const CALLER_KEY_HEADER = "X-Gsap-Caller-Key";

const CRAWL_PATHS = new Set(["/crawlWebsite", "/api/crawlWebsite"]);
const START_PATHS = new Set([
  "/validateGsap",
  "/api/gsapValidation",
  "/validateGsapUsage",
  "/api/validateGsapUsage",
  ...CRAWL_PATHS
]);

export function startLimitMode(env) {
  const mode = String(env?.GSAP_START_LIMIT_MODE ?? "").trim().toLowerCase();
  return mode === "on" || mode === "shadow" ? mode : "off";
}

/** True when the request begins work. A poll of a queued crawl (it names an instanceId) is not a start. */
export function isStartRequest(path, requestData) {
  if (!START_PATHS.has(path)) return false;
  return !(CRAWL_PATHS.has(path) && requestData?.instanceId);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** True when the request holds the shared key. Digests are compared, so the time taken does not show how much of a key matched. */
export async function hasCallerKey(request, env) {
  const expected = typeof env?.GSAP_CALLER_KEY === "string" ? env.GSAP_CALLER_KEY.trim() : "";
  const sent = (request.headers.get(CALLER_KEY_HEADER) ?? "").trim();
  if (!expected || !sent) return false;
  const [a, b] = await Promise.all([sha256Hex(expected), sha256Hex(sent)]);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

/** True when the worker must refuse this start. */
export async function startRateLimited(request, env, path, requestData) {
  const mode = startLimitMode(env);
  if (mode === "off" || !isStartRequest(path, requestData)) return false;
  if (await hasCallerKey(request, env)) return false;
  const address = request.headers.get("cf-connecting-ip");
  const namespace = env?.START_LIMIT_DO;
  if (!address || !namespace) return false;
  try {
    // One Durable Object for each address counts and decides in a single step, so every
    // isolate sees the same number and starts at the same moment cannot slip past the limit.
    const stub = namespace.get(namespace.idFromName(`start-limit:${await sha256Hex(address)}`));
    const response = await stub.fetch("https://internal/start-limit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ limit: START_LIMIT, windowMs: START_LIMIT_WINDOW_MS })
    });
    if (!response.ok) return false;
    const { limited } = await response.json();
    if (limited !== true) return false;
    if (mode === "shadow") {
      // No address in the log line: the count is by address, the record is not.
      console.log(JSON.stringify({ event: "start_limit_shadow", path }));
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function rateLimitedResponse(corsHeaders = {}) {
  return new Response(
    JSON.stringify({
      error: "Too many validation runs from this network in one minute. Wait one minute, then run again.",
      reason: "rate_limited"
    }),
    {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": "60", ...corsHeaders }
    }
  );
}

export class StartLimitDurableObject {
  constructor(state) {
    this.state = state;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/start-limit" || request.method !== "POST") {
      return new Response("Not found", { status: 404 });
    }
    // Count and decide in one place. This object does one storage step at a time, so two
    // starts at the same moment cannot both read the old count.
    const { limit, windowMs } = await request.json();
    const now = Date.now();
    const starts = ((await this.state.storage.get("starts")) ?? []).filter((at) => now - at < windowMs);
    const limited = starts.length >= limit;
    if (!limited) starts.push(now);
    await this.state.storage.put("starts", starts);
    // One window after the last request, every stored start is out of date. Then the alarm empties the storage.
    await this.state.storage.setAlarm(now + windowMs);
    return new Response(JSON.stringify({ limited }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  }

  async alarm() {
    await this.state.storage.deleteAll();
  }
}
