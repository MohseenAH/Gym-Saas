"use client";

import { useEffect, useState } from "react";

export function useEmailCooldown() {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (seconds === 0) return;
    const timer = setTimeout(() => setSeconds((remaining) => remaining - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  return [seconds, () => setSeconds(30)] as const;
}
