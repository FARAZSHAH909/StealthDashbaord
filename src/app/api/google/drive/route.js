import { NextResponse } from "next/server";
import { secureApiHandler } from "@/lib/api/secureApiHandler";
import {
  resolveGoogleAccessTokenForAccount,
  listGoogleDriveFiles,
} from "@/lib/google/googleService";

export const runtime = "nodejs";

export const GET = secureApiHandler({
  allowedMethods: ["GET"],
  requiredRole: "admin",
  handler: async ({ request }) => {
    const authHeader = request.headers.get("authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;

    const params = request.nextUrl?.searchParams;
    const accountKey = params?.get("accountKey") || "";
    const query = params?.get("q") || "";
    const category = params?.get("category") || "all";
    const pageToken = params?.get("pageToken") || "";
    const pageSize = Number(params?.get("limit") || 30);

    if (!accountKey) {
      return NextResponse.json({ error: "accountKey is required." }, { status: 400 });
    }

    try {
      const { accessToken, email } = await resolveGoogleAccessTokenForAccount(accountKey, idToken);
      const data = await listGoogleDriveFiles({
        accessToken,
        query,
        category,
        pageToken,
        pageSize,
      });
      return NextResponse.json({ email, ...data });
    } catch (err) {
      return NextResponse.json(
        { error: err.message || "Failed reading Google Drive files" },
        { status: 502 }
      );
    }
  },
});
