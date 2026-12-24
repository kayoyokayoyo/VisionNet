import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { format, formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Download,
  History,
  Mail,
  Pause,
  Pencil,
  Play,
  PlugZap,
  Send,
  Sparkles,
  Unplug,
} from "lucide-react";
import { toast } from "sonner";
import {
  disconnectEmail,
  generateReportPreview,
  getEmailConfig,
  getEmailReportHistory,
  saveEmailConfig,
  sendReportNow,
  setEmailScheduleStatus,
  verifySmtpConnection,
  type ReportHistoryItem,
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
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type AiProvider = "none" | "gemini" | "openai" | "lovable";
type Schedule = "manual" | "daily" | "weekly" | "monthly";
type ScheduleStatus = "active" | "paused" | "disabled";

const SCHEDULE_LABELS: Record<Schedule, string> = {
  manual: "Manuel",
  daily: "Quotidien",
  weekly: "Hebdomadaire",
  monthly: "Mensuel",
};

const AI_LABELS: Record<AiProvider, string> = {
  gemini: "Google Gemini",
  openai: "OpenAI",
  lovable: "Lovable AI",
  none: "Analyse système",
};

const TIMEZONES = [
  { value: "UTC", label: "UTC" },
  { value: "Africa/Kinshasa", label: "Kinshasa (WAT)" },
  { value: "Africa/Lubumbashi", label: "Lubumbashi (CAT)" },
  { value: "Africa/Lagos", label: "Lagos (WAT)" },
  { value: "Africa/Abidjan", label: "Abidjan (GMT)" },
  { value: "Africa/Casablanca", label: "Casablanca" },
  { value: "Europe/Paris", label: "Paris (CET/CEST)" },
  { value: "Europe/Brussels", label: "Bruxelles (CET/CEST)" },
  { value: "America/Montreal", label: "Montréal (EST/EDT)" },
  { value: "America/New_York", label: "New York (EST/EDT)" },
] as const;

const WEEKDAYS = [
  ["1", "Lundi"],
  ["2", "Mardi"],
  ["3", "Mercredi"],
  ["4", "Jeudi"],
  ["5", "Vendredi"],
  ["6", "Samedi"],
  ["7", "Dimanche"],
] as const;

function triggerPdfDownload(pdfBase64: string, filename: string) {
  const bin = atob(pdfBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: "application/pdf" });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
}

