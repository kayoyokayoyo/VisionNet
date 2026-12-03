import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import { CalendarClock, Download, Mail, Send, Sparkles, Unplug } from "lucide-react";
import { toast } from "sonner";
import {
  disconnectEmail,
  generateReportPreview,
  getEmailConfig,
  saveEmailConfig,
  sendReportNow,
} from "@/lib/email.functions";
import { saasListQuery } from "@/routes/_authenticated/saas";
import { TRACKING_ORIGIN } from "@/lib/tracking-config";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { CopyField } from "@/components/app/copy-field";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type AiProvider = "none" | "gemini" | "openai" | "lovable";
type Schedule = "manual" | "daily" | "weekly" | "monthly";

const SCHEDULE_LABELS: Record<Schedule, string> = {
  manual: "Manuel",
  daily: "Quotidien",
  weekly: "Hebdomadaire",
  monthly: "Mensuel",
};

const WEEKDAYS = [
  ["1", "Lundi"],
  ["2", "Mardi"],
  ["3", "Mercredi"],
  ["4", "Jeudi"],
  ["5", "Vendredi"],
  ["6", "Samedi"],
  ["7", "Dimanche"],
] as const;

export function EmailReportCard() {
  const qc = useQueryClient();
  const getCfgFn = useServerFn(getEmailConfig);
  const saveFn = useServerFn(saveEmailConfig);
  const sendNowFn = useServerFn(sendReportNow);
  const previewFn = useServerFn(generateReportPreview);
  const discFn = useServerFn(disconnectEmail);

  const cfgQ = useQuery({ queryKey: ["email-config"], queryFn: () => getCfgFn() });
  const saasQ = useQuery(saasListQuery);

  const [resendKey, setResendKey] = useState("");
  const [fromEmail, setFromEmail] = useState("VisionNet <onboarding@resend.dev>");
  const [toEmail, setToEmail] = useState("");
  const [aiProvider, setAiProvider] = useState<AiProvider>("gemini");
  const [aiKey, setAiKey] = useState("");
  const [aiModel, setAiModel] = useState("");
  const [schedule, setSchedule] = useState<Schedule>("weekly");
  const [sendHour, setSendHour] = useState("8");
  const [weekday, setWeekday] = useState("1");
  const [periodDays, setPeriodDays] = useState("7");
  const [saasId, setSaasId] = useState("all");

  useEffect(() => {
    const d = cfgQ.data;
    if (d?.configured) {
      setFromEmail(d.fromEmail);
      setToEmail(d.toEmail);
      setAiProvider(d.aiProvider as AiProvider);
      setAiModel(d.aiModel);
      setSchedule(d.schedule as Schedule);
      setSendHour(String(d.sendHour));
      setWeekday(String(d.weekday));
      setPeriodDays(String(d.periodDays));
      setSaasId(d.saasId);
    }
  }, [cfgQ.data]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["email-config"] });

  const save = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          resendApiKey: resendKey || undefined,
          fromEmail,
          toEmail,
          aiProvider,
          aiApiKey: aiKey || undefined,
          aiModel: aiModel || undefined,
          schedule,
          sendHour: Number(sendHour),
          weekday: Number(weekday),
          periodDays: Number(periodDays),
          saasId,
        },
      }),
    onSuccess: () => {
      setResendKey("");
      setAiKey("");
      toast.success("Configuration Email & Rapports enregistrée");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const sendNow = useMutation({
    mutationFn: () => sendNowFn(),
    onSuccess: (r) => {
      toast.success(`Rapport envoyé (${r.aiSource === "ai" ? "enrichi par IA" : "analyse standard"})`);
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const downloadReport = useMutation({
    mutationFn: () =>
      previewFn({
        data: {
          saasId,
          periodDays: Number(periodDays),
        },
      }),
    onSuccess: (r) => {
      const blob = new Blob([r.html], { type: "text/html;charset=utf-8" });
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = r.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 1500);
      toast.success("Rapport téléchargé (ouvrable et imprimable en PDF)");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const disconnect = useMutation({
    mutationFn: () => discFn(),
    onSuccess: () => {
      toast.success("Canal Email déconnecté");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const cfg = cfgQ.data;
  const configured = !!cfg?.configured;

  return (
    <Card className="min-w-0 gap-5 p-4 sm:p-5">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        <div className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Mail className="size-5" />
        </div>
        <div className="min-w-0">
          <div className="truncate font-medium">Email & Rapports IA</div>
          <div className="truncate text-xs text-muted-foreground">
            {configured
              ? `${cfg.toEmail} · ${SCHEDULE_LABELS[cfg.schedule as Schedule] ?? cfg.schedule}${
                  cfg.lastSentAt
                    ? ` · Dernier envoi ${formatDistanceToNow(new Date(cfg.lastSentAt), { locale: fr, addSuffix: true })}`
                    : ""
                }`
              : "Rapports analytiques automatisés avec graphiques et agent IA"}
          </div>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <StatusBadge tone={configured ? "success" : "neutral"}>
            {configured ? "Actif" : "Non configuré"}
          </StatusBadge>
        </div>
      </div>

      {cfgQ.isLoading ? (
        <Skeleton className="h-44" />
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Tabs defaultValue="delivery" className="min-w-0">
            <TabsList className="grid h-auto w-full grid-cols-3">
              <TabsTrigger value="delivery" className="text-xs sm:text-sm">
                Envoi
              </TabsTrigger>
              <TabsTrigger value="ai" className="gap-1.5 text-xs sm:text-sm">
                <Sparkles className="size-3.5" />
                Agent IA
              </TabsTrigger>
              <TabsTrigger value="schedule" className="gap-1.5 text-xs sm:text-sm">
                <CalendarClock className="size-3.5" />
                Planification
              </TabsTrigger>
            </TabsList>

            <TabsContent value="delivery" className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="em-to">Email destinataire</Label>
                  <Input
                    id="em-to"
                    type="email"
                    required
                    value={toEmail}
                    onChange={(e) => setToEmail(e.target.value)}
                    placeholder="vous@exemple.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="em-from">Expéditeur</Label>
                  <Input
                    id="em-from"
                    required
                    value={fromEmail}
                    onChange={(e) => setFromEmail(e.target.value)}
                    placeholder="VisionNet <rapports@votredomaine.com>"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="em-resend">Clé API Resend</Label>
                <Input
                  id="em-resend"
                  type="password"
                  autoComplete="off"
                  value={resendKey}
                  onChange={(e) => setResendKey(e.target.value)}
                  placeholder={configured && cfg.hasResendKey ? "•••••••• (clé enregistrée — laisser vide pour conserver)" : "re_..."}
                  required={!configured}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>SaaS analysé</Label>
                  <Select value={saasId} onValueChange={setSaasId}>
                    <SelectTrigger className="w-full" aria-label="SaaS analysé">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Tous les SaaS</SelectItem>
                      {saasQ.data?.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Période du rapport</Label>
                  <Select value={periodDays} onValueChange={setPeriodDays}>
                    <SelectTrigger className="w-full" aria-label="Période du rapport">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="7">7 derniers jours</SelectItem>
                      <SelectItem value="14">14 derniers jours</SelectItem>
                      <SelectItem value="30">30 derniers jours</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="ai" className="mt-4 space-y-3">
              <div className="space-y-1.5">
                <Label>Fournisseur IA pour enrichir les recommandations</Label>
                <Select value={aiProvider} onValueChange={(v) => setAiProvider(v as AiProvider)}>
                  <SelectTrigger className="w-full" aria-label="Fournisseur IA">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="gemini">Google Gemini (clé API Gemini)</SelectItem>
                    <SelectItem value="openai">OpenAI (clé API GPT)</SelectItem>
                    <SelectItem value="lovable">Lovable AI (clé serveur intégrée)</SelectItem>
                    <SelectItem value="none">Désactivé (synthèse analytique standard)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {(aiProvider === "gemini" || aiProvider === "openai") && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="em-ai-key">
                      {aiProvider === "gemini" ? "Clé API Gemini" : "Clé API OpenAI"}
                    </Label>
                    <Input
                      id="em-ai-key"
                      type="password"
                      autoComplete="off"
                      value={aiKey}
                      onChange={(e) => setAiKey(e.target.value)}
                      placeholder={
                        configured && cfg.hasAiKey
                          ? "•••••••• (clé enregistrée)"
                          : aiProvider === "gemini"
                            ? "AIza..."
                            : "sk-..."
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="em-ai-model">Modèle (optionnel)</Label>
                    <Input
                      id="em-ai-model"
                      value={aiModel}
                      onChange={(e) => setAiModel(e.target.value)}
                      placeholder={aiProvider === "gemini" ? "gemini-2.5-flash" : "gpt-4o-mini"}
                    />
                  </div>
                </div>
              )}

              <p className="text-xs text-muted-foreground">
                L'agent IA rédige un résumé exécutif, identifie les signaux clés et propose 3 recommandations priorisées à partir de vos chiffres réels (aucune donnée personnelle envoyée).
              </p>
            </TabsContent>

            <TabsContent value="schedule" className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Fréquence</Label>
                  <Select value={schedule} onValueChange={(v) => setSchedule(v as Schedule)}>
                    <SelectTrigger className="w-full" aria-label="Fréquence d'envoi">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="manual">Manuel uniquement</SelectItem>
                      <SelectItem value="daily">Quotidien</SelectItem>
                      <SelectItem value="weekly">Hebdomadaire</SelectItem>
                      <SelectItem value="monthly">Mensuel (1er du mois)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Heure (UTC)</Label>
                  <Select value={sendHour} onValueChange={setSendHour} disabled={schedule === "manual"}>
                    <SelectTrigger className="w-full" aria-label="Heure d'envoi">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from({ length: 24 }, (_, h) => (
                        <SelectItem key={h} value={String(h)}>
                          {String(h).padStart(2, "0")}:00
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {schedule === "weekly" && (
                  <div className="space-y-1.5">
                    <Label>Jour d'envoi</Label>
                    <Select value={weekday} onValueChange={setWeekday}>
                      <SelectTrigger className="w-full" aria-label="Jour d'envoi">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {WEEKDAYS.map(([val, label]) => (
                          <SelectItem key={val} value={val}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>

              {configured && schedule !== "manual" && (
                <CopyField
                  label="URL Cron automatique (à appeler via cron-job.org / Vercel Cron toutes les heures)"
                  value={`${TRACKING_ORIGIN}/api/public/cron-reports?token=${cfg.cronSecret}`}
                />
              )}
            </TabsContent>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Enregistrement…" : "Enregistrer"}
            </Button>

            {configured && (
              <Button
                type="button"
                variant="outline"
                onClick={() => sendNow.mutate()}
                disabled={sendNow.isPending}
              >
                <Send className="size-4" />
                {sendNow.isPending ? "Envoi…" : "Envoyer maintenant"}
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={() => downloadReport.mutate()}
              disabled={downloadReport.isPending}
            >
              <Download className="size-4" />
              {downloadReport.isPending ? "Génération…" : "Télécharger le rapport"}
            </Button>

            {configured && (
              <ConfirmDialog
                title="Déconnecter le canal Email ?"
                description="Les clés Resend, IA et la planification seront supprimées."
                confirmLabel="Déconnecter"
                destructive
                onConfirm={() => disconnect.mutate()}
                trigger={
                  <Button type="button" variant="ghost" className="sm:ml-auto">
                    <Unplug className="size-4" />
                    Déconnecter
                  </Button>
                }
              />
            )}
          </div>
        </form>
      )}
    </Card>
  );
}
