import { NextResponse } from "next/server";
import { verifyDeviceUploadAuth } from "@/lib/mega/deviceAuth";
import { uploadBufferToMega } from "@/lib/mega/megaService";

export const runtime = "nodejs";

export async function POST(request) {
  const authCheck = verifyDeviceUploadAuth(request);
  if (!authCheck.valid) {
    return NextResponse.json({ error: authCheck.error }, { status: 401 });
  }

  try {
    const rawName = request.headers.get("x-file-name") || `upload_${Date.now()}.bin`;
    const fileName = decodeURIComponent(rawName).replace(/[\\/:*?"<>|]+/g, "_");
    const folderName = request.headers.get("x-mega-folder") || "Stealth_Backup";
    const idToken = request.headers.get("x-firebase-auth") || null;

    const arrayBuf = await request.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    if (buffer.length === 0) {
      return NextResponse.json({ error: "Empty file payload" }, { status: 400 });
    }

    const result = await uploadBufferToMega({
      fileName,
      buffer,
      folderName,
      firebaseIdToken: idToken,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err) {
    const status = err.code === "MEGA_NOT_CONFIGURED" ? 503 : 500;
    return NextResponse.json({ error: err.message }, { status });
  }
}
