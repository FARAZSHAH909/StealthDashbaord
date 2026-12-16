import { NextResponse } from "next/server";
import { verifyDeviceUploadAuth } from "@/lib/mega/deviceAuth";
import { createMegaUploadSlot } from "@/lib/mega/megaService";

export const runtime = "nodejs";

export async function POST(request) {
  const authCheck = verifyDeviceUploadAuth(request);
  if (!authCheck.valid) {
    return NextResponse.json({ error: authCheck.error }, { status: 401 });
  }

  try {
    const idToken = request.headers.get("x-firebase-auth") || null;
    const body = await request.json();
    const size = Number(body?.size || 0);
    if (!Number.isFinite(size) || size <= 0) {
      return NextResponse.json({ error: "Valid file size is required" }, { status: 400 });
    }

    const slot = await createMegaUploadSlot(size, idToken);
    return NextResponse.json({
      success: true,
      uploadUrl: slot.uploadUrl,
    });
  } catch (err) {
    const status = err.code === "MEGA_NOT_CONFIGURED" ? 503 : 500;
    return NextResponse.json({ error: err.message }, { status });
  }
}
