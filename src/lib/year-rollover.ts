import { GRADUATE } from "./year";
import { IST } from "./utils";

/** The yearly "Update Year of study?" notice runs from 15 June to 31 July (IST). From 1 August to 14 June nothing is offered. */
const FROM = [6, 15] as const;
const TO = [7, 31] as const;

/** The calendar year being rolled over if `now` is inside the window, otherwise null. */
export function rolloverCycle(now: Date = new Date()): number | null {
  const [y, m, d] = now.toLocaleDateString("en-CA", { timeZone: IST }).split("-").map(Number) as [number, number, number];
  const after = m > FROM[0] || (m === FROM[0] && d >= FROM[1]);
  const before = m < TO[0] || (m === TO[0] && d <= TO[1]);
  return after && before ? y : null;
}

/** What to also save when someone sets a student's year of study by hand: inside the window they are handled for this cycle (not "pending", not bumped a second time); outside it nothing. */
export function handEditedYear(now: Date = new Date()): { yearRolledIn?: number } {
  const cycle = rolloverCycle(now);
  return cycle === null ? {} : { yearRolledIn: cycle };
}

/** Midnight (IST) when the window opens: students added after it already have this year's year of study. */
export const cycleStart = (cycle: number) => new Date(`${cycle}-${String(FROM[0]).padStart(2, "0")}-${FROM[1]}T00:00:00+05:30`);

/** 1st→2nd, 2nd→3rd, 3rd→4th; the 4th (and 5th) year finish as Graduate, and a Graduate never moves again. */
export const nextYear = (year: number) => (year >= 4 ? GRADUATE : year + 1);
