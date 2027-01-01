import { z } from "zod";
import { AccessError, requireAdmin } from "@/lib/auth";
import { CAMERA_IMAGE_BUCKET, CAMERA_IMAGE_TYPES } from "@/lib/camera-images";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string }> },
) {
  const headers = { "Cache-Control": "private, no-store" };
  const { path } = await params;
  if (!z.uuidv4().safeParse(path).success)
    return new Response(null, { status: 404, headers });

  try {
    const { db } = await requireAdmin();
    const { data, error } = await db.storage
      .from(CAMERA_IMAGE_BUCKET)
      .download(path);
    if (error || !data || !CAMERA_IMAGE_TYPES.includes(data.type))
      return new Response(null, { status: 404, headers });
    return new Response(data, {
      headers: {
        ...headers,
        "Content-Type": data.type,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return new Response(null, {
      status: error instanceof AccessError ? error.status : 500,
      headers,
    });
  }
}
