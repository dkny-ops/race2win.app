"use client";
import { useEffect } from "react";
import { markHomeVisit } from "@/lib/game/game-over-cycle";
export function HomeCycle() {
  useEffect(() => { try { markHomeVisit(); } catch { /* Navigation state never affects score validation. */ } }, []);
  return null;
}
