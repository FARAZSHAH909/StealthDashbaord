import { NextResponse } from "next/server";
import { secureApiHandler } from "@/lib/api/secureApiHandler";
import {
  getMegaCredentials,
  saveMegaCredentials,
  getMegaStorage,
} from "@/lib/mega/megaService";

export const runtime = "nodejs";

export const GET = secureApiHandler({
  allowedMethods: ["GET"],
  requiredRole: null,
  handler: async ({ request }) => {
    const authHeader = request.headers.get("authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
    const creds = await getMegaCredentials(idToken);
    if (!creds) {
      return NextResponse.json({
        configured: false,
        email: "",
        folderName: "Stealth_Backup",
        source: "none",
      });
    }

    let connected = false;
    let spaceUsed = 0;
    let spaceTotal = 0;
    let errorMessage = null;

    try {
      const { storage } = await getMegaStorage(false, idToken);
      connected = storage?.status === "ready";
      const info = await storage.getAccountInfo();
      spaceUsed = Number(info?.spaceUsed) || 0;
      spaceTotal = Number(info?.spaceTotal) || 0;
    } catch (err) {
      errorMessage = err.message;
    }

    return NextResponse.json({
      configured: true,
      connected,
      email: creds.email,
      folderName: creds.folderName || "Stealth_Backup",
      source: creds.source,
      spaceUsed,
      spaceTotal,
      error: errorMessage,
    });
  },
});

export const POST = secureApiHandler({
  allowedMethods: ["POST"],
  requiredRole: null,
  handler: async ({ request, body }) => {
    const authHeader = request.headers.get("authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
    const email = String(body?.email || "").trim();
    const password = String(body?.password || "");
    const folderName = String(body?.folderName || "Stealth_Backup").trim();

    if (!email || !password) {
      return NextResponse.json(
        { error: "Both MEGA email and password are required." },
        { status: 400 }
      );
    }

    await saveMegaCredentials({ email, password, folderName, firebaseIdToken: idToken });

    try {
      const { storage } = await getMegaStorage(true, idToken);
      const info = await storage.getAccountInfo();
      return NextResponse.json({
        success: true,
        connected: true,
        email,
        folderName,
        spaceUsed: Number(info?.spaceUsed) || 0,
        spaceTotal: Number(info?.spaceTotal) || 0,
      });
    } catch (err) {
      return NextResponse.json(
        {
          success: false,
          error: "Saved credentials, but MEGA login failed: " + err.message,
        },
        { status: 400 }
      );
    }
  },
});
