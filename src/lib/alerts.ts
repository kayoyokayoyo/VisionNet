// Client-safe alert definitions shared by /integrations and the server notifier.
export const ALERT_TYPES = [
  { value: "signup", label: "Inscription" },
  { value: "activation", label: "Activation" },
  { value: "subscription", label: "Abonnement" },
  { value: "cancellation", label: "Annulation" },
  { value: "blocked", label: "Blocage" },
] as const;
export type AlertType = (typeof ALERT_TYPES)[number]["value"];

/**
 * Maps an ingested event to the alert it triggers.
 * Activation = the user's first onboarding step. Blocage = onboarding_step with metadata.blocked === true.
 */
export function alertTypeFor(
  eventType: string,
  opts: { firstOnboardingStep?: boolean; metadata?: Record<string, unknown> } = {},
): AlertType | null {
  switch (eventType) {
    case "signup": return "signup";
    case "activation": return "activation";
    case "subscription_activated": return "subscription";
    case "subscription_cancelled": return "cancellation";
    case "onboarding_step":
      if (opts.metadata?.["blocked"] === true) return "blocked";
      return opts.firstOnboardingStep ? "activation" : null;
    default: return null;
  }
}

/** A missing rule counts as enabled, so alerts work right after linking the bot. */
export function isAlertEnabled(rules: { saas_id: string | null; event_type: string; enabled: boolean }[], saasId: string, type: AlertType) {
  const r = rules.find((x) => x.saas_id === saasId && x.event_type === type);
  return r ? r.enabled : true;
}

const ALERT_HEADERS: Record<AlertType, { emoji: string; title: string }> = {
  signup: { emoji: "🆕", title: "Nouvelle inscription" },
  activation: { emoji: "🚀", title: "Onboarding terminé · Offre gratuite" },
  subscription: { emoji: "💳", title: "Nouvel abonnement payant" },
  cancellation: { emoji: "⚠️", title: "Abonnement annulé" },
  blocked: { emoji: "🛑", title: "Blocage détecté" },
};

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function shortUser(userId?: string | null) {
  if (!userId) return null;
  return userId.length > 28 ? `${userId.slice(0, 24)}…` : userId;
}

export function formatAlert(p: {
  saas: string;
  type: AlertType;
  channel?: string | null;
  step?: string | null;
  userId?: string | null;
  at: Date;
}) {
  const meta = ALERT_HEADERS[p.type];
  const time = p.at.toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    dateStyle: "short",
    timeStyle: "short",
  });
  const lines = [
    `${meta.emoji} <b>${meta.title}</b>`,
    ``,
    `<b>SaaS :</b> ${escapeHtml(p.saas)}`,
  ];
  const uid = shortUser(p.userId);
  if (uid) lines.push(`<b>Utilisateur :</b> <code>${escapeHtml(uid)}</code>`);
  if (p.step) lines.push(`<b>Étape :</b> ${escapeHtml(p.step)}`);
  lines.push(`<b>Canal :</b> ${escapeHtml(p.channel ?? "Direct")}`);
  lines.push(`<b>Heure :</b> ${escapeHtml(time)}`);
  return lines.join("\n");
}
