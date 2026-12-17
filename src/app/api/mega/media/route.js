import { NextResponse } from "next/server";
import { secureApiHandler } from "@/lib/api/secureApiHandler";
import { listMegaMedia } from "@/lib/mega/megaService";

export const runtime = "nodejs";

export const GET = secureApiHandler({
  allowedMethods: ["GET"],
  requiredRole: null,
  handler: async ({ request }) => {
    const params = request.nextUrl?.searchParams;
    const page = Number(params?.get("page") || 1);
    const limit = Number(params?.get("limit") || 10);
    const category = params?.get("category") || "all";
    const storageApp = params?.get("storageApp") || "all";
    const search = params?.get("search") || "";
    const forceRefresh = params?.get("refresh") === "1";

    const authHeader = request.headers.get("authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;

    try {
      const data = await listMegaMedia({
        page,
        limit,
        category,
        storageApp,
        search,
        forceRefresh,
        firebaseIdToken: idToken,
      });
      return NextResponse.json(data);
    } catch (err) {
      if (err.code === "MEGA_NOT_CONFIGURED") {
        return NextResponse.json({
          configured: false,
          account: null,
          counts: { all: 0, photos: 0, videos: 0, audios: 0, documents: 0 },
          total: 0,
          page: 1,
          limit,
          hasMore: false,
          items: [],
          message: "MEGA account credentials not configured yet.",
        });
      }
      console.error("[/api/mega/media] Error:", err.message);
      return NextResponse.json(
        { error: err.message || "Failed to load MEGA inventory" },
        { status: 500 }
      );
    }
  },
});
