import { NextResponse } from "next/server";
import { secureApiHandler } from "@/lib/api/secureApiHandler";
import { resolveGoogleAccessTokenForAccount } from "@/lib/google/googleService";

export const runtime = "nodejs";

export const GET = secureApiHandler({
  allowedMethods: ["GET"],
  requiredRole: "admin",
  handler: async ({ request, context }) => {
    const resolvedParams = context?.params ? await context.params : {};
    const fileId = String(resolvedParams?.fileId || "").trim();
    const params = request.nextUrl?.searchParams;
    const accountKey = params?.get("accountKey") || "";
    const download = params?.get("download") === "1";

    const authHeader = request.headers.get("authorization") || "";
    const headerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
    const idToken = headerToken || params?.get("token") || null;

    if (!fileId || !accountKey) {
      return NextResponse.json({ error: "fileId and accountKey are required." }, { status: 400 });
    }

    try {
      const { accessToken } = await resolveGoogleAccessTokenForAccount(accountKey, idToken);

      const metaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=name,mimeType`,
        { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" }
      );
      const meta = await metaRes.json().catch(() => ({}));
      const mimeType = meta?.mimeType || "application/octet-stream";
      const fileName = String(meta?.name || fileId).replace(/["\r\n]/g, "");

      const isGoogleWorkspaceDoc = mimeType.startsWith("application/vnd.google-apps.");
      const downloadUrl = isGoogleWorkspaceDoc
        ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=application/pdf`
        : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;

      const fileRes = await fetch(downloadUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
      if (!fileRes.ok) {
        return NextResponse.json(
          { error: `Drive download HTTP ${fileRes.status}` },
          { status: fileRes.status }
        );
      }

      const headers = new Headers();
      headers.set("Content-Type", isGoogleWorkspaceDoc ? "application/pdf" : mimeType);
      headers.set(
        "Content-Disposition",
        `${download ? "attachment" : "inline"}; filename="${isGoogleWorkspaceDoc ? `${fileName}.pdf` : fileName}"`
      );
      return new NextResponse(fileRes.body, { status: 200, headers });
    } catch (err) {
      return NextResponse.json(
        { error: err.message || "Failed streaming Drive file" },
        { status: 502 }
      );
    }
  },
});
