import { NextResponse } from "next/server";
import { getMegaFileNode, getMimeType } from "@/lib/mega/megaService";

export const runtime = "nodejs";

function webStreamFromNodeReadable(nodeStream) {
  return new ReadableStream({
    start(controller) {
      nodeStream.on("data", (chunk) => {
        controller.enqueue(new Uint8Array(chunk));
      });
      nodeStream.on("end", () => {
        try {
          controller.close();
        } catch {}
      });
      nodeStream.on("error", (err) => {
        try {
          controller.error(err);
        } catch {}
      });
    },
    cancel() {
      try {
        nodeStream.destroy();
      } catch {}
    },
  });
}

export async function GET(request, context) {
  try {
    const resolvedParams = await context.params;
    const nodeId = resolvedParams?.nodeId;
    if (!nodeId) {
      return NextResponse.json({ error: "Missing nodeId" }, { status: 400 });
    }

    const sessionCookie =
      request.cookies.get("__Secure-AdminSession")?.value ||
      request.cookies.get("admin_session")?.value;
    const idToken = request.nextUrl?.searchParams?.get("auth") || null;
    if (!sessionCookie && !idToken) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const fileNode = await getMegaFileNode(nodeId, idToken);
    if (!fileNode || fileNode.directory) {
      return NextResponse.json({ error: "File not found in MEGA" }, { status: 404 });
    }

    const fileSize = Number(fileNode.size) || 0;
    const fileName = fileNode.name || `${nodeId}.bin`;
    const mimeType = getMimeType(fileName);
    const forceDownload = request.nextUrl?.searchParams?.get("download") === "1";
    const rangeHeader = request.headers.get("range");

    const baseHeaders = {
      "Content-Type": mimeType,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600",
      "Content-Disposition": `${forceDownload ? "attachment" : "inline"}; filename="${encodeURIComponent(fileName)}"`,
    };

    if (rangeHeader && fileSize > 0) {
      const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
        if (start >= 0 && start <= end && end < fileSize) {
          const chunkStream = fileNode.download({ start, end });
          return new Response(webStreamFromNodeReadable(chunkStream), {
            status: 206,
            headers: {
              ...baseHeaders,
              "Content-Range": `bytes ${start}-${end}/${fileSize}`,
              "Content-Length": String(end - start + 1),
            },
          });
        }
      }
    }

    const fullStream = fileNode.download({});
    const headers = { ...baseHeaders };
    if (fileSize > 0) {
      headers["Content-Length"] = String(fileSize);
    }

    return new Response(webStreamFromNodeReadable(fullStream), {
      status: 200,
      headers,
    });
  } catch (err) {
    console.error("[/api/mega/file] Streaming error:", err.message);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
