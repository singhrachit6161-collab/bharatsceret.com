import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { recordSiteEvent, referrerHostOf } from "@/lib/analytics";
import { clientIp, rateLimit } from "@/lib/rate-limit";

/** Page-view beacon from the storefront (see SiteTracker). Counts visitors and page views only. */
const schema = z.object({
  path: z.string().max(200).regex(/^\/[^\s]*$/),
  referrer: z.string().max(500).optional(),
});

export async function POST(request: NextRequest) {
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return new NextResponse(null, { status: 204 });
  if (!rateLimit(`pv:${await clientIp()}`, 120, 60_000)) return new NextResponse(null, { status: 204 });
  const path = body.data.path.split("?")[0].slice(0, 200);
  if (path.startsWith("/admin") || path.startsWith("/api")) return new NextResponse(null, { status: 204 });
  await recordSiteEvent("pageview", { path, referrerHost: referrerHostOf(body.data.referrer, request.nextUrl.hostname) });
  return new NextResponse(null, { status: 204 });
}
