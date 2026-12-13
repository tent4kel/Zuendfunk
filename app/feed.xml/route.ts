import { getEpisodes, secondsUntilNextRefresh } from "../../lib/br";
import { buildFeed } from "../../lib/podcast";

// The podcast feed, built from the same episode list as the website.

export const runtime = "nodejs";

// How soon to retry when some BR pages could not be fetched.
const INCOMPLETE_MAX_AGE = 300;

export async function GET(request: Request) {
  try {
    const { episodes, complete } = await getEpisodes();
    const untilRefresh = secondsUntilNextRefresh();
    const maxAge = complete ? untilRefresh : Math.min(INCOMPLETE_MAX_AGE, untilRefresh);

    return new Response(buildFeed(episodes, new URL(request.url).origin), {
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
