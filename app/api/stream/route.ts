import { hourlyPlaylistUrls, joinPlaylists } from "../../../lib/stream";

export const runtime = "nodejs";

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_HOURS = 6;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const date = params.get("date") ?? "";
  const start = params.get("start") ?? "";
  const end = params.get("end") ?? "";

  if (!DATE.test(date) || !TIME.test(start) || !TIME.test(end)) {
    return new Response("Invalid broadcast time", { status: 400 });
  }

  const urls = hourlyPlaylistUrls(date, start, end);
  if (urls.length > MAX_HOURS) {
    return new Response("Broadcast too long", { status: 400 });
  }

  const results = await Promise.all(
    urls.map(async (url) => {
      try {
        const response = await fetch(url, {
          cache: "no-store",
          signal: AbortSignal.timeout(10_000)
        });
        return response.ok ? { url, text: await response.text() } : null;
      } catch (error) {
        console.warn(`Could not read BR playlist ${url}:`, error);
        return null;
      }
    })
  );

  // Later hours are missing while a show is still on air. Serve the hours
  // before the first gap so that positions on the timeline stay correct.
  const firstGap = results.indexOf(null);
  const available = results
    .slice(0, firstGap === -1 ? undefined : firstGap)
    .filter((part) => part !== null);

  if (available.length === 0) {
    return new Response("Recording not available", { status: 502 });
  }

  const maxAge = firstGap === -1 ? 86_400 : 60;

  return new Response(joinPlaylists(available), {
    headers: {
      "Content-Type": "application/vnd.apple.mpegurl",
      "Cache-Control": `public, s-maxage=${maxAge}`
    }
  });
}
