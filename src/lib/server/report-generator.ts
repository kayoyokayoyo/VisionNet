import {
  blockingBreakdown,
  channelStats,
  dailySeries,
  funnel,
  kpis,
  type ClickRow,
  type EventRow,
  type LinkMeta,
} from "@/lib/analytics";
import { channelLabel, conversionRate } from "@/lib/channels";
import { buildReportPdfBuffer } from "./pdf-report";

export type AiProvider = "none" | "gemini" | "openai" | "lovable";

export type ReportAiConfig = {
  provider: AiProvider;
  apiKey?: string | undefined;
  model?: string | undefined;
};

export type AiInsights = {
  executiveSummary: string;
  performanceAnalysis: string;
  highlights: string[];
  recommendations: string[];
  source: "ai" | "system";
  providerLabel?: string;
};

export type GeneratedReport = {
  subject: string;
  generatedAt: string;
  periodDays: number;
  saasName: string;
  metrics: {
    clicks: number;
    signups: number;
    activations: number;
    subscriptions: number;
    cancellations: number;
    conversion: number;
    prevClicks: number;
    prevSignups: number;
    prevSubscriptions: number;
  };
  insights: AiInsights;
  emailHtml: string;
  attachmentHtml: string;
  attachmentFilename: string;
  pdfBuffer: Buffer;
  pdfFilename: string;
};

