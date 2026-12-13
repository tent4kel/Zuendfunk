import sharp from "sharp";

// Apple wants square artwork of 1400 to 3000 pixels; BR only publishes 16:9.
export const ARTWORK_SIZE = 1400;

// Baseline (not progressive) JPEG, the most widely accepted kind.
const JPEG_OPTIONS = { quality: 85, progressive: false, chromaSubsampling: "4:2:0" } as const;

// The Zündfunk programme image, used for the feed and for broadcasts without one.
export const SHOW_IMAGE_URL =
  "https://www.br.de/radio/bayern2/sendungen/zuendfunk/sendungsbild112~_v-img__16__9__xl_-d31c35f8186ebeb80b0cd843a7c267a0e0c81647.png?version=70639";

/**
 * Fits the whole image into a square, so that nothing is cropped away.
 * Photos go in the middle, on a blurred and enlarged copy of themselves.
 * A flat graphic goes at the bottom, on its own background colour.
 */
export async function squareArtwork(
  image: Uint8Array,
  layout: "photo" | "graphic" = "photo"
): Promise<Uint8Array> {
  if (layout === "graphic") {
    const { data } = await sharp(image)
      .extract({ left: 0, top: 0, width: 1, height: 1 })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const jpeg = await sharp(image)
      .resize(ARTWORK_SIZE, ARTWORK_SIZE, {
        fit: "contain",
        position: "bottom",
        background: { r: data[0], g: data[1], b: data[2] }
      })
      .flatten({ background: { r: data[0], g: data[1], b: data[2] } })
      .jpeg(JPEG_OPTIONS)
      .toBuffer();

    return new Uint8Array(jpeg);
  }

  const background = await sharp(image)
    .resize(ARTWORK_SIZE, ARTWORK_SIZE, { fit: "cover" })
    .blur(60)
    .modulate({ brightness: 0.8 })
    .toBuffer();

  const foreground = await sharp(image)
    .resize(ARTWORK_SIZE, ARTWORK_SIZE, { fit: "inside" })
    .toBuffer();

  const jpeg = await sharp(background)
    .composite([{ input: foreground, gravity: "center" }])
    .jpeg(JPEG_OPTIONS)
    .toBuffer();

  return new Uint8Array(jpeg);
}
