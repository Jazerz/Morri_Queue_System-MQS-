export const CAMERA_IMAGE_BUCKET = "camera-model-images";
export const CAMERA_IMAGE_TYPES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
];
export const CAMERA_IMAGE_MAX_BYTES = 3 * 1024 * 1024;

export function cameraImageError(file: File) {
  if (!CAMERA_IMAGE_TYPES.includes(file.type) || file.size === 0)
    return "กรุณาเลือกไฟล์รูป JPG, PNG หรือ WebP";
  if (file.size > CAMERA_IMAGE_MAX_BYTES) return "รูปภาพต้องมีขนาดไม่เกิน 3 MB";
}

export async function hasCameraImageSignature(file: File) {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  switch (file.type) {
    case "image/jpeg":
      return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    case "image/png":
      return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
        (byte, index) => header[index] === byte,
      );
    case "image/webp":
      return (
        String.fromCharCode(...header.slice(0, 4)) === "RIFF" &&
        String.fromCharCode(...header.slice(8, 12)) === "WEBP"
      );
    default:
      return false;
  }
}
