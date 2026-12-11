/** Reads the QR code in a picture or a camera frame (v1's hrgiga-forum-qr-camera, with jsQR). */
export async function readQr(source: CanvasImageSource, width: number, height: number, maxSide = 900): Promise<string | null> {
	if (width <= 0 || height <= 0) return null;
	const { default: jsQR } = await import("jsqr");
	const scale = Math.min(1, maxSide / Math.max(width, height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) return null;
	ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
	const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
	return jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: "attemptBoth" })?.data?.trim() || null;
}

export async function readQrFromFile(file: File): Promise<string | null> {
	const bitmap = await createImageBitmap(file);
	try {
		return await readQr(bitmap, bitmap.width, bitmap.height, 1600);
	} finally {
		bitmap.close();
	}
}
