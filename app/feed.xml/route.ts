import { getEpisodes, secondsUntilNextRefresh } from "../../lib/br";
import { buildFeed, nextPublication } from "../../lib/podcast";

// The podcast feed, built from the same episode list as the website.

export const runtime = "nodejs";

// How soon to retry when some BR pages could not be fetched.
const INCOMPLETE_MAX_AGE = 300;

export async function GET(request: Request) {
  try {
    const { episodes, complete } = await getEpisodes();
    const now = new Date();

    // Rebuild at the daily refresh, which finds new broadcasts, or earlier
    // when an hour of a listed broadcast is due to come online.
    const next = nextPublication(episodes, now);
    const untilPublication = next
      ? Math.max(60, Math.ceil((next.getTime() - now.getTime()) / 1000))
      : Infinity;
    const untilRefresh = Math.min(secondsUntilNextRefresh(now), untilPublication);
    const maxAge = complete ? untilRefresh : Math.min(INCOMPLETE_MAX_AGE, untilRefresh);

    return new Response(buildFeed(episodes, new URL(request.url).origin, now), {
      headers: {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "Cache-Control": `public, s-maxage=${maxAge}, stale-while-revalidate=86400`
      }
    });
  } catch (error) {
    console.error(error);
    return new Response("BR-Daten konnten nicht geladen werden.", { status: 502 });
  }
}
