import { NextResponse } from "next/server";
import { secureApiHandler } from "@/lib/api/secureApiHandler";
import {
  resolveGoogleAccessTokenForAccount,
  listGmailMessages,
  getGmailMessageDetail,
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
    const messageId = params?.get("messageId") || "";
    const query = params?.get("q") || "";
    const pageToken = params?.get("pageToken") || "";
    const maxResults = Number(params?.get("limit") || 20);

    if (!accountKey) {
      return NextResponse.json({ error: "accountKey is required." }, { status: 400 });
    }

    try {
      const { accessToken, email } = await resolveGoogleAccessTokenForAccount(accountKey, idToken);

      if (messageId) {
        const message = await getGmailMessageDetail({ accessToken, messageId });
        return NextResponse.json({ email, message });
      }

      const data = await listGmailMessages({ accessToken, query, pageToken, maxResults });
      return NextResponse.json({ email, ...data });
    } catch (err) {
      return NextResponse.json(
        { error: err.message || "Failed reading Gmail messages" },
        { status: 502 }
      );
    }
  },
});
