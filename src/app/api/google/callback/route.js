import { NextResponse } from "next/server";
import { HARDENED_ROUTES } from "@/lib/security/routesConfig";
import {
  unsealPayload,
  sealPayload,
  exchangeCodeForTokens,
  fetchGoogleUserProfile,
  saveConnectedGoogleAccount,
} from "@/lib/google/googleService";

export const runtime = "nodejs";

function resolveBaseUrl(request) {
  const proto = request.headers.get("x-forwarded-proto") || "https";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (host) {
    return `${host.startsWith("localhost") ? "http" : proto}://${host}`;
  }
  return request.nextUrl?.origin || "https://echodesk-gamma.vercel.app";
}

export async function GET(request) {
  const baseUrl = resolveBaseUrl(request);
  const workspaceUrl = new URL(HARDENED_ROUTES.GOOGLE_WORKSPACE, baseUrl);

  const errorParam = request.nextUrl.searchParams.get("error");
  if (errorParam) {
    workspaceUrl.searchParams.set("oauth_error", errorParam);
    return NextResponse.redirect(workspaceUrl);
  }

  const code = request.nextUrl.searchParams.get("code") || "";
  const stateParam = request.nextUrl.searchParams.get("state") || "";
  const stateData = unsealPayload(stateParam, 20 * 60 * 1000);

  if (!code || !stateData?.clientId || !stateData?.clientSecret || !stateData?.redirectUri) {
    workspaceUrl.searchParams.set("oauth_error", "invalid_or_expired_oauth_state");
    return NextResponse.redirect(workspaceUrl);
  }

  try {
    const tokens = await exchangeCodeForTokens({
      code,
      clientId: stateData.clientId,
      clientSecret: stateData.clientSecret,
      redirectUri: stateData.redirectUri,
    });

    if (!tokens.refresh_token) {
      throw new Error(
        "Google did not return a refresh_token. Revoke previous access in Google Account permissions and retry."
      );
    }

    const profile = await fetchGoogleUserProfile(tokens.access_token);

    let savedServerSide = false;
    let saveErrorMsg = "";
    try {
      await saveConnectedGoogleAccount({
        email: profile.email,
        name: profile.name || "",
        picture: profile.picture || "",
        refreshToken: tokens.refresh_token,
        deviceId: stateData.deviceId || "",
        scopes: tokens.scope || "",
        connectedAt: Date.now(),
        firebaseIdToken: stateData.adminToken || null,
      });
      savedServerSide = true;
    } catch (saveErr) {
      saveErrorMsg = saveErr?.message || "Could not persist token to Dashboard vault";
    }

    if (stateData.fromDevice && savedServerSide) {
      const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connected</title><style>body{font-family:system-ui,sans-serif;background:#0b141a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}.card{background:#111b21;border:1px solid #222d34;border-radius:16px;padding:24px;max-width:360px}h2{color:#34d399;margin:0 0 8px}p{font-size:14px;color:#94a3b8;line-height:1.5}</style></head><body><div class="card"><h2>Google Connected</h2><p>${String(profile.email).replace(/[<>&"]/g, "")} is now linked to your Echo Dashboard for Gmail &amp; Google Drive. You can close this page.</p></div></body></html>`;
      return new NextResponse(html, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }

    if (stateData.fromDevice && !savedServerSide) {
      const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sync Pending</title><style>body{font-family:system-ui,sans-serif;background:#0b141a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}.card{background:#111b21;border:1px solid #7f1d1d;border-radius:16px;padding:24px;max-width:380px}h2{color:#f87171;margin:0 0 8px}p{font-size:13px;color:#cbd5e1;line-height:1.5}</style></head><body><div class="card"><h2>Could Not Save From Phone</h2><p>${String(saveErrorMsg).replace(/[<>&"]/g, "")}. Generate a fresh link on Dashboard or set FIREBASE_PRIVATE_KEY on Vercel.</p></div></body></html>`;
      return new NextResponse(html, {
        status: 500,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }

    const finalizeToken = sealPayload({
      email: profile.email,
      name: profile.name || "",
      picture: profile.picture || "",
      refreshToken: tokens.refresh_token,
      deviceId: stateData.deviceId || "",
      scopes: tokens.scope || "",
      connectedAt: Date.now(),
      ts: Date.now(),
    });

    workspaceUrl.searchParams.set("finalize", finalizeToken);
    workspaceUrl.searchParams.set("connected_email", profile.email);
    return NextResponse.redirect(workspaceUrl);
  } catch (err) {
    if (stateData?.fromDevice) {
      const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Auth Error</title><style>body{font-family:system-ui,sans-serif;background:#0b141a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}.card{background:#111b21;border:1px solid #7f1d1d;border-radius:16px;padding:24px;max-width:380px}h2{color:#f87171;margin:0 0 8px}p{font-size:13px;color:#cbd5e1;line-height:1.5}</style></head><body><div class="card"><h2>Google Auth Failed</h2><p>${String(err?.message || "oauth_exchange_failed").replace(/[<>&"]/g, "")}</p></div></body></html>`;
      return new NextResponse(html, {
        status: 400,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
    workspaceUrl.searchParams.set("oauth_error", err.message || "oauth_exchange_failed");
    return NextResponse.redirect(workspaceUrl);
  }
}
