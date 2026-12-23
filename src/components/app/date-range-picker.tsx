import { useMemo, useState } from "react";
import { CalendarIcon } from "lucide-react";
import { endOfDay, format, isSameDay, startOfDay, subDays } from "date-fns";
import { fr } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type PresetId = "today" | "7d" | "30d" | "90d" | "custom";

const PRESETS: { id: Exclude<PresetId, "custom">; label: string; short: string; days: number }[] = [
  { id: "today", label: "Aujourd'hui", short: "Auj.", days: 1 },
  { id: "7d", label: "7 derniers jours", short: "7 j", days: 7 },
  { id: "30d", label: "30 derniers jours", short: "30 j", days: 30 },
  { id: "90d", label: "90 derniers jours", short: "90 j", days: 90 },
];

function makePresetRange(days: number): DateRange {
  const now = new Date();
  return {
    from: startOfDay(subDays(now, Math.max(0, days - 1))),
    to: endOfDay(now),
  };
}

function detectPreset(range: DateRange): PresetId {
  if (!range.from) return "custom";
  const to = range.to ?? range.from;
  const now = new Date();
  if (!isSameDay(to, now)) return "custom";
  for (const p of PRESETS) {
    const expectedFrom = subDays(now, Math.max(0, p.days - 1));
    if (isSameDay(range.from, expectedFrom)) return p.id;
  }
  return "custom";
}

function toInputDate(d: Date | undefined): string {
  if (!d) return "";
  return format(d, "yyyy-MM-dd");
}

function parseInputDate(val: string): Date | undefined {
  if (!val) return undefined;
  const d = new Date(`${val}T00:00:00`);
  return Number.isFinite(d.getTime()) ? d : undefined;
}

export function DateRangePicker({
  value,
  onChange,
  className,
}: {
  value: DateRange;
  onChange: (r: DateRange) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const activePreset = useMemo(() => detectPreset(value), [value]);

  const label = useMemo(() => {
    if (!value.from) return "Période";
    const matched = PRESETS.find((p) => p.id === activePreset);
    if (matched) return matched.label;
    const sameYear = value.to ? value.from.getFullYear() === value.to.getFullYear() : true;
    const fromFmt = format(value.from, sameYear ? "d MMM" : "d MMM yy", { locale: fr });
    if (!value.to || isSameDay(value.from, value.to)) return format(value.from, "d MMM yyyy", { locale: fr });
    return `${fromFmt} – ${format(value.to, "d MMM yy", { locale: fr })}`;
  }, [value, activePreset]);

  const applyPreset = (days: number) => {
    onChange(makePresetRange(days));
    setOpen(false);
  };

  const handleStartChange = (raw: string) => {
    const nextFrom = parseInputDate(raw);
    if (!nextFrom) return;
    const curTo = value.to ?? nextFrom;
    onChange({
      from: startOfDay(nextFrom),
      to: endOfDay(nextFrom > curTo ? nextFrom : curTo),
    });
  };

  const handleEndChange = (raw: string) => {
    const nextTo = parseInputDate(raw);
    if (!nextTo) return;
    const curFrom = value.from ?? nextTo;
    onChange({
      from: startOfDay(nextTo < curFrom ? nextTo : curFrom),
      to: endOfDay(nextTo),
    });
  };

  const handleCalendarSelect = (next: DateRange | undefined) => {
    if (!next) return;
    onChange({
      from: next.from ? startOfDay(next.from) : undefined,
      to: next.to ? endOfDay(next.to) : next.from ? endOfDay(next.from) : undefined,
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn("h-8 gap-2 text-xs font-medium", className)}>
          <CalendarIcon className="size-3.5 shrink-0" />
          <span className="truncate tabular-nums">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto max-w-[95vw] p-0">
        <div className="flex flex-wrap gap-1 border-b p-2">
          {PRESETS.map((p) => (
            <Button
              key={p.id}
              type="button"
              variant={activePreset === p.id ? "default" : "ghost"}
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={() => applyPreset(p.days)}
            >
              {p.id === "today" ? p.label : p.short}
            </Button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 border-b p-2.5 text-xs">
          <label className="space-y-1">
            <span className="block text-[11px] text-muted-foreground">Début</span>
            <input
              type="date"
              value={toInputDate(value.from)}
              max={toInputDate(new Date())}
              onChange={(e) => handleStartChange(e.target.value)}
              className="h-8 w-full rounded-md border bg-background px-2 text-xs tabular-nums outline-none focus:ring-1 focus:ring-ring"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] text-muted-foreground">Fin</span>
            <input
              type="date"
              value={toInputDate(value.to ?? value.from)}
              min={toInputDate(value.from)}
              max={toInputDate(new Date())}
              onChange={(e) => handleEndChange(e.target.value)}
              className="h-8 w-full rounded-md border bg-background px-2 text-xs tabular-nums outline-none focus:ring-1 focus:ring-ring"
            />
          </label>
        </div>

        <Calendar
          mode="range"
          locale={fr}
          selected={value}
          onSelect={handleCalendarSelect}
          disabled={{ after: new Date() }}
          numberOfMonths={1}
        />
      </PopoverContent>
    </Popover>
  );
}
