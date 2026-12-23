import type { ComponentType } from "react";
import {
  AtSign,
  Briefcase,
  Camera,
  Film,
  Ghost,
  Globe,
  Handshake,
  Hash,
  Instagram,
  Mail,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Pin,
  Play,
  QrCode,
  Search,
  Send,
  Share2,
  Smartphone,
  Twitter,
  Youtube,
} from "lucide-react";
import { AFFILIATION_SOURCES, type SourceSlug } from "@/lib/channels";
import { cn } from "@/lib/utils";

type IconComp = ComponentType<{ className?: string }>;

const SOURCE_META: Record<SourceSlug, { icon: IconComp; color: string }> = {
  facebook: { icon: Share2, color: "text-blue-600 dark:text-blue-400" },
  whatsapp: { icon: MessageCircle, color: "text-emerald-600 dark:text-emerald-400" },
  instagram: { icon: Instagram, color: "text-pink-600 dark:text-pink-400" },
  tiktok: { icon: Film, color: "text-foreground" },
  telegram: { icon: Send, color: "text-sky-600 dark:text-sky-400" },
  youtube: { icon: Youtube, color: "text-red-600 dark:text-red-400" },
  x: { icon: Twitter, color: "text-foreground" },
  linkedin: { icon: Briefcase, color: "text-blue-700 dark:text-blue-400" },
  snapchat: { icon: Ghost, color: "text-amber-500 dark:text-amber-400" },
  pinterest: { icon: Pin, color: "text-rose-600 dark:text-rose-400" },
  threads: { icon: AtSign, color: "text-foreground" },
  discord: { icon: Hash, color: "text-indigo-600 dark:text-indigo-400" },
  reddit: { icon: MessageSquare, color: "text-orange-600 dark:text-orange-400" },
  email: { icon: Mail, color: "text-violet-600 dark:text-violet-400" },
  google_seo: { icon: Search, color: "text-emerald-600 dark:text-emerald-400" },
  google_ads: { icon: Megaphone, color: "text-amber-600 dark:text-amber-400" },
  sms: { icon: Smartphone, color: "text-cyan-600 dark:text-cyan-400" },
  website: { icon: Globe, color: "text-primary" },
  partner: { icon: Handshake, color: "text-teal-600 dark:text-teal-400" },
  qr: { icon: QrCode, color: "text-foreground" },
  other: { icon: Camera, color: "text-muted-foreground" },
};

// Keep unused imports referenced safely
void Play;

export function ChannelIcon({ source, className }: { source: string; className?: string }) {
  const meta = SOURCE_META[source as SourceSlug] ?? SOURCE_META.other;
  const Icon = meta.icon;
  return <Icon className={cn("size-3.5 shrink-0", meta.color, className)} />;
}

export function ChannelBadge({ source, className }: { source: SourceSlug; className?: string }) {
  const label = AFFILIATION_SOURCES.find((s) => s.slug === source)?.label ?? source;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-2.5 py-0.5 text-xs font-medium text-foreground",
        className,
      )}
    >
      <ChannelIcon source={source} />
      <span>{label}</span>
    </span>
  );
}
