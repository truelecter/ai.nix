import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { compactTimeAgo, historySection } from "./time.ts";

const now = new Date(2026, 10, 17, 12, 0, 0);
const ago = (ms: number) => new Date(now.getTime() - ms);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("compactTimeAgo", () => {
  test("words each step at its boundary", () => {
    assert.equal(compactTimeAgo(ago(59_999), now), "now");
    assert.equal(compactTimeAgo(ago(MINUTE), now), "1m");
    assert.equal(compactTimeAgo(ago(HOUR - 1), now), "59m");
    assert.equal(compactTimeAgo(ago(HOUR), now), "1h");
    assert.equal(compactTimeAgo(ago(DAY - 1), now), "23h");
    assert.equal(compactTimeAgo(ago(DAY), now), "1d");
    assert.equal(compactTimeAgo(ago(7 * DAY - 1), now), "6d");
  });

  test("shows the date after a week", () => {
    assert.equal(compactTimeAgo(new Date(2026, 9, 28, 9, 30), now), "Oct 28");
  });

  test("a clock slightly ahead of the host reads as now", () => {
    assert.equal(compactTimeAgo(new Date(now.getTime() + 5_000), now), "now");
  });
});

describe("historySection", () => {
  test("buckets by calendar day, not by elapsed time", () => {
    assert.equal(historySection(new Date(2026, 10, 17, 0, 0), now), "Today");
    assert.equal(historySection(new Date(2026, 10, 16, 23, 59), now), "Yesterday");
    assert.equal(historySection(new Date(2026, 10, 15, 23, 59), now), "This week");
    assert.equal(historySection(new Date(2026, 10, 10, 0, 0), now), "This week");
    assert.equal(historySection(new Date(2026, 10, 9, 23, 59), now), "This month");
    assert.equal(historySection(new Date(2026, 9, 18, 0, 0), now), "This month");
    assert.equal(historySection(new Date(2026, 9, 17, 23, 59), now), "Older");
  });

  test("counts a daylight saving day as one day", () => {
    const afterChange = new Date(2026, 2, 30, 12, 0);
    assert.equal(historySection(new Date(2026, 2, 29, 1, 0), afterChange), "Yesterday");
  });

  test("a time slightly ahead of the client is today", () => {
    assert.equal(historySection(new Date(now.getTime() + 5_000), now), "Today");
  });
});
