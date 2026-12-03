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
  head: () => ({
    meta: [
      { title: "Documentation · VisionNet" },
      { name: "description", content: "Intégration du script de tracking VisionNet et des événements serveurs signés HMAC-SHA256." },
      { property: "og:title", content: "Documentation · VisionNet" },
      { property: "og:description", content: "Guide complet d'intégration des liens directs, du suivi des visites et des webhooks signés." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Code({ children }: { children: string }) {
  return <pre className="max-w-full overflow-x-auto rounded-md border bg-muted/40 p-3 font-mono text-xs leading-relaxed sm:p-4">{children}</pre>;
}

async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success("Copié");
  } catch {
    toast.error("Copie impossible : sélectionnez le texte et copiez-le manuellement");
  }
}

const EVENTS = [
  ["signup", "Après la création réussie d'un compte utilisateur (par email, mot de passe ou OAuth)."],
  ["onboarding_step", "À chaque étape clé franchie dans l'application, avec le champ 'step' renseigné."],
  ["activation", "Lors de la première action de valeur qui marque l'activation réelle du compte."],
  ["subscription_activated", "Après confirmation du paiement par Stripe, PayPal ou votre passerelle de facturation."],
  ["subscription_cancelled", "Après confirmation de la résiliation de l'abonnement."],
] as const;

const ERRORS = [
  ["201 · ok: true", "Événement enregistré avec succès. 'linked: true' indique qu'une attribution (lien direct ou système) a été trouvée."],
  ["200 · duplicate: true", "Événement déjà reçu pour ce SaaS, cet utilisateur et cette étape. Ignoré pour éviter les doublons."],
  ["400 · invalid_payload", "JSON invalide, type d'événement inconnu ou 'external_user_id' manquant."],
  ["401 · missing_credentials", "En-tête 'x-site-id' absent."],
  ["401 · unknown_site", "Identifiant 'x-site-id' inconnu dans VisionNet."],
  ["401 · missing_timestamp", "En-tête 'x-timestamp' manquant."],
  ["401 · missing_signature", "En-tête 'x-signature' manquant."],
  ["401 · invalid_signature", "Signature HMAC incorrecte : secret invalide ou corps JSON altéré après signature."],
  ["401 · stale_timestamp", "Horodatage décalé de plus de 5 minutes par rapport à l'heure du serveur."],
  ["413 · payload_too_large", "Corps de la requête supérieur à 32 000 caractères."],
  ["429 · rate_limited", "Limite de 120 requêtes par minute et par SaaS atteinte."],
  ["500 · storage_error", "Erreur temporaire de base de données. Prévoyez une nouvelle tentative progressive."],
] as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-4 border-t pt-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Page() {
  const [origin, setOrigin] = useState("");
  const [saasId, setSaasId] = useState("");
  const { data: list } = useQuery(saasListQuery);

  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => {
    if (!saasId && list?.[0]) setSaasId(list[0].id);
  }, [list, saasId]);

  const saas = list?.find((s) => s.id === saasId);
  const endpoint = `${origin}/api/public/ingest-event`;
  const script = `<script async src="${origin}/tracker.js" data-site-id="${saas?.site_id ?? "VOTRE_SITE_ID"}" data-key="${saas?.public_key ?? "VOTRE_CLE_PUBLIQUE"}"></script>`;

  const node = `// Node.js (18+) - Côté serveur uniquement
import { createHmac } from "node:crypto";

export async function sendVisionNetEvent({ eventType, userId, vnRef, visitorId, step, metadata }) {
  const timestamp = String(Date.now());
  const payload = {
    event_type: eventType,
    external_user_id: String(userId),
    vn_ref: vnRef || null,
    visitor_id: visitorId || null,
    step: step || null,
    metadata: metadata || {},
  };

  const body = JSON.stringify(payload);
  const signature = createHmac("sha256", process.env.VN_WEBHOOK_SECRET)
    .update(timestamp + "." + body)
    .digest("hex");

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

    if (!res.ok) {
      console.error("VisionNet Erreur:", res.status, await res.text());
    }
    return { ok: res.ok, status: res.status };
  } catch (err) {
    console.error("VisionNet indisponible:", err.message);
    return { ok: false };
  }
}

// Exemple lors de l'inscription :
// await sendVisionNetEvent({
//   eventType: "signup",
//   userId: user.id,
//   vnRef: req.cookies["vn_ref"],
//   visitorId: req.cookies["vn_vid"]
// });`;

  const python = `# Python (3.9+) - Côté serveur uniquement
import hashlib, hmac, json, os, time, requests

def send_visionnet_event(event_type, user_id, vn_ref=None, visitor_id=None, step=None, metadata=None):
    timestamp = str(int(time.time() * 1000))
    payload = {
        "event_type": event_type,
        "external_user_id": str(user_id),
        "vn_ref": vn_ref,
        "visitor_id": visitor_id,
        "step": step,
        "metadata": metadata or {}
    }
    body = json.dumps(payload, separators=(',', ':'))
    signature = hmac.new(
        os.environ["VN_WEBHOOK_SECRET"].encode("utf-8"),
        f"{timestamp}.{body}".encode("utf-8"),
        hashlib.sha256
    ).hexdigest()

    try:
        response = requests.post(
            "${endpoint}",
            data=body,
            timeout=5,
            headers={
                "content-type": "application/json",
                "x-site-id": os.environ["VN_SITE_ID"],
                "x-timestamp": timestamp,
                "x-signature": f"sha256={signature}",
            }
        )
        if not response.ok:
            print("VisionNet Erreur:", response.status_code, response.text)
        return response.status_code
    except requests.RequestException as e:
        print("VisionNet indisponible:", e)
        return None`;

  const curl = `# Test cURL d'un webhook signé
# Assurez-vous d'avoir défini VN_SITE_ID et VN_WEBHOOK_SECRET dans votre terminal
TS=$(node -p 'Date.now()')
BODY='{"event_type":"signup","external_user_id":"test_'"$TS"'","metadata":{"test":true}}'
SIG=$(printf '%s' "$TS.$BODY" | openssl dgst -sha256 -hmac "$VN_WEBHOOK_SECRET" | sed 's/^.* //')

curl -i -X POST "${endpoint}" \\
  -H "content-type: application/json" \\
  -H "x-site-id: $VN_SITE_ID" \\
  -H "x-timestamp: $TS" \\
  -H "x-signature: sha256=$SIG" \\
  --data-binary "$BODY"

# Résultat attendu : HTTP 201 {"ok":true,"duplicate":false,"linked":...}`;

  const prompt = `Connecte mon SaaS${saas ? ` « ${saas.name} » (${saas.url})` : ""} à VisionNet.

1. LIENS DIRECTS ET TRACKING DES VISITES
Les liens d'affiliation redirigent directement vers mon SaaS avec le paramètre ?vn_ref=CODE (ex: ${saas?.url ?? "https://mon-saas.com"}?vn_ref=CODE).
Installe ce script de tracking sur toutes les pages publiques de mon SaaS (dans le <head>) :
${script}

Le script VisionNet enregistre automatiquement les visites, l'identifiant visiteur unique 'vn_vid' et la première référence 'vn_ref' dans les cookies et le LocalStorage pendant 30 jours.
Les identifiants data-site-id et data-key sont publics. Ne placez jamais le secret de webhook dans le frontend.

2. ATTRIBUTION LORS DE L'INSCRIPTION
Lors de l'inscription (email classique ou OAuth / Google) :
- Récupérez 'vn_ref' et 'vn_vid' côté frontend via window.VisionNet?.getRef() et window.VisionNet?.getVisitorId(), ou directement depuis les cookies HTTP 'vn_ref' et 'vn_vid'.
- Sauvegardez ces valeurs sur le profil de l'utilisateur dans votre base de données pour les associer à ses futurs abonnements.

3. CONFIGURATION DES SECRETS SERVEUR
Ajoutez ces variables d'environnement sur le serveur de mon SaaS :
VN_SITE_ID=${saas?.site_id ?? "identifiant fourni par VisionNet"}
VN_WEBHOOK_SECRET=secret_fourni_par_visionnet

4. ENVOI DES ÉVÉNEMENTS SERVEURS SIGNÉS
Adresse d'envoi : POST ${endpoint}
En-têtes requis :
- content-type: application/json
- x-site-id: VN_SITE_ID
- x-timestamp: String(Date.now())
- x-signature: sha256=<HMAC-SHA256 en hexadécimal minuscule>

Règle de signature HMAC :
Concaténez la chaîne : timestamp + "." + corps_json_brut
Signez-la avec votre clé VN_WEBHOOK_SECRET via HMAC-SHA256.

Structure JSON du corps de la requête :
{
  "event_type": "signup" | "onboarding_step" | "activation" | "subscription_activated" | "subscription_cancelled",
  "external_user_id": "ID_UNIQUE_UTILISATEUR",
  "vn_ref": "code_ref_ou_null",
  "visitor_id": "vid_ou_null",
  "step": "nom_etape_si_onboarding",
  "metadata": { "name": "Nom utilisateur (optionnel)" }
}

5. ÉVÉNEMENTS CLÉS À TRANSMETTRE
- 'signup' : Immédiatement après la création réussie du compte (ajoutez metadata: { name } pour afficher le nom dans VisionNet et Telegram).
- 'onboarding_step' : À chaque étape complétée (ex: step: "profile_setup").
- 'activation' : Dès la première action concrète d'utilisation du produit.
- 'subscription_activated' : Dans votre webhook de paiement Stripe / PayPal dès validation d'un abonnement.
- 'subscription_cancelled' : Dès résiliation d'un abonnement.

6. ROBUSTESSE
- Exécutez l'envoi de manière asynchrone sans bloquer l'expérience de l'utilisateur (timeout de 5 secondes).
- En cas de réponse 429 ou erreur temporaire, prévoyez une file d'attente avec un réessai progressif.`;

  return (
    <>
      <PageHeader
        title="Documentation"
        actions={
          <Button className="h-auto whitespace-normal py-2" onClick={() => copy(prompt)}>
            <Copy className="size-4" />
            Copier le prompt d'intégration
          </Button>
        }
      />
      <div className="max-w-4xl min-w-0 space-y-8 text-sm leading-relaxed">
        <div className="max-w-sm">
          <Select value={saasId} onValueChange={setSaasId}>
            <SelectTrigger aria-label="SaaS pour la documentation">
              <SelectValue placeholder="Choisir un SaaS" />
            </SelectTrigger>
            <SelectContent>
              {list?.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Section title="1. Clés et variables d'intégration">
          <p>
            Lors de la création (ou régénération des clés) d'un SaaS dans VisionNet, exactement <strong>4 paramètres</strong> sont utilisés :
          </p>
          <div className="divide-y">
            {[
              ["VN_COLLECTOR_URL", "Adresse du serveur VisionNet (endpoint de collecte et d'API)."],
              ["VN_SITE_ID", "Identifiant unique du SaaS. Utilisé côté navigateur (data-site-id) et côté serveur (en-tête x-site-id)."],
              ["VN_PUBLIC_KEY", "Clé publique du script tracker.js (attribut data-key) pour authentifier les visites navigateur."],
              ["VN_WEBHOOK_SECRET", "Clé secrète serveur (whsec_...) pour signer vos requêtes HMAC-SHA256 (en-tête x-signature). Ne jamais exposer côté client."],
            ].map(([name, desc]) => (
              <div key={name} className="grid gap-1 py-2.5 sm:grid-cols-[200px_minmax(0,1fr)]">
                <code className="break-all text-xs font-medium">{name}</code>
                <p className="text-muted-foreground">{desc}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section title="2. Liens directs, visites et attribution">
          <p>
            VisionNet utilise des <strong>liens d'affiliation directs</strong> vers votre SaaS avec le paramètre <code>?vn_ref=CODE</code> (générés dans l'onglet Affiliation).
          </p>
          <p className="text-muted-foreground">
            Les visites et conversions sans paramètre <code>?vn_ref</code> sont regroupées sous le <strong>Lien système (Visite directe / Organique)</strong>. Lorsqu'un utilisateur clique sur un lien <code>?vn_ref=CODE</code>, la référence est enregistrée immédiatement (1 visite comptée par visiteur, par lien et par heure) et conservée 30 jours pour attribuer son inscription, son activation et sa conversion payante.
          </p>
        </Section>

        <Section title="3. Installer le script de suivi">
          <CopyField label="Script à placer dans le <head> de votre SaaS" value={script} />
          <p>
            Ce script charge le tracker VisionNet de manière asynchrone et légère (&lt; 2 Ko). Il enregistre automatiquement la visite et stocke <code>vn_ref</code> et <code>vn_vid</code> dans un cookie et le LocalStorage pendant 30 jours.
          </p>
          <Code>{`// Récupération frontend au moment de l'inscription :
const vnRef = window.VisionNet?.getRef() ?? null;
const visitorId = window.VisionNet?.getVisitorId() ?? null;

// Transmettez ces valeurs à votre backend avec le formulaire d'inscription.`}</Code>
        </Section>

        <Section title="4. Envoyer les événements signés">
          <CopyField label="Adresse de réception des webhooks" value={endpoint} />
          <p>
            Chaque événement serveur doit inclure les en-têtes obligatoires <code>x-site-id</code>, <code>x-timestamp</code> (ms ou secondes, tolérance ±5 min) et <code>x-signature</code> (<code>sha256=</code> + HMAC-SHA256 hex de <code>timestamp + "." + corps_json</code>).
          </p>
          <div className="divide-y rounded-md border px-3">
            {[
              ["event_type (obligatoire)", "signup | onboarding_step | activation | subscription_activated | subscription_cancelled"],
              ["external_user_id (obligatoire)", "Identifiant unique de l'utilisateur dans votre SaaS (chaîne non vide)."],
              ["vn_ref (recommandé)", "Code affilié récupéré via window.VisionNet?.getRef() ou cookie vn_ref."],
              ["visitor_id (recommandé)", "Identifiant visiteur via window.VisionNet?.getVisitorId() ou cookie vn_vid."],
              ["step (si onboarding_step)", "Nom de l'étape d'onboarding complétée (ex: \"profile_setup\")."],
              ["metadata (optionnel)", "Objet JSON libre ; metadata.name affiche le nom dans Évolution, Événements, PWA et Telegram."],
            ].map(([field, desc]) => (
              <div key={field} className="grid gap-1 py-2 text-xs sm:grid-cols-[220px_minmax(0,1fr)]">
                <code className="font-medium">{field}</code>
                <span className="text-muted-foreground">{desc}</span>
              </div>
            ))}
          </div>
          <Tabs defaultValue="node" className="min-w-0">
            <TabsList className="grid h-auto w-full grid-cols-3">
              <TabsTrigger value="node">Node.js</TabsTrigger>
              <TabsTrigger value="python">Python</TabsTrigger>
              <TabsTrigger value="curl">cURL</TabsTrigger>
            </TabsList>
            {([
              ["node", node],
              ["python", python],
              ["curl", curl],
            ] as const).map(([id, code]) => (
              <TabsContent key={id} value={id} className="min-w-0 space-y-2">
                <div className="flex justify-end">
                  <Button variant="outline" size="sm" onClick={() => copy(code)}>
                    <Copy className="size-4" />
                    Copier
                  </Button>
                </div>
                <Code>{code}</Code>
              </TabsContent>
            ))}
          </Tabs>
        </Section>

        <Section title="5. Événements, activations et conversions">
          <div className="divide-y">
            {EVENTS.map(([event, detail]) => (
              <div key={event} className="grid gap-1 py-3 sm:grid-cols-[220px_minmax(0,1fr)]">
                <code className="break-all text-xs font-medium">{event}</code>
                <p className="text-muted-foreground">{detail}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Règles : un utilisateur ayant reçu <code>activation</code> est considéré actif (offre gratuite) et n'est plus compté comme bloqué. Le taux de conversion payante correspond à <code>subscription_activated / visites</code> (plafonné à 100 %).
          </p>
          <p className="text-xs text-muted-foreground">
            Astuce : vous pouvez inclure <code className="font-mono">metadata: &#123; name: "Nom" &#125;</code> (notamment sur <code className="font-mono">signup</code>) pour afficher le nom de l'utilisateur à la place de son ID dans <strong>Évolution</strong>, <strong>Événements</strong> et les alertes <strong>Telegram</strong>.
          </p>
        </Section>

        <Section title="6. Réponses HTTP et codes d'erreur">
          <div className="divide-y">
            {ERRORS.map(([status, detail]) => (
              <div key={status} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
                <code className="break-words text-xs">{status}</code>
                <p className="text-muted-foreground">{detail}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section title="7. Prompt d'intégration pour développeur / IA">
          <p className="text-muted-foreground">
            Copiez ce prompt complet pour le donner à votre développeur ou le coller dans une IA (ChatGPT, Claude, Cursor) afin d'intégrer VisionNet à votre SaaS en quelques minutes.
          </p>
          <Button className="h-auto whitespace-normal py-2" onClick={() => copy(prompt)}>
            <Copy className="size-4" />
            Copier le prompt d'intégration
          </Button>
          <Code>{prompt}</Code>
        </Section>
      </div>
    </>
  );
}
