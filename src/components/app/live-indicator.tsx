import { format } from "date-fns";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  live: boolean;
  onToggle: () => void;
  isFetching: boolean;
  dataUpdatedAt?: number;
  realtimeConnected?: boolean;
  onRefresh?: () => void;
};

/** Compact live-mode toggle pill with pulsing status dot and optional manual refresh. */
export function LiveIndicator({
  live,
  onToggle,
  isFetching,
  dataUpdatedAt,
  realtimeConnected,
  onRefresh,
}: Props) {
  const updatedLabel = dataUpdatedAt ? format(new Date(dataUpdatedAt), "HH:mm:ss") : null;

  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onToggle}
        aria-pressed={live}
        title={
          live
            ? realtimeConnected
              ? "Temps réel WebSocket + synchronisation auto (cliquer pour mettre en pause)"
              : "Synchronisation automatique toutes les 5 s (cliquer pour mettre en pause)"
            : "Synchronisation en pause (cliquer pour réactiver)"
        }
        className={cn(
          "h-8 gap-2 px-2.5 text-xs font-medium",
          live && "border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400",
        )}
      >
        <span className="relative flex size-2">
          {live && (
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-75" />
          )}
          <span
            className={cn(
              "relative inline-flex size-2 rounded-full",
              live ? "bg-emerald-500" : "bg-muted-foreground/50",
            )}
          />
        </span>
        <span>{live ? "En direct" : "En pause"}</span>
        {updatedLabel && (
          <span className="hidden text-[11px] font-normal text-muted-foreground tabular-nums sm:inline">
            · {updatedLabel}
          </span>
        )}
      </Button>
      {onRefresh && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8"
          onClick={onRefresh}
          aria-label="Actualiser maintenant"
          title="Actualiser maintenant"
        >
          <RefreshCw className={cn("size-3.5", isFetching && "animate-spin")} />
        </Button>
      )}
    </div>
  );
}
