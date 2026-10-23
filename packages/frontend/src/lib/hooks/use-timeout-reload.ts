import { useCallback, useEffect, useRef, useState } from 'react';

export const useTimeoutReload = (totalSeconds: number = 90) => {
  const [isCountingDown, setIsCountingDown] = useState(false);
  const [timeLeft, setTimeLeft] = useState(totalSeconds);
  const endTimeRef = useRef<number | null>(null);

  const startCountdown = useCallback(() => {
    endTimeRef.current = Date.now() + totalSeconds * 1000;
    setTimeLeft(totalSeconds);
    setIsCountingDown(true);
  }, [totalSeconds]);

  const reloadNow = useCallback(() => {
    window.location.reload();
  }, []);

  useEffect(() => {
    if (!isCountingDown) return;

    if (!endTimeRef.current) {
      endTimeRef.current = Date.now() + totalSeconds * 1000;
    }

    const timer = setInterval(() => {
      if (!endTimeRef.current) return;
      const remaining = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining <= 0) {
        clearInterval(timer);
        window.location.reload();
      }
    }, 500);

    return () => clearInterval(timer);
  }, [isCountingDown, totalSeconds]);

  const progressPercent = Math.min(100, Math.max(0, Math.round(((totalSeconds - timeLeft) / totalSeconds) * 100)));

  return {
    isCountingDown,
    timeLeft,
    totalSeconds,
    progressPercent,
    startCountdown,
    reloadNow,
  };
};
