"use client";

import { useEffect } from "react";
import { captureFirstTouch } from "@/lib/first-touch";

// Mounted once in the root layout. Runs captureFirstTouch() after
// hydration so the first marketing-tagged page view is recorded, then
// never again until the 30-day localStorage window expires.
export function FirstTouchCapture() {
  useEffect(() => {
    captureFirstTouch();
  }, []);
  return null;
}
