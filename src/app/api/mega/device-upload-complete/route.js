import { NextResponse } from "next/server";
import { verifyDeviceUploadAuth } from "@/lib/mega/deviceAuth";
import { completeMegaUploadSlot } from "@/lib/mega/megaService";

export const runtime = "nodejs";

export async function POST(request) {
  const authCheck = verifyDeviceUploadAuth(request);
  if (!authCheck.valid) {
    return NextResponse.json({ error: authCheck.error }, { status: 401 });
  }

  try {
    const idToken = request.headers.get("x-firebase-auth") || null;
    const body = await request.json();
    const { uploadToken, fileName, finalKeyBase64, folderName } = body || {};

    if (!uploadToken || !fileName || !finalKeyBase64) {
      return NextResponse.json(
        { error: "uploadToken, fileName, and finalKeyBase64 are required" },
        { status: 400 }
      );
    }

    const cleanName = String(fileName).replace(/[\\/:*?"<>|]+/g, "_");
    const result = await completeMegaUploadSlot({
      uploadToken,
      fileName: cleanName,
      finalKeyBase64,
      folderName: folderName || "Stealth_Backup",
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
