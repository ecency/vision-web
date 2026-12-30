"use client";

import { useEffect, useState } from "react";

export function useCountdown(initialTime: number) {
  const [time, setTime] = useState(initialTime);

  // Starts again when a time is set after it stood at zero.
  const isRunning = time > 0;
  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => setTime((time) => Math.max(0, time - 1)), 1000);
    return () => clearInterval(timer);
  }, [isRunning]);

  return [time, setTime] as const;
}