export function EmailReportCard() {
  const qc = useQueryClient();
  const getCfgFn = useServerFn(getEmailConfig);
  const saveFn = useServerFn(saveEmailConfig);
  const verifyFn = useServerFn(verifySmtpConnection);
  const statusFn = useServerFn(setEmailScheduleStatus);
  const historyFn = useServerFn(getEmailReportHistory);
  const sendNowFn = useServerFn(sendReportNow);
  const previewFn = useServerFn(generateReportPreview);
  const discFn = useServerFn(disconnectEmail);

  const cfgQ = useQuery({ queryKey: ["email-config"], queryFn: () => getCfgFn() });
  const historyQ = useQuery({
    queryKey: ["email-history"],
    queryFn: () => historyFn(),
    enabled: !!cfgQ.data?.configured,
  });
  const saasQ = useQuery(saasListQuery);

  const [editing, setEditing] = useState(false);
  const [smtpHost, setSmtpHost] = useState("smtp.gmail.com");
  const [smtpPort, setSmtpPort] = useState("587");
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPass, setSmtpPass] = useState("");
  const [fromEmail, setFromEmail] = useState("");
  const [toEmail, setToEmail] = useState("");
  const [aiProvider, setAiProvider] = useState<AiProvider>("gemini");
  const [aiKey, setAiKey] = useState("");
  const [aiModel, setAiModel] = useState("");
  const [schedule, setSchedule] = useState<Schedule>("weekly");
  const [timezone, setTimezone] = useState("Africa/Kinshasa");
  const [sendHour, setSendHour] = useState("8");
  const [weekday, setWeekday] = useState("1");
  const [periodDays, setPeriodDays] = useState("7");
  const [saasId, setSaasId] = useState("all");

  useEffect(() => {
    const d = cfgQ.data;
    if (d?.configured) {
      setSmtpHost(d.smtpHost);
      setSmtpPort(String(d.smtpPort));
      setSmtpSecure(d.smtpSecure);
      setSmtpUser(d.smtpUser);
      setFromEmail(d.fromEmail);
      setToEmail(d.toEmail);
      setAiProvider(d.aiProvider as AiProvider);
      setAiModel(d.aiModel);
      setSchedule(d.schedule as Schedule);
      setTimezone(d.timezone || "UTC");
      setSendHour(String(d.sendHour));
      setWeekday(String(d.weekday));
      setPeriodDays(String(d.periodDays));
      setSaasId(d.saasId);
    }
  }, [cfgQ.data]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["email-config"] });
    qc.invalidateQueries({ queryKey: ["email-history"] });
  };

  const save = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          smtpHost,
          smtpPort: Number(smtpPort) || 587,
          smtpSecure,
          smtpUser,
          smtpPass: smtpPass || undefined,
          fromEmail: fromEmail.trim() || smtpUser.trim(),
          toEmail,
          aiProvider,
          aiApiKey: aiKey || undefined,
          aiModel: aiModel || undefined,
          schedule,
          scheduleStatus: schedule === "manual" ? "disabled" : "active",
          timezone,
          sendHour: Number(sendHour),
          weekday: Number(weekday),
          periodDays: Number(periodDays),
          saasId,
        },
      }),
    onSuccess: () => {
      setSmtpPass("");
      setAiKey("");
      setEditing(false);
      toast.success("Configuration Email & Rapports enregistrée");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const verifySmtp = useMutation({
    mutationFn: () =>
      verifyFn({
        data: {
          smtpHost: smtpHost || undefined,
          smtpPort: Number(smtpPort) || undefined,
          smtpSecure,
          smtpUser: smtpUser || undefined,
          smtpPass: smtpPass || undefined,
        },
      }),
    onSuccess: () => toast.success("Connexion SMTP vérifiée"),
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleSchedule = useMutation({
    mutationFn: (status: ScheduleStatus) => statusFn({ data: { status } }),
    onSuccess: (r) => {
      toast.success(
        r.status === "active"
          ? "Planification reprise"
          : r.status === "paused"
            ? "Planification suspendue"
            : "Planification désactivée",
      );
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const sendNow = useMutation({
    mutationFn: () => sendNowFn(),
    onSuccess: (r) => {
      toast.success(`Rapport envoyé (${r.aiSource === "ai" ? "Agent IA" : "Système"})`);
      refresh();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      refresh();
    },
  });

  const downloadReport = useMutation({
    mutationFn: (params?: { saasId?: string; periodDays?: number }) =>
      previewFn({
        data: {
          saasId: params?.saasId ?? saasId,
          periodDays: params?.periodDays ?? Number(periodDays),
        },
      }),
    onSuccess: (r) => {
      triggerPdfDownload(r.pdfBase64, r.filename);
      toast.success("Rapport PDF téléchargé");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const disconnect = useMutation({
    mutationFn: () => discFn(),
    onSuccess: () => {
      setEditing(false);
      toast.success("Canal Email déconnecté");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const cfg = cfgQ.data;
  const configured = !!cfg?.configured;
  const showForm = !configured || editing;

  const badge = !configured
    ? { tone: "neutral" as const, label: "Non configuré" }
    : cfg.lastError
      ? { tone: "danger" as const, label: "Erreur" }
      : cfg.schedule !== "manual" && cfg.scheduleStatus === "paused"
        ? { tone: "warning" as const, label: "En pause" }
        : cfg.schedule !== "manual" && cfg.scheduleStatus === "active"
          ? { tone: "success" as const, label: "Planifié" }
          : { tone: "success" as const, label: "Actif" };

  return (
    <Card className="min-w-0 gap-5 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <Mail className="size-5" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">Email & Rapports IA</h2>
            {configured ? (
              <p className="truncate text-xs text-muted-foreground">
                {cfg.toEmail} · {SCHEDULE_LABELS[cfg.schedule as Schedule] ?? cfg.schedule}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">SMTP, rédaction IA et envoi automatique</p>
            )}
          </div>
        </div>
        <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
      </div>

      {cfgQ.isLoading ? (
        <Skeleton className="h-44" />
      ) : !showForm && cfg?.configured ? (
        <div className="space-y-5">
          {/* Last error banner if any */}
          {cfg.lastError && (
            <div className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  Dernier échec ({cfg.retryCount}/{cfg.maxRetries} tentatives)
                </div>
                <div className="mt-0.5 break-words opacity-90">{cfg.lastError}</div>
              </div>
            </div>
          )}

          {/* Status Grid */}
          <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-3.5 text-xs sm:grid-cols-4">
            <div className="min-w-0">
              <dt className="text-muted-foreground">Serveur SMTP</dt>
              <dd className="mt-0.5 truncate font-medium">{cfg.smtpHost}:{cfg.smtpPort}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">Rédaction</dt>
              <dd className="mt-0.5 truncate font-medium">{AI_LABELS[cfg.aiProvider as AiProvider] ?? "Système"}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">Période</dt>
              <dd className="mt-0.5 font-medium">{cfg.periodDays} jours</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted-foreground">
                {cfg.nextRunAt ? "Prochaine exécution" : "Dernier envoi"}
              </dt>
              <dd className="mt-0.5 truncate font-medium">
                {cfg.nextRunAt
                  ? format(new Date(cfg.nextRunAt), "d MMM HH:mm", { locale: fr })
                  : cfg.lastSentAt
                    ? formatDistanceToNow(new Date(cfg.lastSentAt), { locale: fr, addSuffix: true })
                    : "Jamais"}
              </dd>
            </div>
          </dl>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => sendNow.mutate()} disabled={sendNow.isPending}>
              <Send className="size-3.5" />
              {sendNow.isPending ? "Envoi…" : "Envoyer maintenant"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => verifySmtp.mutate()}
              disabled={verifySmtp.isPending}
            >
              <PlugZap className="size-3.5" />
              {verifySmtp.isPending ? "Test…" : "Tester SMTP"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => downloadReport.mutate(undefined)}
              disabled={downloadReport.isPending}
            >
              <Download className="size-3.5" />
              {downloadReport.isPending ? "Génération…" : "Télécharger PDF"}
            </Button>

            {cfg.schedule !== "manual" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  toggleSchedule.mutate(cfg.scheduleStatus === "active" ? "paused" : "active")
                }
                disabled={toggleSchedule.isPending}
              >
                {cfg.scheduleStatus === "active" ? (
                  <>
                    <Pause className="size-3.5" />
                    Suspendre
                  </>
                ) : (
                  <>
                    <Play className="size-3.5" />
                    Reprendre
                  </>
                )}
              </Button>
            )}

            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
              <Pencil className="size-3.5" />
              Modifier
            </Button>

            <ConfirmDialog
              title="Déconnecter Email & Rapports IA ?"
              description="Les identifiants SMTP, la clé IA et la planification seront supprimés."
              confirmLabel="Déconnecter"
              destructive
              onConfirm={() => disconnect.mutate()}
              trigger={
                <Button type="button" variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive sm:ml-auto">
                  <Unplug className="size-3.5" />
                  Déconnecter
                </Button>
              }
            />
          </div>

          {/* Cron URL */}
          {cfg.schedule !== "manual" && (
            <CopyField
              label={`Déclencheur serveur automatique (${cfg.timezone})`}
              value={`${TRACKING_ORIGIN}/api/public/cron-reports?token=${cfg.cronSecret}`}
            />
          )}

          {/* Real Report History */}
          <ReportHistorySection
            items={historyQ.data ?? []}
            loading={historyQ.isLoading}
            onDownload={(item) =>
              downloadReport.mutate({ saasId: item.saasId, periodDays: item.periodDays })
            }
            downloading={downloadReport.isPending}
          />
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Tabs defaultValue="smtp" className="min-w-0">
            <TabsList className="grid h-auto w-full grid-cols-3">
              <TabsTrigger value="smtp" className="text-xs sm:text-sm">
                SMTP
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

            <TabsContent value="smtp" className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="smtp-host">Hôte SMTP</Label>
                  <Input
                    id="smtp-host"
                    required
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    placeholder="smtp.gmail.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="smtp-port">Port</Label>
                  <Input
                    id="smtp-port"
                    type="number"
                    required
                    min={1}
                    max={65535}
                    value={smtpPort}
                    onChange={(e) => {
                      setSmtpPort(e.target.value);
                      if (e.target.value === "465") setSmtpSecure(true);
                      else if (e.target.value === "587") setSmtpSecure(false);
                    }}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="smtp-user">Utilisateur SMTP</Label>
                  <Input
                    id="smtp-user"
                    required
                    value={smtpUser}
                    onChange={(e) => setSmtpUser(e.target.value)}
                    placeholder="contact@votredomaine.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="smtp-pass">Mot de passe SMTP</Label>
                  <Input
                    id="smtp-pass"
                    type="password"
                    autoComplete="off"
                    value={smtpPass}
                    onChange={(e) => setSmtpPass(e.target.value)}
                    placeholder={configured && cfg?.hasSmtpPass ? "•••••••• (chiffré)" : "Mot de passe d'application"}
                    required={!configured}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="em-to">Destinataire(s)</Label>
                  <Input
                    id="em-to"
                    required
                    value={toEmail}
                    onChange={(e) => setToEmail(e.target.value)}
                    placeholder="admin@exemple.com, equipe@exemple.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="em-from">Expéditeur</Label>
                  <Input
                    id="em-from"
                    value={fromEmail}
                    onChange={(e) => setFromEmail(e.target.value)}
                    placeholder="VisionNet <contact@votredomaine.com>"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
                <Label htmlFor="smtp-ssl" className="text-xs font-normal">
                  Connexion SSL/TLS directe (port 465)
                </Label>
                <div className="flex items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => verifySmtp.mutate()}
                    disabled={verifySmtp.isPending}
                  >
                    <PlugZap className="size-3" />
                    {verifySmtp.isPending ? "Test…" : "Tester"}
                  </Button>
                  <Switch id="smtp-ssl" checked={smtpSecure} onCheckedChange={setSmtpSecure} />
                </div>
              </div>
            </TabsContent>

            <TabsContent value="ai" className="mt-4 space-y-3">
              <div className="space-y-1.5">
                <Label>Fournisseur IA</Label>
                <Select value={aiProvider} onValueChange={(v) => setAiProvider(v as AiProvider)}>
                  <SelectTrigger className="w-full" aria-label="Fournisseur IA">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="gemini">Google Gemini</SelectItem>
                    <SelectItem value="openai">OpenAI</SelectItem>
                    <SelectItem value="lovable">Lovable AI</SelectItem>
                    <SelectItem value="none">Désactivé (analyse système)</SelectItem>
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
                        configured && cfg?.hasAiKey
                          ? "•••••••• (chiffrée)"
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
            </TabsContent>

            <TabsContent value="schedule" className="mt-4 space-y-3">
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
                  <Label>Période analysée</Label>
                  <Select value={periodDays} onValueChange={setPeriodDays}>
                    <SelectTrigger className="w-full" aria-label="Période du rapport">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">24 heures</SelectItem>
                      <SelectItem value="7">7 jours</SelectItem>
                      <SelectItem value="14">14 jours</SelectItem>
                      <SelectItem value="30">30 jours</SelectItem>
                      <SelectItem value="90">90 jours</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Fréquence</Label>
                  <Select value={schedule} onValueChange={(v) => setSchedule(v as Schedule)}>
                    <SelectTrigger className="w-full" aria-label="Fréquence d'envoi">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="manual">Manuel</SelectItem>
                      <SelectItem value="daily">Quotidien</SelectItem>
                      <SelectItem value="weekly">Hebdomadaire</SelectItem>
                      <SelectItem value="monthly">Mensuel</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Fuseau horaire</Label>
                  <Select value={timezone} onValueChange={setTimezone} disabled={schedule === "manual"}>
                    <SelectTrigger className="w-full" aria-label="Fuseau horaire">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TIMEZONES.map((tz) => (
                        <SelectItem key={tz.value} value={tz.value}>
                          {tz.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Heure d'envoi</Label>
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
              </div>

              {schedule === "weekly" && (
                <div className="space-y-1.5">
                  <Label>Jour de la semaine</Label>
                  <Select value={weekday} onValueChange={setWeekday}>
                    <SelectTrigger className="w-full sm:w-52" aria-label="Jour d'envoi">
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
            </TabsContent>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Enregistrement…" : "Enregistrer"}
            </Button>
            {configured && (
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Annuler
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => downloadReport.mutate(undefined)}
              disabled={downloadReport.isPending}
              className="sm:ml-auto"
            >
              <Download className="size-4" />
              {downloadReport.isPending ? "Génération…" : "Aperçu PDF"}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function ReportHistorySection({
  items,
  loading,
  onDownload,
  downloading,
}: {
  items: ReportHistoryItem[];
  loading: boolean;
  onDownload: (item: ReportHistoryItem) => void;
  downloading: boolean;
}) {
  return (
    <div className="space-y-2.5 border-t pt-4">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <History className="size-3.5" />
        <span>Historique des rapports</span>
      </div>

      {loading ? (
        <Skeleton className="h-20 w-full" />
      ) : !items.length ? (
        <p className="rounded-lg border border-dashed py-5 text-center text-xs text-muted-foreground">
          Aucun rapport envoyé pour le moment.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[480px] text-xs">
            <thead className="bg-muted/40 text-left text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Période</th>
                <th className="px-3 py-2 font-medium">Destinataire(s)</th>
                <th className="px-3 py-2 font-medium">Statut</th>
                <th className="px-3 py-2 text-right font-medium">PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.slice(0, 8).map((item) => {
                const ok = item.action === "email.report_sent";
                return (
                  <tr key={item.id} className="hover:bg-muted/20">
                    <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                      {format(new Date(item.createdAt), "d MMM HH:mm", { locale: fr })}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {item.periodDays} j · <span className="text-muted-foreground">{item.saas}</span>
                    </td>
                    <td className="max-w-[160px] truncate px-3 py-2" title={item.to}>
                      {item.to || "—"}
                    </td>
                    <td className="px-3 py-2">
                      {ok ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="size-3.5" />
                          Envoyé
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-destructive"
                          title={item.error ?? "Échec d'envoi"}
                        >
                          <AlertCircle className="size-3.5" />
                          Échec
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        aria-label="Télécharger ce rapport"
                        disabled={downloading}
                        onClick={() => onDownload(item)}
                      >
                        <Download className="size-3.5" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
