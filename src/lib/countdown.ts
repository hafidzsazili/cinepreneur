/**
 * Dynamic countdown calculator targeting 10 December 2026 08:00 WIB.
 */

import { EVENT_CONFIG } from './config';

export interface CountdownSnapshot {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalMs: number;
  isEnded: boolean;
}

export function getCountdownSnapshot(
  targetIso: string = EVENT_CONFIG.eventStartIso,
  nowMs: number = Date.now()
): CountdownSnapshot {
  const targetMs = new Date(targetIso).getTime();
  const diff = targetMs - nowMs;

  if (!Number.isFinite(diff) || diff <= 0) {
    return {
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalMs: 0,
      isEnded: true,
    };
  }

  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    days,
    hours,
    minutes,
    seconds,
    totalMs: diff,
    isEnded: false,
  };
}

export function padTwoDigits(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}
