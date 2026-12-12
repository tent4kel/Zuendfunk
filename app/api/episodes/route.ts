import { NextResponse } from "next/server";
import { getEpisodes, secondsUntilNextRefresh } from "../../../lib/br";

// How soon to retry when some BR pages could not be fetched.
const INCOMPLETE_MAX_AGE = 300;

export const runtime = "nodejs";

export async function GET() {
  try {
    const { episodes, complete } = await getEpisodes();
    const untilRefresh = secondsUntilNextRefresh();
    const maxAge = complete
      ? untilRefresh
      : Math.min(INCOMPLETE_MAX_AGE, untilRefresh);

    return NextResponse.json(
      { episodes, updatedAt: new Date().toISOString() },
      {
        headers: {
          "Cache-Control": `public, s-maxage=${maxAge}, stale-while-revalidate=86400`
        }
      }
    );
  } catch (error) {
    console.error(error);
    return NextResponse.json({ episodes: [], error: "BR-Daten konnten nicht geladen werden." }, { status: 502 });
  }
}
