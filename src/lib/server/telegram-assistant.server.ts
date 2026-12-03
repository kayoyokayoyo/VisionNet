import {
  blockingBreakdown,
  channelStats,
  kpis,
  userJourneys,
  type ClickRow,
  type EventRow,
  type LinkMeta,
} from "@/lib/analytics";
import { channelLabel, conversionRate } from "@/lib/channels";
import { loadEmailIntegration } from "./email.server";
import { generateAnalyticalReport, type AiProvider } from "./report-generator";

type Db = any;

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function parseIsoOrFrDate(token: string): Date | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(token);
  if (iso) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const fr = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(token);
  if (fr) {
    const d = new Date(Number(fr[3]), Number(fr[2]) - 1, Number(fr[1]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function parseDateInterval(input: string): { from: Date; to: Date; label: string } {
  const lower = input.toLowerCase();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  // Explicit dates: YYYY-MM-DD or DD/MM/YYYY
  const tokens = input.match(/\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}/g) ?? [];
  if (tokens.length >= 2) {
    const d1 = parseIsoOrFrDate(tokens[0]!);
    const d2 = parseIsoOrFrDate(tokens[1]!);
    if (d1 && d2) {
      const from = d1 <= d2 ? d1 : d2;
      const to = d1 <= d2 ? d2 : d1;
      from.setHours(0, 0, 0, 0);
      to.setHours(23, 59, 59, 999);
      return {
        from,
        to,
        label: `du ${from.toLocaleDateString("fr-FR")} au ${to.toLocaleDateString("fr-FR")}`,
      };
    }
  } else if (tokens.length === 1) {
    const d1 = parseIsoOrFrDate(tokens[0]!);
    if (d1) {
      const from = new Date(d1);
      from.setHours(0, 0, 0, 0);
      const to = new Date(d1);
      to.setHours(23, 59, 59, 999);
      return { from, to, label: `le ${from.toLocaleDateString("fr-FR")}` };
    }
  }

  if (/\bhier\b|\byesterday\b/.test(lower)) {
    const from = new Date(startOfToday.getTime() - 86400_000);
    const to = new Date(endOfToday.getTime() - 86400_000);
    return { from, to, label: `hier (${from.toLocaleDateString("fr-FR")})` };
  }
  if (/aujourd|today/.test(lower)) {
    return { from: startOfToday, to: endOfToday, label: `aujourd'hui (${startOfToday.toLocaleDateString("fr-FR")})` };
  }
  const daysMatch = /(\d{1,3})\s*(j|jour|jours|d|day|days)\b/.exec(lower);
  if (daysMatch) {
    const days = Math.max(1, Math.min(365, Number(daysMatch[1])));
    const from = new Date(startOfToday.getTime() - (days - 1) * 86400_000);
    return { from, to: endOfToday, label: `${days} derniers jours` };
  }
  if (/mois|30/.test(lower)) {
    const from = new Date(startOfToday.getTime() - 29 * 86400_000);
    return { from, to: endOfToday, label: "30 derniers jours" };
  }

  const from = new Date(startOfToday.getTime() - 6 * 86400_000);
  return { from, to: endOfToday, label: "7 derniers jours" };
}

export async function buildStatsSnapshot(db: Db, from: Date, to: Date) {
  const f = from.toISOString();
  const t = to.toISOString();

  const [saasRes, linksRes, clicksRes, eventsRes] = await Promise.all([
    db.from("saas").select("id, name, url").order("name"),
    db.from("tracking_links").select("id, saas_id, code, channel, name, system_kind"),
    db.from("visits_unified").select("link_id, saas_id, created_at").gte("created_at", f).lte("created_at", t),
    db
      .from("events")
      .select("saas_id, link_id, ref_code, event_type, external_user_id, step, metadata, created_at")
      .neq("event_type", "visit")
      .gte("created_at", f)
      .lte("created_at", t)
      .order("created_at"),
  ]);

  const saasList = (saasRes.data ?? []) as { id: string; name: string; url: string }[];
  const links = (linksRes.data ?? []) as LinkMeta[];
  const clicks = (clicksRes.data ?? []) as ClickRow[];
  const events = ((eventsRes.data ?? []) as EventRow[]).filter((e) => {
    const m = e.metadata as Record<string, unknown> | null | undefined;
    return !m?.["vn_test"] && !m?.["sandbox_test"];
  });

  const globalKpis = kpis(clicks, events);
  const channels = channelStats(links, clicks, events).slice(0, 6);
  const journeys = userJourneys(links, events);

  const perSaas = saasList.map((s) => {
    const sLinks = links.filter((l) => l.saas_id === s.id);
    const sClicks = clicks.filter((c) => c.saas_id === s.id);
    const sEvents = events.filter((e) => e.saas_id === s.id);
    const sk = kpis(sClicks, sEvents);
    const blk = blockingBreakdown(s.id, sEvents);
    return {
      id: s.id,
      name: s.name,
      ...sk,
      totalBlocked: blk.totalBlocked,
      topBlocking: blk.steps.slice(0, 3),
    };
  });

  return {
    saasList,
    globalKpis,
    channels,
    perSaas,
    journeysCount: journeys.length,
    freePlanUsers: journeys.filter(
      (j) => !j.cancelled && j.stage < 3 && j.events.some((e) => e.event_type === "activation"),
    ).length,
    cancelledUsers: journeys.filter((j) => j.cancelled).length,
  };
}

export function formatTelegramStatsMessage(
  snap: Awaited<ReturnType<typeof buildStatsSnapshot>>,
  periodLabel: string,
) {
  const g = snap.globalKpis;
  const lines = [
    `<b>Statistiques VisionNet (${esc(periodLabel)})</b>`,
    "",
    `Visites : <b>${g.clicks}</b>`,
    `Inscriptions : <b>${g.signups}</b>`,
    `Activations : <b>${g.activations}</b> (dont ${snap.freePlanUsers} offre gratuite)`,
    `Abonnements payants : <b>${g.subscriptions}</b> (${g.conversion}% conv.)`,
    `Annulations : <b>${snap.cancelledUsers}</b>`,
  ];

  if (snap.perSaas.length) {
    lines.push("", "<b>Par SaaS :</b>");
    for (const s of snap.perSaas) {
      lines.push(
        `• <b>${esc(s.name)}</b> : ${s.clicks} vis. · ${s.signups} inscr. · ${s.activations} act. · ${s.subscriptions} abo.`,
      );
    }
  }

  if (snap.channels.length) {
    lines.push("", "<b>Top canaux :</b>");
    for (const c of snap.channels.slice(0, 4)) {
      lines.push(
        `• ${esc(channelLabel(c.channel))} : ${c.clicks} vis. · ${c.signups} inscr. · ${conversionRate(c.subscriptions, c.clicks)}% conv.`,
      );
    }
  }

  return lines.join("\n");
}

export function formatTelegramBlockingsMessage(
  snap: Awaited<ReturnType<typeof buildStatsSnapshot>>,
  periodLabel: string,
) {
  const lines = [`<b>Étapes de blocage (${esc(periodLabel)})</b>`, ""];
  let any = false;
  for (const s of snap.perSaas) {
    if (s.totalBlocked > 0) {
      any = true;
      lines.push(`<b>${esc(s.name)}</b> (${s.totalBlocked} bloqué${s.totalBlocked > 1 ? "s" : ""}) :`);
      for (const b of s.topBlocking) {
        lines.push(`• ${esc(b.step)} : ${b.users} (${b.pct}%)`);
      }
    }
  }
  if (!any) {
    lines.push("Aucun utilisateur bloqué détecté sur cette période.");
  }
  return lines.join("\n");
}

export async function generateTelegramReportFile(db: Db, days: number) {
  const emailCfg = await loadEmailIntegration(db);
  return generateAnalyticalReport({
    db,
    saasId: emailCfg?.config.saas_id || "all",
    periodDays: days,
    ai: {
      provider: (emailCfg?.config.ai_provider as AiProvider) ?? "none",
      apiKey: emailCfg?.config.ai_api_key,
      model: emailCfg?.config.ai_model,
    },
  });
}

export async function askVisionNetAssistant(
  db: Db,
  question: string,
  history: { role: "user" | "model"; text: string }[] = [],
): Promise<{ reply: string; wantReportDays?: number }> {
  const interval = parseDateInterval(question);
  const hasExplicitRange = /\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}|\bhier\b|aujourd|\d+\s*(j|jour|jours|d)|mois/.test(
    question.toLowerCase(),
  );
  const now = new Date();
  const defaultFrom = new Date(now.getTime() - 29 * 86400_000);
  defaultFrom.setHours(0, 0, 0, 0);

  const snap = await buildStatsSnapshot(
    db,
    hasExplicitRange ? interval.from : defaultFrom,
    hasExplicitRange ? interval.to : now,
  );
  const periodDesc = hasExplicitRange ? interval.label : "30 derniers jours";

  // Check if user is asking for a full report file
  const wantsReport = /\b(rapport|report|fichier|pdf|export|envoie|envoyer)\b/i.test(question);
  const daysSpan = Math.max(
    1,
    Math.min(90, Math.ceil(((hasExplicitRange ? interval.to : now).getTime() - (hasExplicitRange ? interval.from : defaultFrom).getTime()) / 86400_000)),
  );

  const emailCfg = await loadEmailIntegration(db);
  const aiProvider: AiProvider =
    emailCfg?.config.ai_provider && emailCfg.config.ai_provider !== "none"
      ? emailCfg.config.ai_provider
      : process.env["LOVABLE_API_KEY"]
        ? "lovable"
        : "none";

  const contextData = {
    periode: periodDesc,
    global: snap.globalKpis,
    offreGratuiteActives: snap.freePlanUsers,
    annulations: snap.cancelledUsers,
    saas: snap.perSaas,
    canaux: snap.channels.map((c) => ({
      canal: channelLabel(c.channel),
      partPct: c.share,
      visites: c.clicks,
      inscriptions: c.signups,
      abonnements: c.subscriptions,
      conversionPct: conversionRate(c.subscriptions, c.clicks),
    })),
  };

  const sysPrompt =
    "Tu es l'assistant analytique officiel de VisionNet sur Telegram. " +
    "Réponds en français, de manière claire, concise, structurée et professionnelle, sans emojis. " +
    "Appuie-toi uniquement sur les données fournies pour répondre aux questions, donner des conseils d'optimisation et analyser l'évolution. " +
    "Format HTML Telegram simple autorisé : <b>, <i>, <code> (n'utilise jamais de balises <p>, <div>, <ul> ou markdown **).";

  const userMsg = `Données VisionNet (${periodDesc}) :\n${JSON.stringify(contextData)}\n\nQuestion de l'administrateur : ${question}`;

  try {
    let text = "";
    if (aiProvider === "gemini" && emailCfg?.config.ai_api_key) {
      const primary = emailCfg.config.ai_model?.trim() || "gemini-3.5-flash-lite";
      const candidates = primary === "gemini-3.5-flash-lite" ? [primary] : [primary, "gemini-3.5-flash-lite", "gemini-2.5-flash"];
      const contents = [
        ...history.slice(-6).map((h) => ({ role: h.role, parts: [{ text: h.text }] })),
        { role: "user", parts: [{ text: `${sysPrompt}\n\n${userMsg}` }] },
      ];
      for (const model of candidates) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(emailCfg.config.ai_api_key)}`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            signal: AbortSignal.timeout(12000),
            body: JSON.stringify({ contents, generationConfig: { temperature: 0.35 } }),
          },
        );
        if (res.status === 404) continue;
        if (res.ok) {
          const json = (await res.json()) as any;
          text = json?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        }
        break;
      }
    } else if (
      (aiProvider === "openai" && emailCfg?.config.ai_api_key) ||
      (aiProvider === "lovable" && process.env["LOVABLE_API_KEY"])
    ) {
      const apiKey =
        aiProvider === "lovable" ? process.env["LOVABLE_API_KEY"]! : emailCfg!.config.ai_api_key!;
      const endpoint =
        aiProvider === "lovable"
          ? "https://ai.gateway.lovable.dev/v1/chat/completions"
          : "https://api.openai.com/v1/chat/completions";
      const model =
        emailCfg?.config.ai_model?.trim() ||
        (aiProvider === "lovable" ? "google/gemini-2.5-flash" : "gpt-4o-mini");

      const messages = [
        { role: "system", content: sysPrompt },
        ...history.slice(-6).map((h) => ({
          role: h.role === "model" ? "assistant" : "user",
          content: h.text,
        })),
        { role: "user", content: userMsg },
      ];
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ model, temperature: 0.35, messages }),
      });
      if (res.ok) {
        const json = (await res.json()) as any;
        text = json?.choices?.[0]?.message?.content ?? "";
      }
    }

    if (text.trim()) {
      return {
        reply: text.trim().slice(0, 3800),
        ...(wantsReport ? { wantReportDays: daysSpan } : {}),
      };
    }
  } catch {
    // Fallback below
  }

  // Smart deterministic fallback when AI key is not set or unavailable
  const fallback = [
    formatTelegramStatsMessage(snap, periodDesc),
    "",
    "<b>Conseil rapide :</b>",
    snap.perSaas.some((s) => s.totalBlocked > 0)
      ? `Priorisez la résolution des blocages d'onboarding (tapez /blocages pour le détail).`
      : `Continuez à suivre vos liens affiliés actifs. (Astuce : configurez votre clé Gemini dans Intégrations > Email & Rapports IA > Agent IA pour activer les réponses conversationnelles avancées.)`,
  ].join("\n");

  return {
    reply: fallback,
    ...(wantsReport ? { wantReportDays: daysSpan } : {}),
  };
}