function esc(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function deltaLabel(curr: number, prev: number) {
  if (prev === 0) return curr > 0 ? "+100%" : "0%";
  const pct = Math.round(((curr - prev) / prev) * 100);
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}

function buildSystemInsights(
  saasName: string,
  periodDays: number,
  metrics: GeneratedReport["metrics"],
  channels: ReturnType<typeof channelStats>,
  topLinks: { name: string; channel: string; visits: number; signups: number; subscriptions: number }[],
  topBlock: { step: string; users: number; pct: number } | null,
): AiInsights {
  const signupRate = metrics.clicks > 0 ? Math.round((metrics.signups / metrics.clicks) * 1000) / 10 : 0;
  const activationRate = metrics.signups > 0 ? Math.round((metrics.activations / metrics.signups) * 1000) / 10 : 0;
  const paidFromSignup = metrics.signups > 0 ? Math.round((metrics.subscriptions / metrics.signups) * 1000) / 10 : 0;

  const executiveSummary =
    `Au cours des ${periodDays} derniers jours sur ${saasName}, le dispositif d'acquisition a généré ${metrics.clicks} visite${metrics.clicks > 1 ? "s" : ""} ` +
    `(${deltaLabel(metrics.clicks, metrics.prevClicks)} par rapport à la période précédente), aboutissant à ${metrics.signups} inscription${metrics.signups > 1 ? "s" : ""} ` +
    `(${signupRate}% des visiteurs), ${metrics.activations} activation${metrics.activations > 1 ? "s" : ""} et ${metrics.subscriptions} abonnement${metrics.subscriptions > 1 ? "s" : ""} payant${metrics.subscriptions > 1 ? "s" : ""} ` +
    `(taux de conversion global de ${metrics.conversion}%).`;

  const topChannel = channels[0];
  const bestConvChannel = [...channels]
    .filter((c) => c.clicks > 0)
    .sort((a, b) => conversionRate(b.subscriptions, b.clicks) - conversionRate(a.subscriptions, a.clicks))[0];

  const performanceAnalysis =
    (topChannel
      ? `Le trafic provient principalement du canal ${channelLabel(topChannel.channel)} qui représente ${topChannel.share}% des visites (${topChannel.clicks} visites, ${topChannel.signups} inscriptions). `
      : "Aucun canal d'acquisition prédominant n'est encore ressorti sur cette période. ") +
    `Sur l'ensemble de l'entonnoir, ${activationRate}% des inscrits finalisent leur onboarding (offre gratuite ou active) et ${paidFromSignup}% passent à une offre payante. ` +
    (topBlock
      ? `Le principal point de friction identifié se situe à l'étape « ${topBlock.step} », où s'arrêtent ${topBlock.users} utilisateur${topBlock.users > 1 ? "s" : ""} (${topBlock.pct}% des utilisateurs bloqués).`
      : "Aucun point de blocage critique n'a été relevé avant l'activation.");

  const highlights: string[] = [
    `Volume de trafic : ${metrics.clicks} visites (${deltaLabel(metrics.clicks, metrics.prevClicks)} vs période N-1).`,
    `Conversion inscription : ${signupRate}% (${metrics.signups} comptes créés) et activation : ${activationRate}% (${metrics.activations} activés).`,
  ];
  if (bestConvChannel) {
    highlights.push(
      `Meilleur canal en conversion : ${channelLabel(bestConvChannel.channel)} avec ${conversionRate(bestConvChannel.subscriptions, bestConvChannel.clicks)}% de conversion payante.`,
    );
  }
  if (topLinks[0]) {
    highlights.push(
      `Lien affilié le plus performant : « ${topLinks[0].name} » (${topLinks[0].visits} visites, ${topLinks[0].signups} inscriptions, ${topLinks[0].subscriptions} abonnements).`,
    );
  }

  const recommendations: string[] = [];
  if (topBlock) {
    recommendations.push(
      `Optimiser l'étape « ${topBlock.step} » (${topBlock.pct}% des abandons en onboarding) en réduisant les champs requis ou en ajoutant un guidage contextuel.`,
    );
  }
  if (bestConvChannel) {
    recommendations.push(
      `Renforcer la diffusion des liens affiliés sur ${channelLabel(bestConvChannel.channel)}, canal le plus rentable sur la période (${conversionRate(bestConvChannel.subscriptions, bestConvChannel.clicks)}% de conversion).`,
    );
  }
  if (metrics.signups > 0 && activationRate < 60) {
    recommendations.push(
      `Mettre en place une relance immédiate après inscription afin de faire progresser le taux d'activation actuellement à ${activationRate}%.`,
    );
  }
  if (metrics.activations > metrics.subscriptions && metrics.subscriptions === 0) {
    recommendations.push(
      `Travailler la proposition de valeur entre l'offre gratuite (${metrics.activations} utilisateurs activés) et l'abonnement payant (déclencheur d'upgrade in-app).`,
    );
  }
  if (!recommendations.length) {
    recommendations.push(
      `Poursuivre le partage des liens directs (?vn_ref=...) sur vos principaux canaux pour consolider la comparaison inter-périodes.`,
    );
  }

  return {
    executiveSummary,
    performanceAnalysis,
    highlights: highlights.slice(0, 4),
    recommendations: recommendations.slice(0, 4),
    source: "system",
  };
}

async function generateAiInsights(
  ai: ReportAiConfig,
  payload: Record<string, unknown>,
  fallback: AiInsights,
): Promise<AiInsights> {
  if (ai.provider === "none") return fallback;

  const systemPrompt =
    "Tu es un directeur analytique et stratège croissance SaaS francophone. Rédige un rapport exécutif professionnel, structuré, factuel et sans aucun emoji. " +
    "Appuie-toi uniquement sur les chiffres fournis et compare avec la période précédente. " +
    "Réponds UNIQUEMENT en JSON valide sans markdown avec exactement ces 4 clés : " +
    '{"executiveSummary": string, "performanceAnalysis": string, "highlights": string[], "recommendations": string[]}. ' +
    "executiveSummary (3 à 4 phrases de synthèse stratégique), performanceAnalysis (3 à 4 phrases analysant canaux, entonnoir et points de friction), highlights (3 à 4 constats chiffrés), recommendations (3 à 4 actions concrètes priorisées).";
  const userPrompt = `Données analytiques VisionNet :\n${JSON.stringify(payload)}`;

  try {
    let rawText = "";
    let providerLabel = "";

    if (ai.provider === "gemini") {
      if (!ai.apiKey) return fallback;
      const primary = ai.model?.trim() || "gemini-3.5-flash-lite";
      const candidates = primary === "gemini-3.5-flash-lite" ? [primary] : [primary, "gemini-3.5-flash-lite", "gemini-2.5-flash"];
      for (const model of candidates) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(ai.apiKey)}`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            signal: AbortSignal.timeout(12000),
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
              generationConfig: { responseMimeType: "application/json", temperature: 0.25 },
            }),
          },
        );
        if (res.status === 404) continue;
        if (!res.ok) return fallback;
        const json = (await res.json()) as any;
        rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        providerLabel = `Gemini (${model})`;
        break;
      }
    } else if (ai.provider === "openai" || ai.provider === "lovable") {
      const apiKey = ai.provider === "lovable" ? process.env["LOVABLE_API_KEY"] : ai.apiKey;
      if (!apiKey) return fallback;
      const endpoint =
        ai.provider === "lovable"
          ? "https://ai.gateway.lovable.dev/v1/chat/completions"
          : "https://api.openai.com/v1/chat/completions";
      const model =
        ai.model?.trim() || (ai.provider === "lovable" ? "google/gemini-2.5-flash" : "gpt-4o-mini");
      providerLabel = ai.provider === "lovable" ? `Lovable AI (${model})` : `OpenAI (${model})`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
          model,
          temperature: 0.25,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
      });
      if (!res.ok) return fallback;
      const json = (await res.json()) as any;
      rawText = json?.choices?.[0]?.message?.content ?? "";
    }

    const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    if (!cleaned) return fallback;
    const parsed = JSON.parse(cleaned) as Partial<AiInsights>;
    if (
      typeof parsed.executiveSummary === "string" &&
      typeof parsed.performanceAnalysis === "string" &&
      Array.isArray(parsed.recommendations)
    ) {
      return {
        executiveSummary: parsed.executiveSummary,
        performanceAnalysis: parsed.performanceAnalysis,
        highlights: (parsed.highlights ?? fallback.highlights).slice(0, 4).map(String),
        recommendations: parsed.recommendations.slice(0, 4).map(String),
        source: "ai",
        providerLabel,
      };
    }
  } catch {
    // Graceful fallback to deterministic system insights
  }
  return fallback;
}

function buildTrendSvg(series: { date: string; clics: number; inscriptions: number; abonnements: number }[]) {
  const w = 720;
  const h = 200;
  const padL = 34;
  const padR = 14;
  const padT = 18;
  const padB = 28;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const maxY = Math.max(1, ...series.map((d) => Math.max(d.clics, d.inscriptions, d.abonnements)));
  const stepX = series.length > 1 ? innerW / (series.length - 1) : innerW;

  const points = (key: "clics" | "inscriptions" | "abonnements") =>
    series
      .map((d, i) => {
        const x = padL + i * stepX;
        const y = padT + innerH - (d[key] / maxY) * innerH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

  const firstDate = series[0]?.date.slice(5) ?? "";
  const midDate = series[Math.floor(series.length / 2)]?.date.slice(5) ?? "";
  const lastDate = series[series.length - 1]?.date.slice(5) ?? "";

  return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-width:720px;height:auto;display:block" xmlns="http://www.w3.org/2000/svg">
    <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="#f1f5f9"/>
    <line x1="${padL}" y1="${padT + innerH / 2}" x2="${w - padR}" y2="${padT + innerH / 2}" stroke="#f1f5f9"/>
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + innerH}" stroke="#cbd5e1"/>
    <line x1="${padL}" y1="${padT + innerH}" x2="${w - padR}" y2="${padT + innerH}" stroke="#cbd5e1"/>
    <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" font-size="10" fill="#64748b">${maxY}</text>
    <text x="${padL - 6}" y="${padT + innerH / 2 + 3}" text-anchor="end" font-size="10" fill="#64748b">${Math.round(maxY / 2)}</text>
    <text x="${padL - 6}" y="${padT + innerH + 3}" text-anchor="end" font-size="10" fill="#64748b">0</text>
    <text x="${padL}" y="${h - 8}" font-size="10" fill="#64748b">${esc(firstDate)}</text>
    <text x="${padL + innerW / 2}" y="${h - 8}" text-anchor="middle" font-size="10" fill="#64748b">${esc(midDate)}</text>
    <text x="${w - padR}" y="${h - 8}" text-anchor="end" font-size="10" fill="#64748b">${esc(lastDate)}</text>
    <polyline fill="none" stroke="#4f46e5" stroke-width="2.2" points="${points("clics")}"/>
    <polyline fill="none" stroke="#0891b2" stroke-width="2.2" points="${points("inscriptions")}"/>
    <polyline fill="none" stroke="#16a34a" stroke-width="2.2" points="${points("abonnements")}"/>
  </svg>`;
}

function buildChannelBarSvg(channels: ReturnType<typeof channelStats>) {
  const top = channels.slice(0, 6);
  if (!top.length) return "";
  const rowH = 30;
  const w = 720;
  const h = top.length * rowH + 16;
  const labelW = 120;
  const maxVal = Math.max(1, ...top.map((c) => Math.max(c.clicks, c.signups)));
  const barMaxW = w - labelW - 110;

  const rows = top
    .map((c, i) => {
      const y = 8 + i * rowH;
      const wV = Math.max(2, Math.round((c.clicks / maxVal) * barMaxW));
      const wS = Math.max(c.signups > 0 ? 2 : 0, Math.round((c.signups / maxVal) * barMaxW));
      return `<g transform="translate(0,${y})">
        <text x="0" y="14" font-size="11" font-weight="600" fill="#334155">${esc(channelLabel(c.channel))}</text>
        <rect x="${labelW}" y="4" width="${wV}" height="8" rx="3" fill="#4f46e5"/>
        <rect x="${labelW}" y="14" width="${wS}" height="6" rx="3" fill="#16a34a"/>
        <text x="${w - 4}" y="14" text-anchor="end" font-size="11" fill="#475569">${c.clicks} vis. / ${c.signups} inscr.</text>
      </g>`;
    })
    .join("");

  return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-width:720px;height:auto;display:block" xmlns="http://www.w3.org/2000/svg">${rows}</svg>`;
}

export async function generateAnalyticalReport(opts: {
  db: any;
  saasId: string | "all";
  periodDays: number;
  ai: ReportAiConfig;
}): Promise<GeneratedReport> {
  const now = new Date();
  const from = new Date(now.getTime() - (opts.periodDays - 1) * 86400_000);
  from.setHours(0, 0, 0, 0);
  const prevFrom = new Date(from.getTime() - opts.periodDays * 86400_000);

  const [saasRes, linksRes, clicksRes, eventsRes] = await Promise.all([
    opts.db.from("saas").select("id, name, url").order("name"),
    opts.db.from("tracking_links").select("id, saas_id, code, channel, name, system_kind"),
    opts.db.from("visits_unified").select("link_id, saas_id, created_at").gte("created_at", prevFrom.toISOString()),
    opts.db
      .from("events")
      .select("saas_id, link_id, ref_code, event_type, external_user_id, step, metadata, created_at")
      .neq("event_type", "visit")
      .gte("created_at", prevFrom.toISOString())
      .order("created_at"),
  ]);

  const allSaas = (saasRes.data ?? []) as { id: string; name: string; url: string }[];
  const targetSaas = opts.saasId === "all" ? null : allSaas.find((s) => s.id === opts.saasId) ?? null;
  const saasName = targetSaas ? targetSaas.name : "Tous les SaaS";

  const links = ((linksRes.data ?? []) as LinkMeta[]).filter((l) => !targetSaas || l.saas_id === targetSaas.id);
  const allClicks = ((clicksRes.data ?? []) as ClickRow[]).filter((c) => !targetSaas || c.saas_id === targetSaas.id);
  const allEvents = ((eventsRes.data ?? []) as EventRow[]).filter((e) => {
    if (targetSaas && e.saas_id !== targetSaas.id) return false;
    const m = e.metadata as Record<string, unknown> | null | undefined;
    return !m?.["vn_test"] && !m?.["sandbox_test"];
  });

  const fromIso = from.toISOString();
  const clicks = allClicks.filter((c) => (c.created_at ?? "") >= fromIso);
  const prevClicks = allClicks.filter((c) => (c.created_at ?? "") < fromIso);
  const events = allEvents.filter((e) => e.created_at >= fromIso);
  const prevEvents = allEvents.filter((e) => e.created_at < fromIso);

  const curK = kpis(clicks, events);
  const prevK = kpis(prevClicks, prevEvents);
  const cancellations = new Set(
    events.filter((e) => e.event_type === "subscription_cancelled").map((e) => `${e.saas_id}:${e.external_user_id}`),
  ).size;

  const metrics: GeneratedReport["metrics"] = {
    ...curK,
    cancellations,
    prevClicks: prevK.clicks,
    prevSignups: prevK.signups,
    prevSubscriptions: prevK.subscriptions,
  };

  const channels = channelStats(links, clicks, events);
  const series = dailySeries(from, now, clicks, events);
  const primarySaasId = targetSaas?.id ?? allSaas[0]?.id ?? "";
  const funnelSteps = primarySaasId && targetSaas ? funnel(primarySaasId, links, clicks, events) : [];
  const blocking = primarySaasId && targetSaas ? blockingBreakdown(primarySaasId, events) : { totalBlocked: 0, steps: [] };
  const topBlock = blocking.steps[0] ?? null;

  // Per-link ranking (non-system links)
  const topLinks = links
    .filter((l) => !l.system_kind && l.channel !== "unknown" && l.channel !== "invalid")
    .map((l) => {
      const lClicks = clicks.filter((c) => c.link_id === l.id).length;
      const lSignups = new Set(
        events.filter((e) => (e.link_id === l.id || e.ref_code === l.code) && e.event_type === "signup").map((e) => e.external_user_id),
      ).size;
      const lSubs = new Set(
        events.filter((e) => (e.link_id === l.id || e.ref_code === l.code) && e.event_type === "subscription_activated").map((e) => e.external_user_id),
      ).size;
      return { name: l.name, channel: l.channel, visits: lClicks, signups: lSignups, subscriptions: lSubs };
    })
    .sort((a, b) => b.visits - a.visits || b.signups - a.signups)
    .slice(0, 6);

  const fallback = buildSystemInsights(saasName, opts.periodDays, metrics, channels, topLinks, topBlock);
  const insights = await generateAiInsights(
    opts.ai,
    {
      saas: saasName,
      periodDays: opts.periodDays,
      metrics,
      channels: channels.slice(0, 6).map((c) => ({
        channel: channelLabel(c.channel),
        sharePct: c.share,
        visits: c.clicks,
        signups: c.signups,
        subscriptions: c.subscriptions,
        conversionPct: conversionRate(c.subscriptions, c.clicks),
      })),
      topLinks,
      topBlockingSteps: blocking.steps.slice(0, 5),
    },
    fallback,
  );

  const dateStr = now.toLocaleDateString("fr-FR", { dateStyle: "long" });
  const isoDay = now.toISOString().slice(0, 10);
  const subject = `Rapport analytique VisionNet - ${saasName} (${opts.periodDays} jours, ${isoDay})`;

  const channelsRowsHtml = channels.length
    ? channels
        .map(
          (c) => `
          <tr>
            <td style="padding:9px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a">${esc(channelLabel(c.channel))}</td>
            <td style="padding:9px 10px;border-bottom:1px solid #e2e8f0;text-align:right;color:#475569">${c.share}%</td>
            <td style="padding:9px 10px;border-bottom:1px solid #e2e8f0;text-align:right">${c.clicks}</td>
            <td style="padding:9px 10px;border-bottom:1px solid #e2e8f0;text-align:right">${c.signups}</td>
            <td style="padding:9px 10px;border-bottom:1px solid #e2e8f0;text-align:right">${c.subscriptions}</td>
            <td style="padding:9px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;color:#4f46e5">${conversionRate(c.subscriptions, c.clicks)}%</td>
          </tr>`,
        )
        .join("")
    : `<tr><td colspan="6" style="padding:14px;text-align:center;color:#64748b">Aucune donnée de canal enregistrée sur cette période.</td></tr>`;

  const topLinksRowsHtml = topLinks.length
    ? topLinks
        .map(
          (l) => `
          <tr>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:500">${esc(l.name)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#475569">${esc(channelLabel(l.channel))}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right">${l.visits}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right">${l.signups}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right">${l.subscriptions}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600">${conversionRate(l.subscriptions, l.visits)}%</td>
          </tr>`,
        )
        .join("")
    : `<tr><td colspan="6" style="padding:12px;text-align:center;color:#64748b">Aucun lien affilié actif sur cette période.</td></tr>`;

  const channelsRowsEmailHtml = channels.length
    ? channels
        .map(
          (c) => `
          <tr>
            <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a">${esc(channelLabel(c.channel))}</td>
            <td style="padding:10px 6px;border-bottom:1px solid #e2e8f0;text-align:right;color:#0f172a">${c.clicks}</td>
            <td style="padding:10px 6px;border-bottom:1px solid #e2e8f0;text-align:right;color:#475569">${c.signups} / ${c.subscriptions}</td>
            <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;color:#4f46e5">${conversionRate(c.subscriptions, c.clicks)}%</td>
          </tr>`,
        )
        .join("")
    : `<tr><td colspan="4" style="padding:14px;text-align:center;color:#64748b">Aucune donnée de canal enregistrée sur cette période.</td></tr>`;

  const highlightsHtml = insights.highlights.map((h) => `<li style="margin-bottom:8px">${esc(h)}</li>`).join("");
  const recsHtml = insights.recommendations.map((r) => `<li style="margin-bottom:8px">${esc(r)}</li>`).join("");

  const kpiList = [
    { label: "Visites", value: String(metrics.clicks), sub: `${deltaLabel(metrics.clicks, metrics.prevClicks)} vs N-1` },
    { label: "Inscriptions", value: String(metrics.signups), sub: `${deltaLabel(metrics.signups, metrics.prevSignups)} vs N-1` },
    {
      label: "Activations",
      value: String(metrics.activations),
      sub: metrics.signups > 0 ? `${Math.round((metrics.activations / metrics.signups) * 100)}% des inscrits` : "Offre gratuite",
    },
    { label: "Abonnements", value: String(metrics.subscriptions), sub: `${metrics.conversion}% conversion` },
  ];

  const kpiRowsHtml = `
    <table role="presentation" style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px 20px">
      <tr>
        ${kpiList
          .map(
            (k) => `
          <td style="width:25%;vertical-align:top;background:#f8fafc;border:1px solid #e2e8f0;border-top:3px solid #4f46e5;border-radius:8px;padding:12px 10px">
            <div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.06em">${esc(k.label)}</div>
            <div style="font-size:22px;font-weight:700;color:#0f172a;margin:6px 0 3px;line-height:1.1">${esc(k.value)}</div>
            <div style="font-size:11px;color:#4f46e5;font-weight:600">${esc(k.sub)}</div>
          </td>`,
          )
          .join("")}
      </tr>
    </table>`;

  const analysisHeading =
    insights.source === "ai"
      ? `Synthèse analytique · ${esc(insights.providerLabel ?? "Agent IA")}`
      : "Synthèse analytique · Analyse système";

  const emailHtml = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>${esc(subject)}</title>
  <style>
    @media only screen and (max-width: 600px) {
      .outer-pad { padding: 12px !important; }
      .inner-pad { padding: 20px 18px !important; }
      .header-pad { padding: 22px 18px !important; }
    }
  </style>
</head>
<body class="outer-pad" style="margin:0;padding:28px 16px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:#0f172a;-webkit-text-size-adjust:100%">
  <table role="presentation" style="width:100%;max-width:640px;margin:0 auto;border-collapse:collapse;background:#ffffff;border-radius:12px;border:1px solid #e2e8f0;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,0.06)">
    <tr>
      <td class="header-pad" style="background:#0f172a;padding:26px 28px;border-bottom:3px solid #4f46e5">
        <div style="font-size:11px;font-weight:700;color:#818cf8;text-transform:uppercase;letter-spacing:.12em">VisionNet · Rapport exécutif</div>
        <h1 style="margin:8px 0 6px;font-size:22px;line-height:1.25;font-weight:700;color:#ffffff">${esc(saasName)}</h1>
        <div style="font-size:13px;color:#94a3b8">Période analysée : ${opts.periodDays} derniers jours &nbsp;·&nbsp; Édité le ${esc(dateStr)}</div>
      </td>
    </tr>

    <tr>
      <td class="inner-pad" style="padding:24px 28px">
        ${kpiRowsHtml}

        <table role="presentation" style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #4f46e5;border-radius:8px;margin-bottom:24px">
          <tr>
            <td style="padding:18px 20px">
              <div style="font-size:11px;font-weight:700;color:#4f46e5;text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px">${analysisHeading}</div>
              <p style="margin:0 0 12px;font-size:14.5px;line-height:1.6;color:#0f172a">${esc(insights.executiveSummary)}</p>
              <p style="margin:0 0 16px;font-size:13.5px;line-height:1.6;color:#475569">${esc(insights.performanceAnalysis)}</p>

              <div style="font-size:12px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:.05em;margin:14px 0 8px">Constats clés</div>
              <ul style="margin:0 0 16px;padding-left:18px;font-size:13.5px;line-height:1.55;color:#334155">${highlightsHtml}</ul>

              <div style="font-size:12px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:.05em;margin:14px 0 8px">Plan d'action recommandé</div>
              <ul style="margin:0;padding-left:18px;font-size:13.5px;line-height:1.55;color:#0f172a">${recsHtml}</ul>
            </td>
          </tr>
        </table>

        <div style="font-size:13px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:.05em;margin:0 0 10px">Performance par canal</div>
        <table role="presentation" style="width:100%;border-collapse:collapse;font-size:13.5px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">
          <thead>
            <tr style="background:#f8fafc;color:#64748b;font-size:11px;text-transform:uppercase;letter-spacing:.05em">
              <th style="padding:10px 12px;text-align:left;border-bottom:1px solid #e2e8f0">Canal</th>
              <th style="padding:10px 8px;text-align:right;border-bottom:1px solid #e2e8f0">Visites</th>
              <th style="padding:10px 8px;text-align:right;border-bottom:1px solid #e2e8f0">Inscr. / Abo.</th>
              <th style="padding:10px 12px;text-align:right;border-bottom:1px solid #e2e8f0">Conv.</th>
            </tr>
          </thead>
          <tbody>${channelsRowsEmailHtml}</tbody>
        </table>
      </td>
    </tr>

    <tr>
      <td style="background:#f8fafc;padding:16px 28px;border-top:1px solid #e2e8f0">
        <p style="margin:0;font-size:12px;line-height:1.55;color:#64748b">
          Le rapport complet (graphiques, classement des liens affiliés, entonnoir et points de blocage) est joint au format PDF :
          <strong style="color:#334155">rapport-visionnet-${isoDay}.pdf</strong>
        </p>
        <p style="margin:6px 0 0;font-size:11px;color:#94a3b8">
          Envoyé automatiquement par VisionNet Analytics. Ne pas répondre à cet email.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const funnelHtml = funnelSteps.length
    ? funnelSteps
        .map((st, idx) => {
          const base = Math.max(1, funnelSteps[0]?.value ?? 1);
          const w = Math.max(4, Math.min(100, Math.round((st.value / base) * 100)));
          return `<div style="margin-bottom:10px">
            <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px">
              <span>${idx + 1}. ${esc(st.label)}</span><strong>${st.value}</strong>
            </div>
            <div style="height:8px;background:#e2e8f0;border-radius:99px;overflow:hidden">
              <div style="height:100%;width:${w}%;background:#4f46e5;border-radius:99px"></div>
            </div>
          </div>`;
        })
        .join("")
    : `<p style="color:#64748b;font-size:13px">Sélectionnez un SaaS spécifique pour afficher l'entonnoir détaillé.</p>`;

  const blockingHtml = blocking.steps.length
    ? blocking.steps
        .slice(0, 5)
        .map(
          (b) => `<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #e2e8f0;font-size:13px">
            <span>${esc(b.step)}</span><strong>${b.users} (${b.pct}%)</strong>
          </div>`,
        )
        .join("")
    : `<p style="color:#64748b;font-size:13px">Aucun point de blocage critique détecté sur la période.</p>`;

  const attachmentHtml = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8"/>
  <title>${esc(subject)}</title>
  <style>
    body{margin:0;padding:32px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a}
    .wrap{max-width:880px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:36px}
    .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:22px 0}
    .kpi{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px}
    .btn{background:#4f46e5;color:#fff;border:0;border-radius:6px;padding:8px 14px;font-size:13px;font-weight:500;cursor:pointer}
    @media print{body{background:#fff;padding:0}.wrap{border:0;padding:0}.no-print{display:none}}
    @media (max-width:640px){.grid{grid-template-columns:repeat(2,1fr)}}
  </style>
</head>
<body>
  <div class="wrap">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #e2e8f0;padding-bottom:18px">
      <div>
        <div style="font-size:11px;color:#4f46e5;font-weight:700;text-transform:uppercase;letter-spacing:.08em">VisionNet · Rapport analytique officiel</div>
        <h1 style="margin:6px 0 4px;font-size:24px">${esc(saasName)}</h1>
        <div style="font-size:13px;color:#64748b">Période : ${opts.periodDays} derniers jours · Édité le ${esc(dateStr)}</div>
      </div>
      <button class="btn no-print" onclick="window.print()">Imprimer / Exporter PDF</button>
    </div>

    <div class="grid">
      <div class="kpi"><div style="font-size:11px;color:#64748b;text-transform:uppercase">Visites</div><div style="font-size:24px;font-weight:700;margin:4px 0">${metrics.clicks}</div><div style="font-size:12px;color:#4f46e5;font-weight:600">${esc(deltaLabel(metrics.clicks, metrics.prevClicks))} vs N-1</div></div>
      <div class="kpi"><div style="font-size:11px;color:#64748b;text-transform:uppercase">Inscriptions</div><div style="font-size:24px;font-weight:700;margin:4px 0">${metrics.signups}</div><div style="font-size:12px;color:#4f46e5;font-weight:600">${esc(deltaLabel(metrics.signups, metrics.prevSignups))} vs N-1</div></div>
      <div class="kpi"><div style="font-size:11px;color:#64748b;text-transform:uppercase">Activations</div><div style="font-size:24px;font-weight:700;margin:4px 0">${metrics.activations}</div><div style="font-size:12px;color:#64748b">Offre gratuite incluse</div></div>
      <div class="kpi"><div style="font-size:11px;color:#64748b;text-transform:uppercase">Abonnements</div><div style="font-size:24px;font-weight:700;margin:4px 0">${metrics.subscriptions}</div><div style="font-size:12px;color:#16a34a;font-weight:600">${metrics.conversion}% conversion</div></div>
    </div>

    <div style="background:#f8fafc;border-left:4px solid #4f46e5;border-radius:6px;padding:20px;margin-bottom:26px">
      <div style="font-size:11px;font-weight:700;color:#4f46e5;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px">${analysisHeading}</div>
      <p style="margin:0 0 10px;font-size:14px;line-height:1.6">${esc(insights.executiveSummary)}</p>
      <p style="margin:0 0 14px;font-size:13px;line-height:1.6;color:#334155">${esc(insights.performanceAnalysis)}</p>
      <div style="font-size:12px;font-weight:700;margin-bottom:6px">Constats clés</div>
      <ul style="margin:0 0 12px;padding-left:18px;font-size:13px;line-height:1.5;color:#334155">${highlightsHtml}</ul>
      <div style="font-size:12px;font-weight:700;margin-bottom:6px">Plan d'action recommandé</div>
      <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.5">${recsHtml}</ul>
    </div>

    <h2 style="font-size:16px;margin:0 0 8px">Évolution quotidienne</h2>
    <div style="font-size:11px;color:#64748b;margin-bottom:8px">
      Courbe indigo : Visites · Courbe cyan : Inscriptions · Courbe verte : Abonnements
    </div>
    <div style="border:1px solid #e2e8f0;border-radius:8px;padding:12px;margin-bottom:24px">${buildTrendSvg(series)}</div>

    ${
      channels.length
        ? `<h2 style="font-size:16px;margin:0 0 8px">Répartition visuelle des canaux</h2>
           <div style="border:1px solid #e2e8f0;border-radius:8px;padding:14px;margin-bottom:24px">${buildChannelBarSvg(channels)}</div>`
        : ""
    }

    <h2 style="font-size:16px;margin:0 0 10px">Détail par canal d'acquisition</h2>
    <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:26px">
      <thead><tr style="background:#f8fafc;color:#64748b;font-size:11px;text-transform:uppercase">
        <th style="padding:8px 10px;text-align:left">Canal</th>
        <th style="padding:8px 10px;text-align:right">Part</th>
        <th style="padding:8px 10px;text-align:right">Visites</th>
        <th style="padding:8px 10px;text-align:right">Inscr.</th>
        <th style="padding:8px 10px;text-align:right">Abo.</th>
        <th style="padding:8px 10px;text-align:right">Conv.</th>
      </tr></thead>
      <tbody>${channelsRowsHtml}</tbody>
    </table>

    <h2 style="font-size:16px;margin:0 0 10px">Top liens affiliés</h2>
    <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:26px">
      <thead><tr style="background:#f8fafc;color:#64748b;font-size:11px;text-transform:uppercase">
        <th style="padding:8px 10px;text-align:left">Lien</th>
        <th style="padding:8px 10px;text-align:left">Canal</th>
        <th style="padding:8px 10px;text-align:right">Visites</th>
        <th style="padding:8px 10px;text-align:right">Inscr.</th>
        <th style="padding:8px 10px;text-align:right">Abo.</th>
        <th style="padding:8px 10px;text-align:right">Conv.</th>
      </tr></thead>
      <tbody>${topLinksRowsHtml}</tbody>
    </table>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:20px">
      <div style="border:1px solid #e2e8f0;border-radius:8px;padding:16px">
        <h3 style="margin:0 0 12px;font-size:14px">Entonnoir de conversion</h3>
        ${funnelHtml}
      </div>
      <div style="border:1px solid #e2e8f0;border-radius:8px;padding:16px">
        <h3 style="margin:0 0 12px;font-size:14px">Étapes de blocage</h3>
        ${blockingHtml}
      </div>
    </div>
  </div>
</body>
</html>`;

  const pdfBuffer = buildReportPdfBuffer({
    saasName,
    periodDays: opts.periodDays,
    dateStr,
    analysisHeading,
    executiveSummary: insights.executiveSummary,
    performanceAnalysis: insights.performanceAnalysis,
    highlights: insights.highlights,
    recommendations: insights.recommendations,
    kpis: kpiList,
    channels: channels.map((c) => ({
      name: channelLabel(c.channel),
      share: c.share,
      clicks: c.clicks,
      signups: c.signups,
      subscriptions: c.subscriptions,
      conv: conversionRate(c.subscriptions, c.clicks),
    })),
    topLinks: topLinks.map((l) => ({
      name: l.name,
      channel: channelLabel(l.channel),
      visits: l.visits,
      signups: l.signups,
      subscriptions: l.subscriptions,
      conv: conversionRate(l.subscriptions, l.visits),
    })),
    funnel: funnelSteps,
    blocking: blocking.steps,
  });

  return {
    subject,
    generatedAt: now.toISOString(),
    periodDays: opts.periodDays,
    saasName,
    metrics,
    insights,
    emailHtml,
    attachmentHtml,
    attachmentFilename: `rapport-visionnet-${isoDay}.html`,
    pdfBuffer,
    pdfFilename: `rapport-visionnet-${isoDay}.pdf`,
  };
}
