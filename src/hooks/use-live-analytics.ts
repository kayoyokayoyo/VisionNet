import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loadAnalytics, loadRealtimeWindow } from "@/lib/analytics-data";

const POLL_INTERVAL_MS = 5000;
const REALTIME_DEBOUNCE_MS = 400;

/**
 * Loads analytics for [from, to] with real-time updates:
 * - Instant refresh on Supabase Realtime INSERTs (events, clicks) when enabled on the DB
 * - Automatic 5s polling fallback while the tab is visible
 */
export function useLiveAnalytics(from: Date, to: Date) {
  const queryClient = useQueryClient();
  const [live, setLive] = useState(true);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const query = useQuery({
    queryKey: ["analytics", from.toDateString(), to.toDateString()],
    queryFn: () => loadAnalytics(from, to),
    refetchInterval: live ? POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    if (!live) {
      setRealtimeConnected(false);
      return;
    }

    const scheduleInvalidate = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ["analytics"] });
        queryClient.invalidateQueries({ queryKey: ["analytics-realtime-window"] });
      }, REALTIME_DEBOUNCE_MS);
    };

    const channel = supabase
      .channel("analytics-live")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "events" },
        scheduleInvalidate,
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "clicks" },
        scheduleInvalidate,
      )
      .subscribe((status) => {
        setRealtimeConnected(status === "SUBSCRIBED");
      });

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setRealtimeConnected(false);
      supabase.removeChannel(channel);
    };
  }, [live, queryClient]);

  return {
    ...query,
    live,
    setLive,
    toggleLive: () => setLive((v) => !v),
    realtimeConnected,
  };
}

/** Always fetches the real trailing 30 minutes of activity regardless of the date range filter. */
export function useRealtimeWindow(live: boolean, minutes = 30) {
  return useQuery({
    queryKey: ["analytics-realtime-window", minutes],
    queryFn: () => loadRealtimeWindow(minutes),
    refetchInterval: live ? POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
  });
}
