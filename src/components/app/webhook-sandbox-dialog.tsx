import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Play, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { simulateWebhook } from "@/lib/saas-connection.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

type EventType = "signup" | "onboarding_step" | "activation" | "subscription_activated" | "subscription_cancelled";

export function WebhookSandboxDialog({
  saas,
  onClose,
}: {
  saas: { id: string; name: string; site_id: string | null } | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const simFn = useServerFn(simulateWebhook);
  const [eventType, setEventType] = useState<EventType>("signup");
  const [userId, setUserId] = useState("user_" + Math.floor(Math.random() * 10000));
  const [vnRef, setVnRef] = useState("");
  const [visitorId, setVisitorId] = useState("");
  const [step, setStep] = useState("");
  const [result, setResult] = useState<any>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!saas) throw new Error("Aucun SaaS sélectionné");
      return simFn({
        data: {
          id: saas.id,
          eventType,
          externalUserId: userId,
          vnRef: vnRef || null,
          visitorId: visitorId || null,
          step: step || null,
        },
      });
    },
    onSuccess: (data) => {
      setResult(data);
      if (data.ok) {
        toast.success(`Événement reçu avec succès (${data.status})`);
        qc.invalidateQueries({ queryKey: ["saas"] });
        qc.invalidateQueries({ queryKey: ["events"] });
      } else {
        toast.error(`Erreur ${data.status}`);
      }
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  return (
    <Dialog open={!!saas} onOpenChange={(o) => { if (!o) { setResult(null); onClose(); } }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-2xl overflow-y-auto overflow-x-hidden p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6 text-left">
            <span className="truncate">Bac à sable Webhooks · {saas?.name}</span>
          </DialogTitle>
          <DialogDescription className="text-left">
            Simulez l'envoi d'un événement serveur signé en temps réel avec calcul automatique de la signature HMAC-SHA256.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-4 pt-2">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <Label>Type d'événement</Label>
              <Select value={eventType} onValueChange={(v) => setEventType(v as EventType)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="signup">signup (Inscription)</SelectItem>
                  <SelectItem value="onboarding_step">onboarding_step (Étape onboarding)</SelectItem>
                  <SelectItem value="activation">activation (Activation)</SelectItem>
                  <SelectItem value="subscription_activated">subscription_activated (Paiement validé)</SelectItem>
                  <SelectItem value="subscription_cancelled">subscription_cancelled (Résiliation)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sim-user">External User ID</Label>
              <Input
                id="sim-user"
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                placeholder="Ex: usr_98124"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sim-ref">Référence d'affiliation (vn_ref, optionnel)</Label>
              <Input
                id="sim-ref"
                value={vnRef}
                onChange={(e) => setVnRef(e.target.value)}
                placeholder="Ex: promo2025"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sim-vid">Visitor ID (vn_vid, optionnel)</Label>
              <Input
                id="sim-vid"
                value={visitorId}
                onChange={(e) => setVisitorId(e.target.value)}
                placeholder="Ex: d8c9f0a2-..."
              />
            </div>

            {eventType === "onboarding_step" && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="sim-step">Nom de l'étape (step)</Label>
                <Input
                  id="sim-step"
                  value={step}
                  onChange={(e) => setStep(e.target.value)}
                  placeholder="Ex: profile_completed"
                />
              </div>
            )}
          </div>

          <Button
            className="w-full"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending || !userId.trim()}
          >
            {mutation.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin mr-2" />
                Simulation et signature HMAC en cours…
              </>
            ) : (
              <>
                <Play className="size-4 mr-2" />
                Simuler l'envoi signé
              </>
            )}
          </Button>

          {result && (
            <div className="mt-4 min-w-0 space-y-3 rounded-lg border bg-muted/30 p-3 text-xs sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                <span className="font-semibold text-foreground">Résultat de la requête</span>
                <span className={`inline-flex items-center gap-1 font-mono font-bold ${result.ok ? "text-green-600 dark:text-green-400" : "text-destructive"}`}>
                  {result.ok ? <CheckCircle2 className="size-3.5" /> : <AlertCircle className="size-3.5" />}
                  HTTP {result.status}
                </span>
              </div>

              {result.ok && (
                <p className="text-[11px] text-muted-foreground">
                  Événement de test vérifié sans impacter vos statistiques réelles.
                </p>
              )}

              {result.request && (
                <div className="min-w-0 space-y-1.5">
                  <div className="font-medium text-muted-foreground">En-têtes générés :</div>
                  <pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-all rounded bg-background/80 p-2.5 font-mono text-[11px] leading-relaxed">
                    {JSON.stringify(result.request.headers, null, 2)}
                  </pre>
                  <div className="pt-1 font-medium text-muted-foreground">Corps envoyé :</div>
                  <pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-all rounded bg-background/80 p-2.5 font-mono text-[11px] leading-relaxed">
                    {JSON.stringify(result.request.body, null, 2)}
                  </pre>
                </div>
              )}

              <div className="min-w-0 space-y-1.5 pt-1">
                <div className="font-medium text-muted-foreground">Réponse reçue du serveur VisionNet :</div>
                <pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-all rounded bg-background/80 p-2.5 font-mono text-[11px] leading-relaxed">
                  {typeof result.response === "object" ? JSON.stringify(result.response, null, 2) : result.response}
                </pre>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
