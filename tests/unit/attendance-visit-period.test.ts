import { describe, expect, it } from "vitest";
import {
  computeRecentWorkoutCounts,
  computeUsualVisitPeriod,
  formatAttendanceTimeIST,
  formatCheckInMethod,
  formatRelativeVisitDateIST,
  getPreviousISTDateString,
  getVisitPeriodIST,
} from "@/lib/attendance-utils";

describe("attendance-utils", () => {
  describe("getVisitPeriodIST", () => {
    it("classifies Morning (< 12:00 IST), Afternoon (12:00-16:59 IST), and Evening (>= 17:00 IST)", () => {
      expect(getVisitPeriodIST("2026-12-03T00:05:00+05:30")).toBe("Morning");
      expect(getVisitPeriodIST("2026-12-03T06:32:00+05:30")).toBe("Morning");
      expect(getVisitPeriodIST("2026-12-03T11:59:59+05:30")).toBe("Morning");

      expect(getVisitPeriodIST("2026-12-03T12:00:00+05:30")).toBe("Afternoon");
      expect(getVisitPeriodIST("2026-12-03T16:59:59+05:30")).toBe("Afternoon");

      expect(getVisitPeriodIST("2026-12-03T17:00:00+05:30")).toBe("Evening");
      expect(getVisitPeriodIST("2026-12-03T23:59:00+05:30")).toBe("Evening");
    });

    it("handles UTC timestamps accurately by converting to IST (+05:30)", () => {
      // 01:02 UTC = 06:32 IST (Morning)
      expect(getVisitPeriodIST("2026-12-03T01:02:00.000Z")).toBe("Morning");
      // 06:45 UTC = 12:15 IST (Afternoon)
      expect(getVisitPeriodIST("2026-12-03T06:45:00.000Z")).toBe("Afternoon");
      // 13:18 UTC = 18:48 IST (Evening)
      expect(getVisitPeriodIST("2026-12-03T13:18:00.000Z")).toBe("Evening");
    });

    it("returns null for invalid or missing timestamps", () => {
      expect(getVisitPeriodIST(null)).toBeNull();
      expect(getVisitPeriodIST(undefined)).toBeNull();
      expect(getVisitPeriodIST("not-a-timestamp")).toBeNull();
    });
  });

  describe("formatAttendanceTimeIST", () => {
    it("formats ISO timestamps as uppercase AM/PM IST clock strings", () => {
      expect(formatAttendanceTimeIST("2026-12-03T06:32:00+05:30")).toBe("06:32 AM");
      expect(formatAttendanceTimeIST("2026-12-03T18:48:00+05:30")).toBe("06:48 PM");
    });

    it("returns em-dash for invalid inputs", () => {
      expect(formatAttendanceTimeIST("")).toBe("—");
      expect(formatAttendanceTimeIST("bad")).toBe("—");
    });
  });

  describe("formatCheckInMethod", () => {
    it("maps check-in methods accurately and never labels member_portal as QR", () => {
      expect(formatCheckInMethod("staff_manual")).toBe("Manual");
      expect(formatCheckInMethod("member_portal")).toBe("Member Portal");
      expect(formatCheckInMethod("member_portal")).not.toContain("QR");
      expect(formatCheckInMethod("kiosk_qr")).toBe("QR");
      expect(formatCheckInMethod("biometric")).toBe("Biometric");
    });
  });

  describe("date helpers", () => {
    it("computes previous IST date across month/year boundaries", () => {
      expect(getPreviousISTDateString("2026-12-03")).toBe("2026-12-02");
      expect(getPreviousISTDateString("2026-01-01")).toBe("2025-12-31");
      expect(getPreviousISTDateString("2024-03-01")).toBe("2024-02-29");
    });

    it("formats relative Today / Yesterday / DD MMM YYYY visit dates", () => {
      expect(formatRelativeVisitDateIST("2026-12-03", "2026-12-03")).toBe(
        "Today, 03 Dec"
      );
      expect(formatRelativeVisitDateIST("2026-12-02", "2026-12-03")).toBe(
        "Yesterday, 02 Dec"
      );
      expect(formatRelativeVisitDateIST("2026-12-01", "2026-12-03")).toBe(
        "01 Dec 2026"
      );
    });
  });

  describe("computeUsualVisitPeriod", () => {
    it("returns neutral states for empty, single-visit, and tied data", () => {
      expect(computeUsualVisitPeriod([])).toEqual({
        status: "empty",
        totalCount: 0,
      });

      expect(
        computeUsualVisitPeriod(["2026-12-03T06:30:00+05:30"])
      ).toEqual({
        status: "insufficient",
        totalCount: 1,
      });

      expect(
        computeUsualVisitPeriod([
          "2026-12-03T06:30:00+05:30",
          "2026-12-02T18:30:00+05:30",
        ])
      ).toEqual({
        status: "tied",
        totalCount: 2,
      });
    });

    it("returns the dominant period when a strict single majority exists", () => {
      const summary = computeUsualVisitPeriod([
        "2026-12-03T06:30:00+05:30",
        "2026-12-02T07:15:00+05:30",
        "2026-12-01T18:45:00+05:30",
      ]);
      expect(summary.status).toBe("dominant");
      expect(summary.period).toBe("Morning");
      expect(summary.dominantCount).toBe(2);
      expect(summary.totalCount).toBe(3);
    });
  });

  describe("computeRecentWorkoutCounts", () => {
    it("computes thisWeek (Mon-Sun), last7Days, and last30Days cleanly", () => {
      // 2026-12-03 is a Thursday -> Monday is 2026-11-30
      const counts = computeRecentWorkoutCounts(
        [
          "2026-12-03", // today (thisWeek, 7d, 30d)
          "2026-12-01", // Tue (thisWeek, 7d, 30d)
          "2026-11-28", // Sat prior week (7d, 30d)
          "2026-11-10", // 23 days ago (30d)
          "2026-10-25", // > 30 days ago
        ],
        "2026-12-03"
      );

      expect(counts).toEqual({
        thisWeek: 2,
        last7Days: 3,
        last30Days: 4,
      });
    });
  });
});
