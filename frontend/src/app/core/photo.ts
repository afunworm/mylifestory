const MAX_SIDE = 1600;
/** The server takes 750,000 bytes: what an assistant can still be shown in one answer. */
const MAX_BYTES = 700_000;

/**
 * A photo small enough to show an assistant and sharp enough for a page, as a JPEG data URL. Drawing it again also turns it upright
 * and leaves out what the camera wrote in the file, such as the place it was taken.
 */
export async function shrinkPhoto(file: File): Promise<string> {
  const img = await createImageBitmap(file).catch(() => { throw new Error(`${file.name} can't be opened here. Use a JPEG, PNG or WebP`); });
  try {
    for (let side = MAX_SIDE; ; side *= 0.75) {
      const scale = Math.min(1, side / Math.max(img.width, img.height)), canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const g = canvas.getContext('2d')!;
      g.fillStyle = '#fff'; // a see-through PNG would turn black
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.72]) {
        const url = canvas.toDataURL('image/jpeg', quality);
        if (url.length * 0.75 <= MAX_BYTES) return url;
      }
    }
  } finally { img.close(); }
}
