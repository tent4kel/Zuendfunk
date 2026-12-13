import { SHOW_IMAGE_URL, squareArtwork } from "../../../../lib/artwork";
import { getBroadcast } from "../../../../lib/br";

// Square artwork for the podcast feed: /api/artwork/show-v2.jpg for the feed
// itself, /api/artwork/<BR broadcast ID>-v2.jpg for an episode. The version
// only changes the URL (see artworkPath in lib/podcast.ts); older URLs keep working.

export const runtime = "nodejs";

const FILE = /^(show|\d+)(?:-v\d+)?\.jpg$/;

type Context = { params: Promise<{ file: string }> };

export async function GET(_request: Request, { params }: Context) {
  const id = (await params).file.match(FILE)?.[1];
  if (!id) return new Response("Not found", { status: 404 });

  try {
    let imageUrl = SHOW_IMAGE_URL;
    if (id !== "show") {
      const broadcast = await getBroadcast(id);
      if (!broadcast) return new Response("Not found", { status: 404 });
      imageUrl = broadcast.imageUrl ?? SHOW_IMAGE_URL;
    }

    const image = await fetch(imageUrl, {
      signal: AbortSignal.timeout(10_000),
      next: { revalidate: 86_400 }
    });
    if (!image.ok) throw new Error(`BR returned ${image.status} for ${imageUrl}`);

    const jpeg = await squareArtwork(
      new Uint8Array(await image.arrayBuffer()),
      imageUrl === SHOW_IMAGE_URL ? "graphic" : "photo"
    );

    // /api/episode embeds this image, and the length of its files depends on
    // it, so the CDN keeps one version for a long time.
    return new Response(Buffer.from(jpeg), {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(jpeg.length),
        "Cache-Control": "public, max-age=86400, s-maxage=2592000"
      }
    });
  } catch (error) {
    console.error(error);
    return new Response("Artwork not available", { status: 502 });
  }
}
