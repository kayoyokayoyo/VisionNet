import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ExternalLink, Link2, Pencil, Plus, QrCode, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import {
  AFFILIATION_SOURCES,
  type Channel,
  type SourceSlug,
  conversionRate,
  directLinkUrl,
  formatCampaignForSource,
  generateCode,
  resolveSourceSlug,
} from "@/lib/channels";
import { TRACKING_ORIGIN } from "@/lib/tracking-config";
import { saasListQuery } from "./saas";
import { ChannelBadge, ChannelIcon } from "@/components/app/channel-badge";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { CopyField } from "@/components/app/copy-field";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/affiliation")({
  head: () => ({
    meta: [
      { title: "Affiliation · VisionNet" },
      { name: "description", content: "Liens directs d’affiliation, QR codes et statistiques par canal dans VisionNet." },
      { property: "og:title", content: "Affiliation · VisionNet" },
      { property: "og:description", content: "Gérez vos liens directs et retrouvez les statistiques de vos anciens liens." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

const linkInput = z.object({
  name: z.string().trim().min(1).max(80),
  channel: z.enum(["facebook", "whatsapp", "telegram", "tiktok", "instagram", "youtube", "other"]),
  campaign: z.string().trim().max(80),
});

type LinkRow = {
  id: string;
  code: string;
  name: string;
  channel: string;
  campaign: string | null;
  link_mode: string;
  destination_path: string | null;
  system_kind: string | null;
  clicks: number;
  signups: number;
  activations: number;
  subscriptions: number;
};

function Page() {
  const qc = useQueryClient();
  const saasQ = useQuery(saasListQuery);
  const [saasId, setSaasId] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<LinkRow | null>(null);
  const [qr, setQr] = useState<{ name: string; url: string } | null>(null);

  useEffect(() => {
    if (!saasId && saasQ.data?.[0]) setSaasId(saasQ.data[0].id);
  }, [saasQ.data, saasId]);

  const saas = saasQ.data?.find((s) => s.id === saasId);
  const refresh = () => qc.invalidateQueries({ queryKey: ["links", saasId] });

  const linksQ = useQuery({
    queryKey: ["links", saasId],
    enabled: !!saasId,
    refetchInterval: 5000,
    queryFn: async (): Promise<LinkRow[]> => {
      const [{ data: links, error }, { data: stats, error: statsError }] = await Promise.all([
        supabase
          .from("tracking_links")
          .select("id, code, name, channel, campaign, link_mode, destination_path, system_kind")
          .eq("saas_id", saasId)
          .order("created_at", { ascending: false }),
        supabase.rpc("link_stats_v2", { _saas_id: saasId }),
      ]);
      if (error || statsError) throw error || statsError;
      const byId = new Map((stats ?? []).map((s) => [s.link_id, s]));
      return (links ?? []).map((l) => {
        const s = byId.get(l.id);
        return {
          ...l,
          clicks: Number(s?.visits ?? 0),
          signups: Number(s?.signups ?? 0),
          activations: Number(s?.activations ?? 0),
          subscriptions: Number(s?.subscriptions ?? 0),
        };
      });
    },
  });

  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("tracking_links").delete().eq("id", id).is("system_kind", null);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Lien supprimé");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const convert = useMutation({
    mutationFn: async (r: LinkRow) => {
      for (let i = 0; i < 3; i++) {
        const code = generateCode();
        const { error } = await supabase.from("tracking_links").insert({
          saas_id: saasId,
          code,
          name: `${r.name.slice(0, 69)} · Direct`,
          channel: r.channel as Channel,
          campaign: r.campaign,
          destination_path: r.destination_path,
          link_mode: "direct",
        });
        if (!error) return;
        if (error.code !== "23505") throw error;
      }
      throw new Error("Réessayez");
    },
    onSuccess: () => {
      toast.success("Version directe créée ; l’ancien lien reste actif");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const origin = TRACKING_ORIGIN;
  const allRows = linksQ.data ?? [];
  const system = allRows.filter((r) => r.system_kind === "unknown");
  const invalidLinks = allRows.filter(
    (r) => !r.system_kind && (r.channel === "invalid" || !/^[A-Za-z0-9_-]{4,16}$/.test(r.code ?? "")),
  );
  const links = allRows.filter(
    (r) => !r.system_kind && r.channel !== "invalid" && /^[A-Za-z0-9_-]{4,16}$/.test(r.code ?? ""),
  );

  const cleanInvalid = useMutation({
    mutationFn: async () => {
      if (!invalidLinks.length) return;
      const ids = invalidLinks.map((r) => r.id);
      const { error } = await supabase.from("tracking_links").delete().in("id", ids).is("system_kind", null);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Liens invalides supprimés");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const stats = (r: LinkRow) => (
    <dl className="grid grid-cols-3 gap-3 border-t pt-3 text-sm sm:grid-cols-5">
      <div>
        <dt className="text-xs text-muted-foreground">Visites</dt>
        <dd className="font-semibold tabular-nums">{r.clicks}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Inscr.</dt>
        <dd className="font-semibold tabular-nums">{r.signups}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Activ.</dt>
        <dd className="font-semibold tabular-nums">{r.activations}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Abo.</dt>
        <dd className="font-semibold tabular-nums">{r.subscriptions}</dd>
      </div>
      <div>
        <dt className="text-xs text-muted-foreground">Conv. payante</dt>
        <dd className="font-semibold tabular-nums">{conversionRate(r.subscriptions, r.clicks)}%</dd>
      </div>
    </dl>
  );

  if (!saasQ.isLoading && !saasQ.data?.length) {
    return (
      <>
        <PageHeader title="Affiliation" />
        <EmptyState icon={Link2} title="Ajoutez d’abord un SaaS" />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Affiliation"
        actions={
          <Button onClick={() => setOpen(true)} disabled={!saas}>
            <Plus className="size-4" />
            Nouveau lien
          </Button>
        }
      />

      <div className="mb-6 max-w-sm">
        <Select value={saasId} onValueChange={setSaasId}>
          <SelectTrigger aria-label="SaaS">
            <SelectValue placeholder="Choisir un SaaS" />
          </SelectTrigger>
          <SelectContent>
            {saasQ.data?.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {linksQ.error || saasQ.error ? (
        <p role="alert" className="mb-4 text-sm text-destructive">
          Impossible de charger les liens.{" "}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              saasQ.refetch();
              linksQ.refetch();
            }}
          >
            Réessayer
          </Button>
        </p>
      ) : null}

      {saasQ.isLoading || linksQ.isLoading ? (
        <Skeleton className="h-48" />
      ) : (
        <>
          {invalidLinks.length ? (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-2.5 text-xs">
              <span>
                {invalidLinks.length} lien{invalidLinks.length > 1 ? "s" : ""} invalide{invalidLinks.length > 1 ? "s" : ""} (sans code exploitable) détecté{invalidLinks.length > 1 ? "s" : ""}.
              </span>
              <Button variant="outline" size="sm" onClick={() => cleanInvalid.mutate()} disabled={cleanInvalid.isPending}>
                <Trash2 className="size-3.5" />
                Nettoyer
              </Button>
            </div>
          ) : null}

          <div className="grid min-w-0 gap-4 xl:grid-cols-2">
            {links.map((r) => {
              const url =
                r.link_mode === "redirect"
                  ? `${origin}/r/${r.code}`
                  : directLinkUrl(saas?.url ?? "https://example.com", r.code, r.destination_path);
              return (
                <article key={r.id} className="min-w-0 space-y-3 rounded-lg border bg-card p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="break-words font-medium">{r.name}</h2>
                      {(() => {
                        const cleanCamp = (r.campaign ?? "").replace(/^\[[^\]]+\]\s*/, "").trim();
                        return cleanCamp ? <p className="break-words text-xs text-muted-foreground">{cleanCamp}</p> : null;
                      })()}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Modifier ${r.name}`}
                        onClick={() => setEditing(r)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <ConfirmDialog
                        title="Supprimer ce lien ?"
                        confirmLabel="Supprimer"
                        destructive
                        onConfirm={() => del.mutate(r.id)}
                        trigger={
                          <Button variant="ghost" size="icon" aria-label={`Supprimer ${r.name}`}>
                            <Trash2 className="size-4" />
                          </Button>
                        }
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ChannelBadge source={resolveSourceSlug(r.channel, r.campaign)} />
                    <StatusBadge tone={r.link_mode === "redirect" ? "warning" : "success"} dot={false}>
                      {r.link_mode === "redirect" ? "Ancien (redirection)" : "Direct"}
                    </StatusBadge>
                  </div>
                  <CopyField value={url} />
                  {stats(r)}
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={() => setQr({ name: r.name, url })}>
                      <QrCode className="size-4" />
                      QR code
                    </Button>
                    <Button variant="outline" size="sm" asChild>
                      <a href={url} target="_blank" rel="noreferrer">
                        <ExternalLink className="size-4" />
                        Ouvrir
                      </a>
                    </Button>
                    {r.link_mode === "redirect" ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-auto whitespace-normal py-2"
                        disabled={convert.isPending}
                        onClick={() => convert.mutate(r)}
                      >
                        <Plus className="size-4" />
                        Créer la version directe
                      </Button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>

          {!links.length ? <EmptyState icon={Link2} title="Aucun lien d’affiliation" /> : null}

          {system.length ? (
            <section className="mt-8 border-t pt-6">
              <h2 className="mb-2 text-lg font-semibold">Attribution Lien système & Organique</h2>
              <p className="mb-4 text-xs text-muted-foreground">
                Regroupe automatiquement toutes les visites et conversions arrivées sans paramètre d’affiliation
                (?vn_ref) ou de façon directe.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                {system.map((r) => (
                  <article key={r.id} className="min-w-0 space-y-3 rounded-lg border bg-muted/20 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-medium">Lien système (Visite directe / Organique)</h3>
                      <StatusBadge tone="neutral" dot={false}>
                        Lien système
                      </StatusBadge>
                    </div>
                    <CopyField
                      label="URL standard du SaaS (sans ref)"
                      value={directLinkUrl(saas?.url ?? "https://example.com", "")}
                    />
                    {stats(r)}
                  </article>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}

      {saas ? (
        <LinkFormDialog
          open={open || !!editing}
          onOpenChange={(o) => {
            if (!o) {
              setOpen(false);
              setEditing(null);
            }
          }}
          saasId={saas.id}
          saasUrl={saas.url}
          editing={editing}
          onSaved={refresh}
        />
      ) : null}

      <Dialog
        open={!!qr}
        onOpenChange={(o) => {
          if (!o) setQr(null);
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>QR code · {qr?.name}</DialogTitle>
          </DialogHeader>
          {qr ? (
            <>
              <div className="flex justify-center rounded-md bg-background p-4">
                <QRCodeSVG
                  id="affiliation-qr"
                  value={qr.url}
                  size={224}
                  level="M"
                  marginSize={4}
                  fgColor="var(--foreground)"
                  bgColor="var(--background)"
                  className="max-w-full"
                />
              </div>
              <CopyField value={qr.url} />
              <DialogFooter>
                <Button
                  onClick={() => {
                    const svg = document.getElementById("affiliation-qr");
                    if (!svg) return;
                    const css = getComputedStyle(document.documentElement);
                    const data = new XMLSerializer()
                      .serializeToString(svg)
                      .replaceAll("var(--foreground)", css.getPropertyValue("--foreground").trim())
                      .replaceAll("var(--background)", css.getPropertyValue("--background").trim());
                    const href = URL.createObjectURL(new Blob([data], { type: "image/svg+xml" }));
                    const a = document.createElement("a");
                    a.href = href;
                    a.download = "visionnet-qr.svg";
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(href), 1000);
                  }}
                >
                  <Download className="size-4" />
                  Télécharger
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function LinkFormDialog({
  open,
  onOpenChange,
  saasId,
  saasUrl,
  editing,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  saasId: string;
  saasUrl: string;
  editing: LinkRow | null;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<{ name: string; source: SourceSlug; campaign: string }>({
    name: "",
    source: "facebook",
    campaign: "",
  });
  const [created, setCreated] = useState<string | null>(null);

  useEffect(() => {
    if (editing) {
      setForm({
        name: editing.name,
        source: resolveSourceSlug(editing.channel, editing.campaign),
        campaign: (editing.campaign ?? "").replace(/^\[[^\]]+\]\s*/, "").trim(),
      });
      setCreated(null);
    } else if (open) {
      setForm({ name: "", source: "facebook", campaign: "" });
      setCreated(null);
    }
  }, [editing, open]);

  const m = useMutation({
    mutationFn: async () => {
      const src = AFFILIATION_SOURCES.find((s) => s.slug === form.source) ?? AFFILIATION_SOURCES[0];
      const p = linkInput.parse({
        name: form.name,
        channel: src.dbChannel,
        campaign: formatCampaignForSource(form.source, form.campaign) ?? "",
      });
      if (editing) {
        const { error } = await supabase
          .from("tracking_links")
          .update({ name: p.name, channel: p.channel, campaign: p.campaign || null })
          .eq("id", editing.id)
          .is("system_kind", null);
        if (error) throw error;
        return null;
      }
      for (let i = 0; i < 3; i++) {
        const code = generateCode();
        const { error } = await supabase.from("tracking_links").insert({
          saas_id: saasId,
          code,
          link_mode: "direct",
          name: p.name,
          channel: p.channel,
          campaign: p.campaign || null,
        });
        if (!error) return code;
        if (error.code !== "23505") throw error;
      }
      throw new Error("Réessayez");
    },
    onSuccess: (code) => {
      onSaved();
      if (code) setCreated(code);
      else {
        toast.success("Lien mis à jour");
        onOpenChange(false);
      }
    },
    onError: (e: Error) => toast.error(e instanceof z.ZodError ? "Nom requis" : e.message),
  });

  const close = (o: boolean) => {
    if (!o) setCreated(null);
    onOpenChange(o);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {created ? "Lien direct généré" : editing ? "Modifier le lien" : "Nouveau lien direct"}
          </DialogTitle>
        </DialogHeader>
        {created ? (
          <>
            <CopyField value={directLinkUrl(saasUrl, created)} />
            <DialogFooter>
              <Button onClick={() => close(false)}>Terminé</Button>
            </DialogFooter>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              m.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="ln">Nom</Label>
              <Input
                id="ln"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Groupe FB Entrepreneurs"
                maxLength={80}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Réseau / Source</Label>
              <Select value={form.source} onValueChange={(v) => setForm({ ...form, source: v as SourceSlug })}>
                <SelectTrigger aria-label="Canal">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {AFFILIATION_SOURCES.map((c) => (
                    <SelectItem key={c.slug} value={c.slug}>
                      <span className="inline-flex items-center gap-2">
                        <ChannelIcon source={c.slug} />
                        <span>{c.label}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lc">Campagne (optionnel)</Label>
              <Input
                id="lc"
                value={form.campaign}
                onChange={(e) => setForm({ ...form, campaign: e.target.value })}
                maxLength={80}
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={m.isPending}>
                {m.isPending ? (editing ? "Enregistrement…" : "Génération…") : editing ? "Enregistrer" : "Générer"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
