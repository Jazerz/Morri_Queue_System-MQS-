import { z } from "zod";
import { AccessError, requireAdmin } from "@/lib/auth";
import { CAMERA_IMAGE_BUCKET, CAMERA_IMAGE_TYPES } from "@/lib/camera-images";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string }> },
) {
  const headers = { "Cache-Control": "private, no-store" };
  const { path } = await params;
  const parts = path.split("_");
  if (parts.length > 2 || !parts.every((p) => z.uuidv4().safeParse(p).success))
    return new Response(null, { status: 404, headers });

  try {
    const { db, workspaceId, membership } = await requireAdmin();
    if (
      parts.length === 2
        ? parts[0] !== workspaceId
        : membership.plan !== "legacy"
    )
      return new Response(null, { status: 404, headers });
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
