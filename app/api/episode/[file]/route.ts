import { parseRange, sizeFromEtag, sliceBody, type Patch } from "../../../../lib/byte-range";
import { recordingUrl } from "../../../../lib/stream";

// Serves one of BR's one-hour MP4 recordings as an .m4a file that Apple
// Podcasts can play, e.g. /api/episode/2026-12-12-19.m4a for 19:00–20:00.
// The audio is passed through unchanged. This route adds what BR's server
// lacks: a length, byte ranges and an audio content type.

export const runtime = "nodejs";
export const maxDuration = 300;

const FILE = /^(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))-([01]\d|2[0-3])\.m4a$/;

const ascii = (text: string) => new TextEncoder().encode(text);

// BR's files start with an "mp42" file type box, which players read as video.
// The M4A brand has the same length, so no other byte moves.
const AUDIO_BRAND: Patch = {
  offset: 0,
  expected: new Uint8Array([0, 0, 0, 24, ...ascii("ftypmp42"), 0, 0, 0, 0, ...ascii("isommp42")]),
  bytes: new Uint8Array([0, 0, 0, 24, ...ascii("ftypM4A "), 0, 0, 0, 0, ...ascii("M4A isom")])
};

async function serve(request: Request, file: string, withBody: boolean) {
  const match = file.match(FILE);
  if (!match) return new Response("Not found", { status: 404 });

  const upstream = await fetch(recordingUrl(match[1], Number(match[2])), {
    cache: "no-store",
    signal: request.signal
  }).catch(() => null);

  const size = sizeFromEtag(upstream?.headers.get("etag") ?? null);

  if (!upstream?.ok || !upstream.body || size === null) {
    await upstream?.body?.cancel();
    return new Response("Recording not available", {
      status: upstream?.status === 404 ? 404 : 502
    });
  }

  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Content-Type": "audio/x-m4a",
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

  if (!withBody) await upstream.body.cancel();

  return new Response(
    withBody ? sliceBody(upstream.body, { start, end }, [AUDIO_BRAND]) : null,
    { status: range ? 206 : 200, headers }
  );
}

type Context = { params: Promise<{ file: string }> };

export async function GET(request: Request, { params }: Context) {
  return serve(request, (await params).file, true);
}

export async function HEAD(request: Request, { params }: Context) {
  return serve(request, (await params).file, false);
}
