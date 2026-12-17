import { NextResponse } from "next/server";
import { secureApiHandler } from "@/lib/api/secureApiHandler";

export const runtime = "nodejs";

const RTDB_BASE = (
  process.env.FIREBASE_DATABASE_URL ||
  process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ||
  "https://stealthapp-50da2-default-rtdb.firebaseio.com"
).replace(/\/+$/, "");

function sanitizeDeviceId(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw.trim();
  return /^[A-Za-z0-9_-]{3,80}$/.test(cleaned) ? cleaned : "";
}

function extractBearerToken(request) {
  const authHeader = request.headers.get("authorization") || "";
  return authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
}

async function rtdbFetchJson(path, token, init = {}) {
  const authQuery = token ? `?auth=${encodeURIComponent(token)}` : "";
  const res = await fetch(`${RTDB_BASE}/${path}.json${authQuery}`, {
    ...init,
    cache: "no-store",
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const errMsg = data?.error || `HTTP ${res.status}`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const GET = secureApiHandler({
  allowedMethods: ["GET"],
  requiredRole: "admin",
  handler: async ({ request }) => {
    const token = extractBearerToken(request);
    const deviceId = sanitizeDeviceId(request.nextUrl?.searchParams?.get("deviceId") || "");

    try {
      if (deviceId) {
        const session = await rtdbFetchJson(`remote_sessions/${deviceId}`, token);
        return NextResponse.json({ session: session || null });
      }

      const [remoteSessions, deviceLocations, iceConfig] = await Promise.all([
        rtdbFetchJson("remote_sessions", token),
        rtdbFetchJson("device_locations", token),
        rtdbFetchJson("admin_config/webrtc_ice", token).catch(() => null),
      ]);

      return NextResponse.json({
        remoteSessions: remoteSessions || {},
        deviceLocations: deviceLocations || {},
        iceConfig: iceConfig || null,
      });
    } catch (err) {
      return NextResponse.json(
        { error: err.message || "Failed querying Firebase RTDB signaling state" },
        { status: err.status || 502 }
      );
    }
  },
});

export const PATCH = secureApiHandler({
  allowedMethods: ["PATCH", "POST"],
  requiredRole: "admin",
  handler: async ({ request, body }) => {
    const token = extractBearerToken(request);
    let parsed = body;
    if (!parsed || typeof parsed !== "object") {
      try {
        parsed = await request.json();
      } catch {
        return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
      }
    }

    const action = String(parsed?.action || "");
    const deviceId = sanitizeDeviceId(parsed?.deviceId || "");

    try {
      if (action === "ice_config" && parsed?.payload && typeof parsed.payload === "object") {
        await rtdbFetchJson("admin_config/webrtc_ice", token, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.payload),
        });
        return NextResponse.json({ ok: true });
      }

      if (!deviceId) {
        return NextResponse.json({ error: "Valid deviceId required" }, { status: 400 });
      }

      if (action === "push_ice" && parsed?.candidate && typeof parsed.candidate === "object") {
        await rtdbFetchJson(`remote_sessions/${deviceId}/ice_viewer`, token, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.candidate),
        });
        return NextResponse.json({ ok: true });
      }

      if (action === "update_session" && parsed?.payload && typeof parsed.payload === "object") {
        await rtdbFetchJson(`remote_sessions/${deviceId}`, token, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.payload),
        });
        return NextResponse.json({ ok: true });
      }

      return NextResponse.json({ error: "Unsupported signaling action" }, { status: 400 });
    } catch (err) {
      return NextResponse.json(
        { error: err.message || "Failed updating Firebase RTDB signaling state" },
        { status: err.status || 502 }
      );
    }
  },
});

export const POST = PATCH;
