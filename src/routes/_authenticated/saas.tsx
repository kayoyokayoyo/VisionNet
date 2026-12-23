import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import { Boxes, KeyRound, ListChecks, Pencil, Play, Plus, Trash2, Upload, X } from "lucide-react";
import { ConnectionChecklist } from "@/components/app/connection-checklist";
import { WebhookSandboxDialog } from "@/components/app/webhook-sandbox-dialog";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { TRACKING_ORIGIN } from "@/lib/tracking-config";
import { clearSaasError, createSaas, deleteSaas, regenerateSaasCredentials, saasInput, updateSaas } from "@/lib/saas.functions";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { StatusBadge } from "@/components/app/status-badge";
import { CopyField } from "@/components/app/copy-field";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorState } from "@/components/app/error-state";
import { CardGridSkeleton } from "@/components/app/loading-skeletons";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/saas")({
  head: () => ({
    meta: [
      { title: "SaaS connectés · VisionNet" },
      { name: "description", content: "SaaS connectés — VisionNet" },
      { property: "og:title", content: "SaaS connectés · VisionNet" },
      { property: "og:description", content: "SaaS connectés — VisionNet" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

export const saasListQuery = {
  queryKey: ["saas"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("saas")
      .select("id, name, url, logo_url, last_event_at, created_at, site_id, public_key, first_visit_at, last_visit_at, last_server_event_at, last_error, last_error_at")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data;
  },
};

function connectionStatus(last: string | null) {
  if (!last) return { tone: "neutral" as const, label: "En attente" };
  const age = Date.now() - new Date(last).getTime();
  if (age < 24 * 3600 * 1000) return { tone: "success" as const, label: "Actif" };
  if (age < 7 * 24 * 3600 * 1000) return { tone: "warning" as const, label: "Inactif" };
  return { tone: "danger" as const, label: "Silencieux" };
}

type Secrets = { name: string; webhookSecret: string; siteId: string; publicKey: string };
type EditableSaas = { id: string; name: string; url: string; logo_url: string | null };

function Page() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery(saasListQuery);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<EditableSaas | null>(null);
  const [secrets, setSecrets] = useState<Secrets | null>(null);
  const [checkId, setCheckId] = useState<string | null>(null);
  const [sandboxSaas, setSandboxSaas] = useState<{ id: string; name: string; site_id: string | null } | null>(null);

  const regen = useMutation({
    mutationFn: (s: { id: string; name: string }) => regenerateSaasCredentials({ data: { id: s.id } }).then((r) => ({ ...r, name: s.name })),
    onSuccess: (r) => { setSecrets(r); qc.invalidateQueries({ queryKey: ["saas"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const clearErr = useMutation({
    mutationFn: (id: string) => clearSaasError({ data: { id } }),
    onSuccess: () => { toast.success("Erreur effacée"); qc.invalidateQueries({ queryKey: ["saas"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (id: string) => deleteSaas({ data: { id } }),
    onSuccess: () => { toast.success("SaaS supprimé"); qc.invalidateQueries({ queryKey: ["saas"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <PageHeader title="SaaS connectés" actions={<Button onClick={() => setOpen(true)}><Plus className="size-4" />Ajouter</Button>} />

      {isLoading ? (
        <CardGridSkeleton count={3} />
      ) : isError ? (
        <ErrorState
          title="Impossible de charger les SaaS"
          onRetry={() => refetch()}
        />
      ) : !data?.length ? (
        <EmptyState icon={Boxes} title="Aucun SaaS" action={<Button variant="outline" onClick={() => setOpen(true)}><Plus className="size-4" />Ajouter un SaaS</Button>} />
      ) : (
        <div className="animate-fade-in grid min-w-0 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {data.map((s) => {
            const st = connectionStatus(s.last_event_at);
            return (
              <Card key={s.id} className="min-w-0 gap-4 p-4 sm:p-5">
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                  {s.logo_url ? (
                    <img src={s.logo_url} alt="" className="size-10 rounded-lg border object-cover" />
                  ) : (
                    <div className="grid size-10 place-items-center rounded-lg bg-primary/10 font-semibold text-primary">{s.name.slice(0, 1).toUpperCase()}</div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{s.name}</div>
                    <a href={s.url} target="_blank" rel="noreferrer" className="block truncate text-xs text-muted-foreground hover:underline">{s.url.replace(/^https?:\/\//, "")}</a>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
                    onClick={() => setEditing({ id: s.id, name: s.name, url: s.url, logo_url: s.logo_url })}
                    aria-label={`Modifier ${s.name}`}
                    title="Modifier le SaaS"
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <div className="col-span-3"><StatusBadge tone={st.tone}>{st.label}</StatusBadge></div>
                </div>
                <div className="space-y-1 text-xs text-muted-foreground">
                  <div>Site : <code className="break-all font-mono">{s.site_id}</code></div>
                  <div>Dernier événement : {s.last_event_at ? formatDistanceToNow(new Date(s.last_event_at), { addSuffix: true, locale: fr }) : "—"}</div>
                </div>
                {s.last_error ? (
                  <div className="flex items-start justify-between gap-2 rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                    <span className="min-w-0 break-words">Dernière erreur : {s.last_error}</span>
                    <button
                      type="button"
                      onClick={() => clearErr.mutate(s.id)}
                      disabled={clearErr.isPending}
                      aria-label="Effacer l'erreur"
                      title="Effacer cette erreur"
                      className="shrink-0 rounded p-0.5 text-destructive/80 transition-colors hover:bg-destructive/15 hover:text-destructive"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ) : null}
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" size="sm" onClick={() => setCheckId(s.id)}>
                    <ListChecks className="size-4" />Connexion
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setSandboxSaas(s)}>
                    <Play className="size-4" />Tester Webhook
                  </Button>
                  <ConfirmDialog
                    title="Régénérer les clés ?"
                    description="Le secret de signature actuel sera remplacé. Mettez à jour VN_WEBHOOK_SECRET sur votre SaaS. Les identifiants publics restent inchangés."
                    confirmLabel="Régénérer"
                    onConfirm={() => regen.mutate({ id: s.id, name: s.name })}
                    trigger={<Button variant="outline" size="sm" className="w-full" disabled={regen.isPending}><KeyRound className="size-4" />Régénérer</Button>}
                  />
                  <ConfirmDialog
                    title={`Supprimer ${s.name} ?`}
                    description="Liens, clics et événements associés seront supprimés."
                    confirmLabel="Supprimer"
                    destructive
                    onConfirm={() => del.mutate(s.id)}
                    trigger={<Button variant="ghost" size="sm" className="w-full text-destructive hover:text-destructive" aria-label="Supprimer"><Trash2 className="size-4" />Supprimer</Button>}
                  />
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <SaasFormDialog
        open={open || !!editing}
        editing={editing}
        onOpenChange={(o) => {
          if (!o) {
            setOpen(false);
            setEditing(null);
          }
        }}
        onCreated={(s) => { setSecrets(s); qc.invalidateQueries({ queryKey: ["saas"] }); }}
        onUpdated={() => { setEditing(null); qc.invalidateQueries({ queryKey: ["saas"] }); }}
      />
      <SecretsDialog secrets={secrets} onClose={() => setSecrets(null)} />
      <ConnectionChecklist saas={data?.find((x) => x.id === checkId) ?? null} onClose={() => setCheckId(null)} />
      <WebhookSandboxDialog saas={sandboxSaas} onClose={() => setSandboxSaas(null)} />
    </>
  );
}

function SaasFormDialog({
  open,
  editing,
  onOpenChange,
  onCreated,
  onUpdated,
}: {
  open: boolean;
  editing: EditableSaas | null;
  onOpenChange: (o: boolean) => void;
  onCreated: (s: Secrets) => void;
  onUpdated: () => void;
}) {
  const [form, setForm] = useState({ name: "", url: "", logo_url: "" });
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (editing) {
      setForm({ name: editing.name, url: editing.url, logo_url: editing.logo_url ?? "" });
    } else if (open) {
      setForm({ name: "", url: "", logo_url: "" });
    }
  }, [editing, open]);

  const createMut = useMutation({
    mutationFn: (v: typeof form) => createSaas({ data: v }).then((r) => ({ ...r, name: v.name })),
    onSuccess: (r) => { onOpenChange(false); setForm({ name: "", url: "", logo_url: "" }); onCreated(r); },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateMut = useMutation({
    mutationFn: (v: typeof form & { id: string }) => updateSaas({ data: v }),
    onSuccess: () => { toast.success("SaaS mis à jour"); onOpenChange(false); onUpdated(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const isPending = createMut.isPending || updateMut.isPending;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Veuillez sélectionner un fichier image valide (PNG, JPG, SVG, WebP)");
      return;
    }

    setUploading(true);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Redimensionner automatiquement le logo en format compact (max 128x128)
        const canvas = document.createElement("canvas");
        const maxDim = 128;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          }
        } else {
          if (height > maxDim) {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL("image/webp", 0.85);
          setForm((prev) => ({ ...prev, logo_url: compressed }));
          setUploading(false);
          toast.success("Logo optimisé et chargé");
        } else {
          setForm((prev) => ({ ...prev, logo_url: String(reader.result) }));
          setUploading(false);
        }
      };
      img.onerror = () => {
        setUploading(false);
        toast.error("Erreur de décodage de l'image");
      };
      img.src = String(reader.result);
    };
    reader.onerror = () => {
      setUploading(false);
      toast.error("Erreur lors de la lecture du fichier");
    };
    reader.readAsDataURL(file);
  };

  const removeLogo = () => {
    setForm((prev) => ({ ...prev, logo_url: "" }));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const p = saasInput.safeParse(form);
    if (!p.success) {
      const issue = p.error.issues[0];
      const field = issue?.path[0];
      if (field === "name") toast.error("Nom requis (1 à 80 caractères)");
      else if (field === "url") toast.error("URL invalide (ex: https://example.com)");
      else toast.error(issue?.message ?? "Champs invalides");
      return;
    }
    if (editing) {
      updateMut.mutate({ ...form, id: editing.id });
    } else {
      createMut.mutate(form);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{editing ? "Modifier le SaaS" : "Nouveau SaaS"}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="n">Nom</Label>
            <Input id="n" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="MarketNet" maxLength={80} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="u">URL</Label>
            <Input id="u" type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://marketnet.app" required />
          </div>

          <div className="space-y-2">
            <Label>Logo</Label>
            {form.logo_url ? (
              <div className="flex items-center gap-3 rounded-lg border bg-muted/20 p-2">
                <img src={form.logo_url} alt="Logo aperçu" className="size-12 rounded-md border object-cover bg-background" />
                <div className="flex-1 min-w-0 text-xs text-muted-foreground truncate">
                  Logo sélectionné
                </div>
                <Button type="button" variant="ghost" size="icon" onClick={removeLogo} className="size-8 text-destructive">
                  <X className="size-4" />
                </Button>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="logo-file"
                  className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-4 cursor-pointer hover:bg-muted/40 transition-colors text-center"
                >
                  <Upload className="size-5 text-muted-foreground" />
                  <span className="text-xs font-medium">Cliquez pour importer une image (PNG, JPG, SVG, WebP)</span>
                  <span className="text-[11px] text-muted-foreground">Max 2 Mo</span>
                </label>
                <input
                  id="logo-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="hidden"
                  onChange={handleFileUpload}
                  disabled={uploading}
                />
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="submit" disabled={isPending || uploading}>
              {isPending ? (editing ? "Enregistrement…" : "Création…") : (editing ? "Enregistrer" : "Créer")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SecretsDialog({ secrets, onClose }: { secrets: Secrets | null; onClose: () => void }) {
  return (
    <Dialog open={!!secrets} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader><DialogTitle>Clés de {secrets?.name}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Affichées une seule fois. Copiez-les maintenant.</p>
        {secrets ? (
          <div className="space-y-3">
            <CopyField label="VN_COLLECTOR_URL — adresse de VisionNet" value={TRACKING_ORIGIN} />
            <CopyField label="VN_SITE_ID — identifiant du site" value={secrets.siteId} />
            <CopyField label="VN_PUBLIC_KEY — clé publique du script" value={secrets.publicKey} />
            <CopyField label="VN_WEBHOOK_SECRET — secret serveur de signature (HMAC-SHA256)" value={secrets.webhookSecret} />
          </div>
        ) : null}
        <DialogFooter><Button onClick={onClose}>J'ai copié</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
