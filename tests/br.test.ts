import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBroadcastPage, secondsUntilNextRefresh } from "../lib/br.ts";

const URL = "https://www.br.de/radio/bayern2/programmkalender/ausstrahlung-1.html";
const OUTRO =
  "Diese Sendung mit allen Beiträgen und Interviews hören Sie auch in ARD Sounds bei Bayern 2 und unter&nbsp;www.bayern2.de/zuendfunk";

// Mirrors the markup of BR broadcast pages as of December 2026.
function page({
  copy = `Musiker Nils Frahm im Interview<br/>${OUTRO}`,
  date = "Donnerstag, 10.12.2026 <br/>  19:04\nbis 20:00 Uhr",
  overline = ""
} = {}) {
  return `<html><head><meta property="og:image" content="https://www.br.de/lead.jpg"/></head><body>
    <div class="teaser">Tipp vom 01.02.2020, 08:00 bis 09:00 Uhr</div>
    <h1 class="logo">Bayern 2</h1>
    <h1 class="bcast_headline">${overline}
      Bayern 2 Zündfunk <span class="bcast_subtitle">Mit Franziska Eder und Florian Schairer</span></h1>
    <div class="bcast_head"><p class="bcast_date">${date}</p><p>BAYERN 2</p></div>
    ${copy === "" ? "" : `<p class="copytext">${copy}</p>`}
    <p class="copytext"><br/>Ein langer Beschreibungstext.</p>
  </body></html>`;
}

test("reads the broadcast from its labelled elements, not surrounding page text", () => {
  const episode = parseBroadcastPage(page(), URL);
  assert.equal(episode?.id, "2026-12-10-19:04");
  assert.equal(episode?.endTime, "20:00");
  assert.equal(episode?.title, "Musiker Nils Frahm im Interview");
  assert.equal(episode?.presenters, "Franziska Eder und Florian Schairer");
  assert.equal(episode?.imageUrl, "https://www.br.de/lead.jpg");
});

test("drops programme-schedule lines from the title", () => {
  const copy = `Zündfunk Punschkonzert<br/>Vandalisbin und Nana Benz Du Togo<br/><br/><br/>20.00 Nachrichten, Wetter<br/><br/>${OUTRO}`;
  assert.equal(
    parseBroadcastPage(page({ copy }), URL)?.title,
    "Punschkonzert: Vandalisbin und Nana Benz Du Togo"
  );
});

test("does not put a colon after existing punctuation", () => {
  const copy = `Der Musik-Inter-Regio<br/>Was ist los in der nächsten Woche in Bayern?<br/>Wiederholung vom 5. Dezember 2026<br/>${OUTRO}`;
  assert.equal(
    parseBroadcastPage(page({ copy }), URL)?.title,
    "Der Musik-Inter-Regio: Was ist los in der nächsten Woche in Bayern? Wiederholung vom 5. Dezember 2026"
  );
});

test("falls back to the show name when only boilerplate is present", () => {
  const overline = '<span class="bcast_overline">Live vom Bayerischen Rundfunk in München</span>';
  assert.equal(parseBroadcastPage(page({ copy: OUTRO, overline }), URL)?.title, "Zündfunk");
});

test("rejects a page without a readable broadcast date and time range", () => {
  assert.equal(parseBroadcastPage(page({ date: "" }), URL), null);
});

test("refreshes at 20:00 Berlin time in winter and summer", () => {
  assert.equal(secondsUntilNextRefresh(new Date("2026-12-12T18:00:00Z")), 3600);
  assert.equal(secondsUntilNextRefresh(new Date("2026-07-12T17:00:00Z")), 3600);
  assert.equal(secondsUntilNextRefresh(new Date("2026-12-12T19:00:00Z")), 86400);
});
