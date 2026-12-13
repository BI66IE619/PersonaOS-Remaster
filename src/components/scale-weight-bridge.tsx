"use client";

import { useEffect } from "react";
import { fillFromScale } from "@/lib/weight-log";

/**
 * Fills the manual weight log from what a smart scale already recorded.
 *
 * The weight log is the app's own record — the Body panel, the weekly editor and
 * the Home "weigh in" prompt all read it — so a scale reading that only lived in
 * Health Connect would still leave the user asked to type a number the scale had
 * just sent. `fillFromScale` copies each published day in without overriding a
 * reading the user typed. Mounted on Home and Body, which are the two places the
 * log is surfaced; it renders nothing.
 */
export function ScaleWeightBridge({
  points,
}: {
  points?: { date: string; kg: number }[];
}) {
  useEffect(() => {
    if (points?.length) fillFromScale(points);
  }, [points]);

  return null;
}
