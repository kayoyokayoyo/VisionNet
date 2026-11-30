import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import { CheckCircle2, Circle, RefreshCw, Send, XCircle } from "lucide-react";
import { toast } from "sonner";
import { sendTestEvent, verifySaasInstall } from "@/lib/saas-connection.functions";
import { TRACKING_ORIGIN } from "@/lib/tracking-config";
import { CopyField } from "@/components/app/copy-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type ConnectionSaas = {
  id: string; name: string; url: string; site_id: string | null; public_key: string | null;
  first_visit_at: string | null; last_visit_at: string | null; last_server_event_at: string | null;
  last_event_at: string | null; last_error: string | null; last_error_at: string | null;
};

const ago = (d: string | null) => (d ? formatDistanceToNow(new Date(d), { addSuffix: true, locale: fr }) : null);

function Item({ state, title, detail }: { state: "ok" | "todo" | "error"; title: string; detail?: React.ReactNode }) {
  const Icon = state === "ok" ? CheckCircle2 : state === "error" ? XCircle : Circle;
  const color = state === "ok" ? "text-success" : state === "error" ? "text-destructive" : "text-muted-foreground";
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 py-2.5">
      <Icon className={`mt-0.5 size-4 shrink-0 ${color}`} />
      <div className="min-w-0"><div className="text-sm font-medium">{title}</div>{detail ? <div className="break-words text-xs text-muted-foreground">{detail}</div> : null}</div>
    </li>
  );
}

export function ConnectionChecklist({ saas, onClose }: { saas: ConnectionSaas | null; onClose: () => void }) {
  const qc = useQueryClient();
  const verifyFn = useServerFn(verifySaasInstall);
  const testFn = useServerFn(sendTestEvent);
  const verify = useMutation({
    mutationFn: (id: string) => verifyFn({ data: { id } }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["saas"] }); (r.trackerFound && r.siteIdMatches ? toast.success : toast.warning)(r.message); },
    onError: (e: Error) => toast.error(e.message),
  });
  const test = useMutation({
    mutationFn: (id: string) => testFn({ data: { id } }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["saas"] }); (r.ok ? toast.success : toast.error)(r.message); },
    onError: (e: Error) => toast.error(e.message),
  });
  const origin = TRACKING_ORIGIN;
  const v = verify.data;

  return (
    <Dialog open={!!saas} onOpenChange={(o) => { if (!o) { verify.reset(); test.reset(); onClose(); } }}>
      <DialogContent className="max-h-[85dvh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>Connexion de {saas?.name}</DialogTitle></DialogHeader>
        {saas ? (
          <div className="space-y-4">
            <ul className="divide-y">
              <Item state={saas.site_id && saas.public_key ? "ok" : "todo"} title="Identifiants du site créés" detail={saas.site_id ?? "Régénérez les clés"} />
              <Item
                state={v ? (v.trackerFound && v.siteIdMatches ? "ok" : "error") : saas.first_visit_at ? "ok" : "todo"}
                title="Script de suivi installé"
                detail={v ? v.message : saas.first_visit_at ? "Détecté par une visite reçue" : "Cliquez sur « Re-vérifier »"}
              />
              <Item state={saas.last_visit_at ? "ok" : "todo"} title="Visites reçues" detail={saas.last_visit_at ? `Dernière visite ${ago(saas.last_visit_at)}` : "Aucune visite pour l'instant"} />
              <Item
                state={saas.last_server_event_at || saas.last_event_at ? "ok" : test.data && !test.data.ok ? "error" : "todo"}
                title="Événements signés reçus du serveur"
                detail={saas.last_server_event_at || saas.last_event_at ? `Dernier ${ago(saas.last_server_event_at ?? saas.last_event_at)}` : "Envoyez un événement test"}
              />
              <Item
                state={saas.last_error ? "error" : "ok"}
                title="Dernière erreur"
                detail={saas.last_error ? `${saas.last_error} — ${ago(saas.last_error_at)}` : "Aucune erreur"}
              />
            </ul>
            {test.data ? <p className={`text-xs ${test.data.ok ? "text-success" : "text-destructive"}`}>Test : {test.data.message}</p> : null}
            <CopyField label="Script à coller dans le <head> du SaaS" value={`<script async src="${origin}/tracker.js" data-site-id="${saas.site_id ?? ""}" data-key="${saas.public_key ?? ""}"></script>`} />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => verify.mutate(saas.id)} disabled={verify.isPending}><RefreshCw className={`size-4 ${verify.isPending ? "animate-spin" : ""}`} />Re-vérifier</Button>
              <Button onClick={() => test.mutate(saas.id)} disabled={test.isPending}><Send className="size-4" />{test.isPending ? "Envoi…" : "Envoyer un événement test"}</Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
