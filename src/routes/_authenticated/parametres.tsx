import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Eye, EyeOff, Loader2, LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-auth";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { ErrorState } from "@/components/app/error-state";
import { ListRowsSkeleton } from "@/components/app/loading-skeletons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/parametres")({
  head: () => ({
    meta: [
      { title: "Paramètres · VisionNet" },
      { name: "description", content: "Paramètres du compte VisionNet." },
      { property: "og:title", content: "Paramètres · VisionNet" },
      { property: "og:description", content: "Paramètres du compte VisionNet." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

const ACTIONS: Record<string, string> = {
  "saas.create": "SaaS créé",
  "saas.delete": "SaaS supprimé",
  "saas.regenerate_keys": "Clés régénérées",
  "profile.update": "Profil modifié",
  "password.change": "Mot de passe modifié",
};

function Page() {
  const { user } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState<"" | "name" | "pw">("");

  const profile = useQuery({
    queryKey: ["profile", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("display_name, email, created_at").eq("id", user!.id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const logs = useQuery({
    queryKey: ["audit_logs"],
    queryFn: async () => {
      const { data, error } = await supabase.from("audit_logs").select("id, action, created_at").order("created_at", { ascending: false }).limit(20);
      if (error) throw error;
      return data;
    },
  });
  useEffect(() => { setName(profile.data?.display_name ?? ""); }, [profile.data]);

  const log = (action: string) => supabase.from("audit_logs").insert({ user_id: user!.id, action, details: {} });

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = name.trim().slice(0, 80);
    if (!user) return;
    setBusy("name");
    const { error } = await supabase.from("profiles").update({ display_name: v || null }).eq("id", user.id);
    setBusy("");
    if (error) { toast.error(error.message || "Enregistrement impossible"); return; }
    await log("profile.update");
    toast.success("Profil enregistré");
    qc.invalidateQueries({ queryKey: ["profile"] });
    qc.invalidateQueries({ queryKey: ["audit_logs"] });
  };

  const nameUnchanged = (profile.data?.display_name ?? "") === name.trim();

  const savePw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) { toast.error("8 caractères minimum"); return; }
    if (pw !== pw2) { toast.error("Les mots de passe ne correspondent pas"); return; }
    setBusy("pw");
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy("");
    if (error) { toast.error(error.message.includes("weak") || error.message.includes("pwned") ? "Mot de passe trop faible ou compromis" : "Modification impossible"); return; }
    await log("password.change");
    setPw(""); setPw2("");
    toast.success("Mot de passe modifié");
    qc.invalidateQueries({ queryKey: ["audit_logs"] });
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate({ to: "/login" });
  };

  return (
    <>
      <PageHeader title="Paramètres" />
      <div className="grid max-w-3xl gap-6">
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>Profil</CardTitle>
              <CardDescription className="mt-1">{user?.email}</CardDescription>
            </div>
            <StatusBadge tone="primary" dot={false}>Admin</StatusBadge>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveName} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div className="space-y-1.5">
                <Label htmlFor="display_name">Nom affiché</Label>
                <Input id="display_name" value={name} maxLength={80} placeholder="Votre nom" onChange={(e) => setName(e.target.value)} />
              </div>
              <Button type="submit" disabled={busy === "name" || nameUnchanged}>
                {busy === "name" ? <Loader2 className="size-4 animate-spin" /> : null}
                Enregistrer
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Mot de passe</CardTitle>
            <CardDescription>8 caractères minimum.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={savePw} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pw">Nouveau mot de passe</Label>
                <div className="relative">
                  <Input id="pw" type={showPw ? "text" : "password"} autoComplete="new-password" className="pr-9" value={pw} onChange={(e) => setPw(e.target.value)} />
                  <Button type="button" variant="ghost" size="icon" className="absolute top-0 right-0 h-full px-2.5" aria-label={showPw ? "Masquer" : "Afficher"} onClick={() => setShowPw((v) => !v)}>
                    {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </Button>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pw2">Confirmer</Label>
                <Input id="pw2" type={showPw ? "text" : "password"} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={busy === "pw" || !pw || !pw2}>
                  {busy === "pw" ? <Loader2 className="size-4 animate-spin" /> : null}
                  Changer le mot de passe
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Apparence et session</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-sm">Thème clair / sombre <ThemeToggle /></div>
            <Button variant="outline" className="ml-auto" onClick={signOut}>
              <LogOut className="size-4" />
              Se déconnecter
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Journal d'activité</CardTitle><CardDescription>Les 20 dernières actions.</CardDescription></CardHeader>
          <CardContent>
            {logs.isLoading ? (
              <ListRowsSkeleton count={4} />
            ) : logs.isError ? (
              <ErrorState
                title="Impossible de charger le journal"
                onRetry={() => logs.refetch()}
              />
            ) : !logs.data?.length ? (
              <p className="text-sm text-muted-foreground">Aucune activité pour l'instant.</p>
            ) : (
              <ul className="animate-fade-in divide-y rounded-md border text-sm">
                {logs.data.map((l) => (
                  <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 p-3">
                    <span className="min-w-0 truncate">{ACTIONS[l.action] ?? l.action}</span>
                    <span className="shrink-0 text-muted-foreground">{new Date(l.created_at).toLocaleString("fr-FR")}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
