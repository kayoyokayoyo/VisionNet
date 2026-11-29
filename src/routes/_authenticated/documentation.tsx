import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { CopyField } from "@/components/app/copy-field";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saasListQuery } from "./saas";

export const Route = createFileRoute("/_authenticated/documentation")({
  head: () => ({ meta: [
    { title: "Documentation · VisionNet" },
    { name: "description", content: "Installez le script VisionNet et envoyez des événements signés avec x-site-id et x-timestamp." },
    { property: "og:title", content: "Documentation · VisionNet" },
    { property: "og:description", content: "Guide des liens directs, du suivi des visites et des événements signés, avec prompt d’intégration." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: Page,
});
function Code({ children }: { children: string }) {
  return <pre className="max-w-full overflow-x-auto rounded-md border bg-muted/40 p-3 font-mono text-xs leading-relaxed sm:p-4">{children}</pre>;
}
async function copy(value: string) {
  try { await navigator.clipboard.writeText(value); toast.success("Copié"); } catch { toast.error("Copie impossible : sélectionnez le texte et copiez-le manuellement"); }
}
const EVENTS = [
  ["signup", "Après la création réussie du compte, par email ou OAuth."],
  ["onboarding_step", "À chaque étape franchie, avec step renseigné."],
  ["activation", "À la première action qui marque l’activation du compte."],
  ["subscription_activated", "Après confirmation de l’abonnement par votre service de paiement."],
  ["subscription_cancelled", "Après confirmation de la résiliation."],
] as const;
const ERRORS = [
  ["201", "Événement enregistré. linked indique qu’une attribution a été trouvée, y compris un lien système."],
  ["200 · duplicate: true", "Déjà reçu : même SaaS, type, utilisateur et étape. Ne pas créer une nouvelle inscription."],
  ["401 · missing_credentials", "Il manque x-site-id ou l’ancienne clé x-api-key."],
  ["401 · unknown_site / invalid_api_key", "Identifiant inconnu ou ancienne clé remplacée."],
  ["401 · missing_timestamp", "Le nouveau format exige x-timestamp."],
  ["401 · missing_signature / invalid_signature", "Secret incorrect ou signature calculée sur un autre contenu."],
  ["401 · stale_timestamp", "Horodatage absent, invalide ou décalé de plus de 5 minutes."],
  ["400 · invalid_payload", "JSON invalide, type inconnu ou champ requis manquant."],
  ["413 · payload_too_large", "Corps supérieur à 32 000 caractères."],
  ["429 · rate_limited", "Limite de 120 requêtes par minute et par SaaS atteinte."],
  ["500 · storage_error", "Échec d’enregistrement. Réessayez avec un délai progressif."],
] as const;
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="min-w-0 space-y-4 border-t pt-6"><h2 className="text-lg font-semibold">{title}</h2>{children}</section>;
}
function Page() {
  const [origin, setOrigin] = useState("");
  const [saasId, setSaasId] = useState("");
  const { data: list } = useQuery(saasListQuery);
  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => { if (!saasId && list?.[0]) setSaasId(list[0].id); }, [list, saasId]);
  const saas = list?.find((s) => s.id === saasId);
  const endpoint = `${origin}/api/public/ingest-event`;
  const script = `<script async src="${origin}/tracker.js" data-site-id="${saas?.site_id ?? "VOTRE_SITE_ID"}" data-key="${saas?.public_key ?? "VOTRE_CLE_PUBLIQUE"}"></script>`;
  const node = `// Côté serveur uniquement (Node.js 18+)
import { createHmac } from "node:crypto";

export async function sendVisionNetEvent({ eventType, userId, vnRef, visitorId, step, metadata }) {
  const timestamp = String(Date.now());
  const body = JSON.stringify({
    event_type: eventType,
    external_user_id: String(userId),
    vn_ref: vnRef ?? null,
    visitor_id: visitorId ?? null,
    step: step ?? null,
    metadata: metadata ?? {},
  });
  const signature = createHmac("sha256", process.env.VN_WEBHOOK_SECRET)
    .update(timestamp + "." + body).digest("hex");
  try {
    const res = await fetch("${endpoint}", {
      method: "POST",
      signal: AbortSignal.timeout(5000),
      headers: {
        "content-type": "application/json",
        "x-site-id": process.env.VN_SITE_ID,
        "x-timestamp": timestamp,
        "x-signature": "sha256=" + signature,
      },
      body,
    });
    if (!res.ok) console.error("VisionNet", res.status, await res.text());
    return { status: res.status, ok: res.ok };
  } catch {
    console.error("VisionNet : envoi indisponible");
    return { ok: false };
  }
}
// Après la création du compte : récupérer vn_ref et vn_vid
// depuis les cookies / le formulaire et les conserver sur le profil.
// await sendVisionNetEvent({ eventType: "signup", userId: user.id, vnRef, visitorId });`;
  const python = `import hashlib, hmac, json, os, time, requests

def send_visionnet_event(event_type, user_id, vn_ref=None, visitor_id=None, step=None):
    timestamp = str(int(time.time() * 1000))
    body = json.dumps({"event_type": event_type, "external_user_id": str(user_id),
                       "vn_ref": vn_ref, "visitor_id": visitor_id, "step": step})
    signature = hmac.new(os.environ["VN_WEBHOOK_SECRET"].encode(),
                         (timestamp + "." + body).encode(), hashlib.sha256).hexdigest()
    try:
        response = requests.post("${endpoint}", data=body.encode(), timeout=5, headers={
            "content-type": "application/json",
            "x-site-id": os.environ["VN_SITE_ID"],
            "x-timestamp": timestamp,
            "x-signature": "sha256=" + signature,
        })
        if not response.ok:
            print("VisionNet", response.status_code, response.text)
        return response.status_code
    except requests.RequestException:
        print("VisionNet : envoi indisponible")`;
  const curl = `# VN_SITE_ID et VN_WEBHOOK_SECRET doivent déjà être définis.
TS=$(node -p 'Date.now()')
BODY='{"event_type":"signup","external_user_id":"test_'"$TS"'","metadata":{"vn_test":true}}'
SIG=$(printf '%s' "$TS.$BODY" | openssl dgst -sha256 -hmac "$VN_WEBHOOK_SECRET" | sed 's/^.* //')
curl --max-time 5 -i -X POST "${endpoint}" \\
  -H "content-type: application/json" \\
  -H "x-site-id: $VN_SITE_ID" \\
  -H "x-timestamp: $TS" \\
  -H "x-signature: sha256=$SIG" \\
  --data-binary "$BODY"
# Attendu : HTTP 201, ok:true, duplicate:false`;
  const legacy = `// Compatibilité : conserver les intégrations x-api-key existantes.
const body = JSON.stringify({
  event_type: "signup", external_user_id: String(user.id),
  ref_code: vnRef ?? null, timestamp: Date.now()
});
const signature = createHmac("sha256", process.env.VN_WEBHOOK_SECRET)
  .update(body).digest("hex"); // Signe le corps SEUL dans l’ancien format.
// POST ${endpoint}
// content-type: application/json
// x-api-key: VN_API_KEY (serveur uniquement)
// x-signature: sha256=<signature>
// Pas de x-site-id : sinon le nouveau format est sélectionné.`;
  const prompt = `Connecte mon SaaS${saas ? ` « ${saas.name} » (${saas.url})` : ""} à VisionNet.

1. LIENS DIRECTS ET VISITES
Les liens d’affiliation sont l’URL de mon SaaS avec ?vn_ref=CODE, sans redirection par VisionNet. Les anciens liens /r/CODE restent compatibles.
Installe ce script sur toutes les pages publiques, une seule fois par page :
${script}
Le script enregistre les visites, un identifiant visiteur vn_vid et la première référence vn_ref dans des cookies et en stockage local pendant 30 jours. Ne duplique pas son envoi de visit. Pour une application à navigation interne, vérifie les visites lors des changements de page sans charger le script deux fois.
Les identifiants du script sont publics. Ne place jamais le secret de webhook ni la clé API dans le navigateur.

2. ATTRIBUTION
À la création du compte (email ET OAuth), récupère window.VisionNet?.getRef() et window.VisionNet?.getVisitorId() ou les cookies vn_ref et vn_vid. Transmets-les au serveur et conserve-les sur le profil utilisateur pour les abonnements futurs. N’écrase pas une référence existante par une valeur vide. Si le serveur reçoit le cookie, vn_vid devient visitor_id et vn_ref devient vn_ref dans le JSON.

3. SECRETS DU SERVEUR
VN_SITE_ID=${saas?.site_id ?? "identifiant du site fourni par VisionNet"}
VN_WEBHOOK_SECRET=secret de signature fourni par VisionNet, à ajouter aux secrets du serveur uniquement.
Les clés sont affichées une seule fois dans SaaS connectés. Ne les invente pas, ne les journalise pas et ne les stocke pas dans le dépôt. Ne régénère pas des clés existantes sans autorisation.

4. ENVOI SIGNÉ
POST ${endpoint}
En-têtes : content-type: application/json, x-site-id: VN_SITE_ID, x-timestamp: String(Date.now()), x-signature: sha256=<HMAC hex minuscule>.
Sérialise une seule fois le JSON. Signe la chaîne exacte timestamp + "." + corps avec HMAC-SHA256 et VN_WEBHOOK_SECRET, puis envoie ce même corps avec le même x-timestamp. Écart d’horloge maximum : 5 minutes.
JSON : event_type (signup, onboarding_step, activation, subscription_activated ou subscription_cancelled), external_user_id (texte non vide, 200 caractères max, même id pour tous les événements), vn_ref (ou ancien ref_code), visitor_id (100 caractères max), step (100 caractères max, requis par notre intégration pour distinguer les étapes), metadata (objet).
Le timestamp du JSON n’est pas requis dans le nouveau format ; x-timestamp fait foi. Corps maximum : 32 000 caractères. Limite : 120 requêtes/minute/SaaS. Délai réseau : 5 secondes.
Ne bloque jamais une inscription ou un paiement si VisionNet est indisponible. Journalise le statut et l’erreur sans secrets ; réessaie avec un délai progressif sur 429 et erreurs temporaires.

5. POINTS D’ENVOI
signup après création réussie du compte, email et OAuth ; onboarding_step après chaque étape (step unique) ; activation à la première action significative ; subscription_activated et subscription_cancelled après vérification des webhooks de paiement, avec le même external_user_id et l’attribution sauvegardée.
Préfère ces événements serveur signés. Ne double pas signup/activation avec le suivi navigateur. window.VisionNet.track("signup" ou "activation", {external_user_id: ...}) est une option de suivi public, pas une preuve de paiement.

6. COMPATIBILITÉ
Si mon SaaS utilise déjà x-api-key, garde-le fonctionnel : signer le corps JSON seul, inclure timestamp: Date.now() dans le JSON et envoyer x-api-key + x-signature, sans x-site-id. N’applique jamais la signature du nouveau format à l’ancien.

7. TESTS
Crée un test serveur accessible uniquement à l’administrateur qui envoie signup avec external_user_id="test_"+Date.now() et metadata:{vn_test:true}. Attendu : HTTP 201 avec ok:true ; 200 duplicate:true est normal pour un événement déjà reçu (SaaS + type + utilisateur + step).
Teste ensuite une vraie visite via un lien direct, puis une inscription sur le SaaS et vérifie son attribution dans VisionNet. Dans SaaS connectés > Connexion : Re-vérifier contrôle le script ; Envoyer un événement test valide la réception signée mais ne prouve pas que le serveur externe du SaaS est intégré. Vérifie la dernière erreur et les dates de visite/événement.
Explique précisément les changements et ce qui reste à configurer, sans prétendre avoir testé ce qui ne l’a pas été.`;
  return <>
    <PageHeader title="Documentation" actions={<Button className="h-auto whitespace-normal py-2" onClick={() => copy(prompt)}><Copy className="size-4" />Copier le prompt d’intégration</Button>} />
    <div className="max-w-4xl min-w-0 space-y-8 text-sm leading-relaxed">
      <div className="max-w-sm"><Select value={saasId} onValueChange={setSaasId}><SelectTrigger aria-label="SaaS pour la documentation"><SelectValue placeholder="Choisir un SaaS" /></SelectTrigger><SelectContent>{list?.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div>
      <Section title="1. Liens directs et attribution"><p>Créez votre SaaS dans <Link to="/saas" className="text-primary underline">SaaS connectés</Link>, puis vos liens dans <Link to="/affiliation" className="text-primary underline">Affiliation</Link>. Les nouveaux liens pointent directement vers votre site avec <code>?vn_ref=CODE</code>. Les anciens liens avec redirection restent actifs ; « Créer la version directe » ajoute un nouveau lien sans effacer leur historique.</p><p className="text-muted-foreground">Les liens système « Inconnu » et « Lien invalide » regroupent les événements sans attribution identifiable ou avec un code incorrect. Ils ne sont pas destinés au partage.</p></Section>
      <Section title="2. Installer le script de suivi"><CopyField label="Script à placer dans le <head> du SaaS" value={script} /><p>Le script envoie les visites et conserve la première référence <code>vn_ref</code> et l’identifiant <code>vn_vid</code> pendant 30 jours. À l’inscription, transmettez-les au serveur et conservez-les sur le compte, y compris après une connexion Google ou une autre redirection OAuth.</p><Code>{`// Au moment de l’inscription, côté navigateur :\nconst vnRef = window.VisionNet?.getRef() ?? null;\nconst visitorId = window.VisionNet?.getVisitorId() ?? null;\n// Les transmettre au serveur avec les données d’inscription.`}</Code><p className="text-muted-foreground">Seuls l’identifiant du site et la clé publique du script vont dans le navigateur. Le secret de webhook et l’ancienne clé API restent exclusivement sur votre serveur.</p></Section>
      <Section title="3. Envoyer les événements signés"><CopyField label="Adresse de réception" value={endpoint} /><p>Nouveau format : <code>x-site-id</code>, <code>x-timestamp</code> et <code>x-signature</code>. La signature est le HMAC-SHA256 de <code>timestamp + "." + corps JSON</code>. L’horodatage doit être à moins de 5 minutes de l’heure actuelle.</p><Tabs defaultValue="node" className="min-w-0"><TabsList className="grid h-auto w-full grid-cols-2 sm:grid-cols-4"><TabsTrigger value="node">Node.js</TabsTrigger><TabsTrigger value="python">Python</TabsTrigger><TabsTrigger value="curl">Test cURL</TabsTrigger><TabsTrigger value="legacy">Ancien format</TabsTrigger></TabsList>{[["node", node], ["python", python], ["curl", curl], ["legacy", legacy]].map(([id, code]) => id && code ? <TabsContent key={id} value={id} className="min-w-0 space-y-2"><div className="flex justify-end"><Button variant="outline" size="sm" onClick={() => copy(code)}><Copy className="size-4" />Copier</Button></div><Code>{code}</Code></TabsContent> : null)}</Tabs><p className="text-muted-foreground">Sérialisez le JSON une seule fois. Signez et envoyez exactement la même chaîne. L’ancien format x-api-key reste accepté et signe le corps seul, avec timestamp dans le JSON ; ne mélangez pas les deux formats.</p></Section>
      <Section title="4. Événements et limites"><div className="divide-y">{EVENTS.map(([event, detail]) => <div key={event} className="grid gap-1 py-3 sm:grid-cols-[220px_minmax(0,1fr)]"><code className="break-all text-xs font-medium">{event}</code><p className="text-muted-foreground">{detail}</p></div>)}</div><p><code>external_user_id</code> est obligatoire (200 caractères max) et identique pour tous les événements d’un utilisateur. <code>visitor_id</code> et <code>step</code> : 100 caractères max. <code>vn_ref</code> ou <code>ref_code</code> sont optionnels ; <code>metadata</code> est un objet JSON. Le nouveau format n’exige pas de timestamp dans le corps.</p><p className="text-muted-foreground">Maximum : 32 000 caractères et 120 requêtes/minute/SaaS. Prévoyez un délai réseau de 5 secondes et des reprises progressives sans bloquer l’action de l’utilisateur. Privilégiez le serveur signé pour les conversions ; ne doublez pas les événements avec le suivi public navigateur.</p></Section>
      <Section title="5. Vérifier la connexion"><ol className="list-decimal space-y-2 pl-5"><li>Dans SaaS connectés, ouvrez « Connexion », puis « Re-vérifier » pour contrôler l’installation du script.</li><li>« Envoyer un événement test » vérifie la réception signée depuis VisionNet. Il ne remplace pas un test envoyé par le serveur de votre SaaS.</li><li>Ouvrez un lien direct en navigation privée et effectuez une inscription réelle sur le SaaS. Vérifiez ensuite les visites, les événements et le canal dans Évolution.</li><li>Consultez la dernière erreur et les dates de réception dans la checklist.</li></ol></Section>
      <Section title="Réponses et erreurs"><div className="divide-y">{ERRORS.map(([status, detail]) => <div key={status} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)]"><code className="break-words text-xs">{status}</code><p className="text-muted-foreground">{detail}</p></div>)}</div></Section>
      <Section title="Prompt d’intégration"><Button className="h-auto whitespace-normal py-2" onClick={() => copy(prompt)}><Copy className="size-4" />Copier le prompt d’intégration</Button><Code>{prompt}</Code></Section>
    </div>
  </>;
}
