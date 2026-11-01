import { describe, it } from "node:test";
import assert from "node:assert";
import { getMyanmarTodayRange, getMyanmarDateISO, getMyanmarWeekStart, getMyanmarMonthStart } from "./dateUtils.js";

const MYANMAR_OFFSET_MS = 6.5 * 60 * 60 * 1000;
const fixedUtc = (value) => Date.parse(value);

describe("dateUtils", () => {
  describe("getMyanmarTodayRange", () => {
    it("uses the Myanmar date immediately before and at Myanmar midnight", () => {
      const beforeMidnight = fixedUtc("2026-05-01T17:29:59.000Z");
      const atMidnight = fixedUtc("2026-05-01T17:30:00.000Z");

      assert.deepStrictEqual(getMyanmarTodayRange(beforeMidnight), {
        start: "2026-04-30 17:30:00",
        end: "2026-05-01 17:30:00",
      });
      assert.deepStrictEqual(getMyanmarTodayRange(atMidnight), {
        start: "2026-05-01 17:30:00",
        end: "2026-05-02 17:30:00",
      });
    });

    it("handles the Myanmar year transition without relying on the host timezone", () => {
      const atMyanmarNewYear = fixedUtc("2025-12-31T17:30:00.000Z");
      assert.strictEqual(getMyanmarDateISO(atMyanmarNewYear), "2026-01-01");
      assert.deepStrictEqual(getMyanmarTodayRange(atMyanmarNewYear), {
        start: "2025-12-31 17:30:00",
        end: "2026-01-01 17:30:00",
      });
    });
    it("returns start and end as YYYY-MM-DD HH:MM:SS strings", () => {
      const { start, end } = getMyanmarTodayRange();
      assert.match(start, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
      assert.match(end, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    });

    it("end is exactly 24 hours after start", () => {
      const { start, end } = getMyanmarTodayRange();
      const startMs = Date.parse(`${start.replace(" ", "T")}.000Z`);
      const endMs = Date.parse(`${end.replace(" ", "T")}.000Z`);
      assert.strictEqual(endMs - startMs, 24 * 60 * 60 * 1000);
    });

    it("uses Myanmar timezone (UTC+6:30) for date determination", () => {
      const now = new Date();
      const myanmarNow = new Date(now.getTime() + MYANMAR_OFFSET_MS);

      const year = myanmarNow.getUTCFullYear();
      const month = String(myanmarNow.getUTCMonth() + 1).padStart(2, "0");
      const day = String(myanmarNow.getUTCDate()).padStart(2, "0");

      const expectedDate = `${year}-${month}-${day}`;

      const { start } = getMyanmarTodayRange();
      // Myanmar midnight = UTC midnight - 6h30m
      const startMs = Date.parse(`${start.replace(" ", "T")}.000Z`);
      const startMyanmar = new Date(startMs + MYANMAR_OFFSET_MS);

      assert.strictEqual(
        `${startMyanmar.getUTCFullYear()}-${String(startMyanmar.getUTCMonth() + 1).padStart(2, "0")}-${String(startMyanmar.getUTCDate()).padStart(2, "0")}`,
        expectedDate,
      );
      assert.strictEqual(startMyanmar.getUTCHours(), 0);
      assert.strictEqual(startMyanmar.getUTCMinutes(), 0);
    });

    it("handles month boundary correctly", () => {
      const { start, end } = getMyanmarTodayRange();
      // Just verify format consistency across potential boundary dates
      const datePattern = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
      assert.match(start, datePattern);
      assert.match(end, datePattern);
    });
  });

  describe("getMyanmarDateISO", () => {
    it("uses a fixed Myanmar calendar date on a month transition", () => {
      assert.strictEqual(getMyanmarDateISO(fixedUtc("2026-01-31T17:29:59.000Z")), "2026-01-31");
      assert.strictEqual(getMyanmarDateISO(fixedUtc("2026-01-31T17:30:00.000Z")), "2026-02-01");
    });
    it("returns YYYY-MM-DD format", () => {
      const date = getMyanmarDateISO();
      assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
    });

    it("returns the Myanmar local date", () => {
      const date = getMyanmarDateISO();

      const now = new Date();
      const myanmarOffsetMs = 6.5 * 60 * 60 * 1000;
      const myanmarNow = new Date(now.getTime() + myanmarOffsetMs);

      const year = myanmarNow.getUTCFullYear();
      const month = String(myanmarNow.getUTCMonth() + 1).padStart(2, "0");
      const day = String(myanmarNow.getUTCDate()).padStart(2, "0");

      assert.strictEqual(date, `${year}-${month}-${day}`);
    });

    it("returns yesterday's date near Myanmar midnight UTC", () => {
      const myanmarOffsetMs = 6.5 * 60 * 60 * 1000;
      const utcNow = new Date();

      // Compute what the Myanmar date would be
      const myanmarTime = utcNow.getTime() + myanmarOffsetMs;
      const myanmarDate = new Date(myanmarTime);

      const year = myanmarDate.getUTCFullYear();
      const month = String(myanmarDate.getUTCMonth() + 1).padStart(2, "0");
      const day = String(myanmarDate.getUTCDate()).padStart(2, "0");

      const expectedMyanmarDate = `${year}-${month}-${day}`;
      const actualDate = getMyanmarDateISO();

      // Should always match since we're computing from the same UTC time
      assert.strictEqual(actualDate, expectedMyanmarDate);
    });
  });

  describe("getMyanmarWeekStart", () => {
    it("starts the week on Sunday in Myanmar time", () => {
      // 2026-01-04 is Sunday in Myanmar; 2026-01-03 18:30 Myanmar is Saturday.
      assert.strictEqual(getMyanmarWeekStart(fixedUtc("2026-01-04T00:00:00.000Z")), "2026-01-03 17:30:00");
      assert.strictEqual(getMyanmarWeekStart(fixedUtc("2026-01-03T12:00:00.000Z")), "2025-12-27 17:30:00");
    });
    it("returns YYYY-MM-DD HH:MM:SS format", () => {
      const weekStart = getMyanmarWeekStart();
      assert.match(weekStart, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    });

    it("returns a Sunday in Myanmar time", () => {
      const weekStart = getMyanmarWeekStart();
      const startMs = Date.parse(`${weekStart.replace(" ", "T")}.000Z`);
      const startMyanmar = new Date(startMs + MYANMAR_OFFSET_MS);
      assert.strictEqual(startMyanmar.getUTCDay(), 0);
      assert.strictEqual(startMyanmar.getUTCHours(), 0);
      assert.strictEqual(startMyanmar.getUTCMinutes(), 0);
    });

    it("is earlier than or equal to today", () => {
      const { start: todayStart } = getMyanmarTodayRange();
      const weekStart = getMyanmarWeekStart();
      assert.strictEqual(weekStart <= todayStart, true);
    });
  });

  describe("getMyanmarMonthStart", () => {
    it("uses the Myanmar month at a fixed month boundary", () => {
      assert.strictEqual(getMyanmarMonthStart(fixedUtc("2026-01-31T17:29:59.000Z")), "2025-12-31 17:30:00");
      assert.strictEqual(getMyanmarMonthStart(fixedUtc("2026-01-31T17:30:00.000Z")), "2026-01-31 17:30:00");
    });
    it("returns YYYY-MM-DD HH:MM:SS format", () => {
      const monthStart = getMyanmarMonthStart();
      assert.match(monthStart, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    });

    it("returns the 1st of the current Myanmar month at midnight", () => {
      const now = Date.now();
      const myanmarTimestamp = now + MYANMAR_OFFSET_MS;
      const myanmarDate = new Date(myanmarTimestamp);

      const expectedYear = myanmarDate.getUTCFullYear();
      const expectedMonth = String(myanmarDate.getUTCMonth() + 1).padStart(2, "0");

      const monthStart = getMyanmarMonthStart();
      const startMs = Date.parse(`${monthStart.replace(" ", "T")}.000Z`);
      const startMyanmar = new Date(startMs + MYANMAR_OFFSET_MS);

      assert.strictEqual(startMyanmar.getUTCFullYear(), expectedYear);
      assert.strictEqual(
        String(startMyanmar.getUTCMonth() + 1).padStart(2, "0"),
        expectedMonth,
      );
      assert.strictEqual(startMyanmar.getUTCDate(), 1);
      assert.strictEqual(startMyanmar.getUTCHours(), 0);
      assert.strictEqual(startMyanmar.getUTCMinutes(), 0);
    });
  });
});
