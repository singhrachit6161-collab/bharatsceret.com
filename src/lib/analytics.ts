import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { clientIp } from "@/lib/rate-limit";
import { isServiceRoleConfigured, serverEnv } from "@/lib/server-env";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * Privacy-safe site analytics. Nothing that identifies a person is stored:
 * a visitor is a salted hash of (day, IP, user agent) that rotates daily, so a
 * visitor counts once per day and cannot be followed across days. No cookies.
 */
export type SiteEvent = "pageview" | "product_view" | "add_to_cart" | "checkout" | "purchase";

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python|axios|node-fetch/i;

export function isBot(userAgent: string): boolean {
  return !userAgent || BOT.test(userAgent);
}

export function deviceOf(userAgent: string): "mobile" | "tablet" | "desktop" {
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/i.test(userAgent)) return "tablet";
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(userAgent)) return "mobile";
  return "desktop";
}

/** The visitor hash for the current request, or null when analytics is off or the client is a bot. */
export async function visitorHash(): Promise<{ hash: string; device: "mobile" | "tablet" | "desktop" } | null> {
  if (!isServiceRoleConfigured() || !serverEnv.viewHashSalt) return null;
  const h = await headers();
  const ua = h.get("user-agent") ?? "";
  if (isBot(ua)) return null;
  const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10); // India date
  const ip = await clientIp();
  const hash = createHash("sha256").update(`${serverEnv.viewHashSalt}|${day}|${ip}|${ua}`).digest("hex").slice(0, 32);
  return { hash, device: deviceOf(ua) };
}

/** Record a funnel step. Never throws: analytics must not break shopping. */
export async function recordSiteEvent(event: SiteEvent, opts: { path?: string; referrerHost?: string | null } = {}): Promise<void> {
  try {
    const v = await visitorHash();
    if (!v) return;
    await createServiceClient().rpc("record_site_event", {
      p_visitor_hash: v.hash,
      p_event: event,
      p_path: opts.path ?? null,
      p_referrer_host: opts.referrerHost ?? null,
      p_device: v.device,
    });
  } catch {
    // ignore
  }
}

/** Keep only the external referrer's host name (never the full URL, which can carry personal data). */
export function referrerHostOf(referrer: string | null | undefined, ownHost: string): string | null {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, "");
    if (!host || host === ownHost.toLowerCase().replace(/^www\./, "")) return null;
    return host.slice(0, 120);
  } catch {
    return null;
  }
}
