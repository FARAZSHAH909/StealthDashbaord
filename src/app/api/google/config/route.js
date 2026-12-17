import { NextResponse } from "next/server";
import { secureApiHandler } from "@/lib/api/secureApiHandler";
import {
  getGoogleOAuthAppConfig,
  saveGoogleOAuthAppConfig,
  listConnectedGoogleAccounts,
  saveConnectedGoogleAccount,
  removeConnectedGoogleAccount,
  unsealPayload,
} from "@/lib/google/googleService";

export const runtime = "nodejs";

function extractToken(request) {
  const h = request.headers.get("authorization") || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : null;
}

export const GET = secureApiHandler({
  allowedMethods: ["GET"],
  requiredRole: "admin",
  handler: async ({ request }) => {
    const idToken = extractToken(request);
    const appConfig = await getGoogleOAuthAppConfig(idToken);
    const accounts = await listConnectedGoogleAccounts(idToken);

    return NextResponse.json({
      configured: Boolean(appConfig?.clientId && appConfig?.clientSecret),
      clientIdPreview: appConfig?.clientId
        ? `${appConfig.clientId.slice(0, 14)}...${appConfig.clientId.slice(-18)}`
        : "",
      clientId: appConfig?.clientId || "",
      source: appConfig?.source || "none",
      accounts,
    });
  },
});

export const POST = secureApiHandler({
  allowedMethods: ["POST"],
  requiredRole: "admin",
  handler: async ({ request, body }) => {
    const idToken = extractToken(request);
    const action = String(body?.action || "save_app");

    if (action === "finalize_oauth") {
      const sealed = String(body?.finalizeToken || "");
      const payload = unsealPayload(sealed, 20 * 60 * 1000);
      if (!payload || !payload.email || !payload.refreshToken) {
        return NextResponse.json(
          { error: "OAuth finalization token is invalid or expired. Please reconnect." },
          { status: 400 }
        );
      }

      const saved = await saveConnectedGoogleAccount({
        email: payload.email,
        name: payload.name || "",
        picture: payload.picture || "",
        refreshToken: payload.refreshToken,
        deviceId: payload.deviceId || "",
        scopes: payload.scopes || "",
        connectedAt: payload.connectedAt || Date.now(),
        firebaseIdToken: idToken,
      });

      return NextResponse.json({ success: true, account: saved });
    }

    const clientId = String(body?.clientId || "").trim();
    const clientSecret = String(body?.clientSecret || "").trim();
    if (!clientId || !clientSecret) {
      return NextResponse.json(
        { error: "Both Google OAuth Client ID and Client Secret are required." },
        { status: 400 }
      );
    }

    await saveGoogleOAuthAppConfig({ clientId, clientSecret, firebaseIdToken: idToken });
    return NextResponse.json({ success: true, configured: true });
  },
});

export const DELETE = secureApiHandler({
  allowedMethods: ["DELETE"],
  requiredRole: "admin",
  handler: async ({ request }) => {
    const idToken = extractToken(request);
    const accountKey = request.nextUrl?.searchParams?.get("accountKey") || "";
    if (!accountKey) {
      return NextResponse.json({ error: "accountKey is required." }, { status: 400 });
    }
    await removeConnectedGoogleAccount(accountKey, idToken);
    return NextResponse.json({ success: true });
  },
});
