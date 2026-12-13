import { createHash } from "node:crypto";
import { berlinDate } from "../../../../lib/berlin-time";
import { getBroadcast } from "../../../../lib/br";
import { editedChunks, parseRange, rangeStream, sizeFromEtag } from "../../../../lib/byte-range";
import { buildUdta, m4aEdits } from "../../../../lib/mp4-metadata";
import { artworkPath } from "../../../../lib/podcast";
import { hourlyRecordings, recordingUrl } from "../../../../lib/stream";

// Serves a broadcast as an .m4a file that Apple Podcasts can play:
// /api/episode/<BR broadcast ID>.m4a, or <ID>-2.m4a for the second hour of
// a longer show. The audio is BR's one-hour recording, passed through
// unchanged. This route adds what BR's server lacks (a length, byte ranges,
// an audio content type) and appends tags and artwork.

export const runtime = "nodejs";
export const maxDuration = 300;

const FILE = /^(\d+)(?:-([2-9]))?\.m4a$/;

async function serve(request: Request, file: string, withBody: boolean) {
  const match = file.match(FILE);
  if (!match) return new Response("Not found", { status: 404 });

  const [, id, partText] = match;
  const part = Number(partText ?? 1);

  const broadcast = await getBroadcast(id).catch((error) => {
    console.error(error);
    return undefined;
  });
  if (broadcast === undefined) return new Response("BR not reachable", { status: 502 });
  if (broadcast === null) return new Response("Not found", { status: 404 });

  const recordings = hourlyRecordings(broadcast.date, broadcast.startTime, broadcast.endTime);
  const recording = recordings[part - 1];
  if (!recording) return new Response("Not found", { status: 404 });

  // The cover comes from the CDN-cached artwork route, so that every request
  // embeds the same bytes and the length of the file stays the same.
  const artwork = await fetch(new URL(artworkPath(id), request.url), {
    signal: AbortSignal.timeout(20_000)
  }).catch(() => null);
  if (!artwork?.ok) return new Response("Artwork not available", { status: 502 });

  const udta = buildUdta({
    title: recordings.length > 1
      ? `${broadcast.title} (Teil ${part}/${recordings.length})`
      : broadcast.title,
    artist: broadcast.presenters,
    albumArtist: "Bayern 2",
    album: "Zündfunk",
    date: berlinDate(broadcast.date, broadcast.startTime).toISOString().replace(".000Z", "Z"),
    genre: "Podcast",
    description: broadcast.description,
    cover: { bytes: new Uint8Array(await artwork.arrayBuffer()), type: "jpeg" }
  });

  const upstream = await fetch(recordingUrl(recording.date, recording.hour), {
    cache: "no-store",
    signal: request.signal
  }).catch(() => null);

  const originalSize = sizeFromEtag(upstream?.headers.get("etag") ?? null);

  if (!upstream?.ok || !upstream.body || originalSize === null) {
    await upstream?.body?.cancel();
    return new Response("Recording not available", {
      status: upstream?.status === 404 ? 404 : 502
    });
  }

  const size = originalSize + udta.length;
  const tagsHash = createHash("sha1").update(udta).digest("hex").slice(0, 12);

  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Content-Type": "audio/x-m4a",
    ETag: `"${originalSize.toString(16)}-${tagsHash}"`,
    // Browsers may keep it; Vercel's CDN must not store 57 MB responses.
    "Cache-Control": "public, max-age=86400"
  });

  const range = parseRange(request.headers.get("range"), size);

  if (range === "unsatisfiable") {
    await upstream.body.cancel();
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }

  const { start, end } = range ?? { start: 0, end: size - 1 };
  headers.set("Content-Length", String(end - start + 1));
  if (range) headers.set("Content-Range", `bytes ${start}-${end}/${size}`);

  if (!withBody) {
    await upstream.body.cancel();
    return new Response(null, { status: range ? 206 : 200, headers });
  }

  const chunks = editedChunks(upstream.body, originalSize, m4aEdits(originalSize, udta));
  return new Response(rangeStream(chunks, { start, end }), {
    status: range ? 206 : 200,
    headers
  });
}

type Context = { params: Promise<{ file: string }> };

export async function GET(request: Request, { params }: Context) {
  return serve(request, (await params).file, true);
}

export async function HEAD(request: Request, { params }: Context) {
  return serve(request, (await params).file, false);
}
