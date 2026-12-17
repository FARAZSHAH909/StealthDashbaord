import crypto from "crypto";
import { NextResponse } from "next/server";
import { secureApiHandler } from "@/lib/api/secureApiHandler";
import {
  getGoogleOAuthAppConfig,
  buildGoogleOAuthUrl,
  sealPayload,
} from "@/lib/google/googleService";

export const runtime = "nodejs";

const RTDB_URL = (
  process.env.FIREBASE_DATABASE_URL ||
  process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ||
  "https://stealthapp-50da2-default-rtdb.firebaseio.com"
).replace(/\/+$/, "");

function resolveOrigin(request) {
  const proto = request.headers.get("x-forwarded-proto") || "https";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (host) {
    return `${host.startsWith("localhost") ? "http" : proto}://${host}`;
  }
  return request.nextUrl?.origin || "https://echodesk-gamma.vercel.app";
}

export const POST = secureApiHandler({
  allowedMethods: ["POST"],
  requiredRole: "admin",
  handler: async ({ request, body }) => {
    const authHeader = request.headers.get("authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;

    const appConfig = await getGoogleOAuthAppConfig(idToken);
    if (!appConfig?.clientId || !appConfig?.clientSecret) {
      return NextResponse.json(
        { error: "Configure Google OAuth Client ID and Secret first." },
        { status: 400 }
      );
    }

    const deviceId = String(body?.deviceId || "").trim();
    const pushToDevice = Boolean(body?.pushToDevice && deviceId);
    const origin = resolveOrigin(request);
    const redirectUri = `${origin}/api/google/callback`;

    const state = sealPayload({
      clientId: appConfig.clientId,
      clientSecret: appConfig.clientSecret,
      redirectUri,
      deviceId,
      fromDevice: pushToDevice || Boolean(body?.copyMode),
      adminToken: idToken || "",
      nonce: crypto.randomBytes(12).toString("hex"),
      ts: Date.now(),
    });

    const authUrl = buildGoogleOAuthUrl({
      clientId: appConfig.clientId,
      redirectUri,
      state,
    });

    if (pushToDevice && /^[A-Za-z0-9_-]{3,80}$/.test(deviceId)) {
      const authQuery = idToken ? `?auth=${encodeURIComponent(idToken)}` : "";
      await fetch(`${RTDB_URL}/remote_sessions/${deviceId}.json${authQuery}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          google_oauth_url: authUrl,
          google_oauth_request_id: `goauth_${Date.now()}`,
          google_oauth_requested_at: Date.now(),
        }),
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      authUrl,
      redirectUri,
      pushedToDevice: pushToDevice,
    });
  },
});
