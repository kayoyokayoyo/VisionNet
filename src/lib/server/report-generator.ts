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

export type AiProvider = "none" | "gemini" | "openai" | "lovable";

export type ReportAiConfig = {
  provider: AiProvider;
  apiKey?: string | undefined;
  model?: string | undefined;
};

export type AiInsights = {
  summary: string;
  highlights: string[];
  recommendations: string[];
  source: "ai" | "rules";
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
    conversion: number;
    prevClicks: number;
    prevSignups: number;
    prevSubscriptions: number;
  };
  insights: AiInsights;
  emailHtml: string;
  attachmentHtml: string;
  attachmentFilename: string;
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

function buildRuleInsights(
  metrics: GeneratedReport["metrics"],
  channels: ReturnType<typeof channelStats>,
  topBlock: { step: string; users: number; pct: number } | null,
): AiInsights {
  const highlights: string[] = [];
  const recommendations: string[] = [];

  highlights.push(
    `${metrics.clicks} visite${metrics.clicks > 1 ? "s" : ""} (${deltaLabel(metrics.clicks, metrics.prevClicks)} vs période précédente) et ${metrics.signups} inscription${metrics.signups > 1 ? "s" : ""}.`,
  );
  if (channels[0]) {
    highlights.push(
      `Canal principal : ${channelLabel(channels[0].channel)} (${channels[0].share}% du trafic, ${channels[0].signups} inscr., ${channels[0].subscriptions} abo.).`,
    );
  }
  highlights.push(
    `Taux de conversion payante global : ${metrics.conversion}% (${metrics.subscriptions} abonnement${metrics.subscriptions > 1 ? "s" : ""}).`,
  );

  if (topBlock) {
    recommendations.push(
      `Lever le principal blocage à l'étape « ${topBlock.step} » (${topBlock.users} utilisateur${topBlock.users > 1 ? "s" : ""}, ${topBlock.pct}% des arrêts) en simplifiant cette action.`,
    );
  }
  const bestChannel = [...channels]
    .filter((c) => c.clicks > 0)
    .sort((a, b) => conversionRate(b.subscriptions, b.clicks) - conversionRate(a.subscriptions, a.clicks))[0];
  if (bestChannel) {
    recommendations.push(
      `Concentrer les campagnes sur ${channelLabel(bestChannel.channel)}, qui affiche le meilleur rendement (${conversionRate(bestChannel.subscriptions, bestChannel.clicks)}% de conversion).`,
    );
  }
  if (metrics.signups > 0 && metrics.activations < metrics.signups) {
    const rate = Math.round((metrics.activations / metrics.signups) * 100);
    recommendations.push(
      `Accélérer l'activation post-inscription (actuellement ${rate}% des inscrits terminent l'onboarding) via un guidage dès la première connexion.`,
    );
  }
  if (!recommendations.length) {
    recommendations.push("Continuer à partager vos liens affiliés directs (?vn_ref=...) pour enrichir les données par canal.");
  }

  return {
    summary: `Sur les ${metrics.clicks} visites enregistrées, ${metrics.signups} utilisateurs se sont inscrits, ${metrics.activations} ont complété l'activation et ${metrics.subscriptions} ont souscrit un abonnement payant (${metrics.conversion}% de conversion).`,
    highlights,
    recommendations,
    source: "rules",
  };
}

async function generateAiInsights(
  ai: ReportAiConfig,
  payload: Record<string, unknown>,
  fallback: AiInsights,
): Promise<AiInsights> {
  if (ai.provider === "none") return fallback;

  const systemPrompt =
    "Tu es un analyste croissance SaaS francophone expert. Analyse ces métriques d'affiliation et réponds UNIQUEMENT en JSON valide sans markdown avec exactement les clés: {\"summary\": string, \"highlights\": string[], \"recommendations\": string[]}. Maximum 3 éléments par liste, concis, chiffrés et actionnables.";
  const userPrompt = `Voici les données analytiques de VisionNet :\n${JSON.stringify(payload)}`;

  try {
    let rawText = "";
    let providerLabel = "";

    if (ai.provider === "gemini") {
      if (!ai.apiKey) return fallback;
      const model = ai.model?.trim() || "gemini-2.5-flash";
      providerLabel = `Gemini (${model})`;
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(ai.apiKey)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: AbortSignal.timeout(20000),
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.3 },
          }),
        },
      );
      if (!res.ok) return fallback;
      const json = (await res.json()) as any;
      rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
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
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          model,
          temperature: 0.3,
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
    if (typeof parsed.summary === "string" && Array.isArray(parsed.recommendations)) {
      return {
        summary: parsed.summary,
        highlights: (parsed.highlights ?? fallback.highlights).slice(0, 4).map(String),
        recommendations: parsed.recommendations.slice(0, 4).map(String),
        source: "ai",
        providerLabel,
      };
    }
  } catch {
    // Graceful fallback to deterministic insights
  }
  return fallback;
}

function buildTrendSvg(series: { date: string; clics: number; inscriptions: number; abonnements: number }[]) {
  const w = 680;
  const h = 190;
  const padL = 32;
  const padR = 12;
  const padT = 16;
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

  return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-width:680px;height:auto;display:block" xmlns="http://www.w3.org/2000/svg">
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + innerH}" stroke="#e2e8f0"/>
    <line x1="${padL}" y1="${padT + innerH}" x2="${w - padR}" y2="${padT + innerH}" stroke="#e2e8f0"/>
    <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" font-size="10" fill="#64748b">${maxY}</text>
    <text x="${padL - 6}" y="${padT + innerH + 3}" text-anchor="end" font-size="10" fill="#64748b">0</text>
    <text x="${padL}" y="${h - 8}" font-size="10" fill="#64748b">${esc(firstDate)}</text>
    <text x="${padL + innerW / 2}" y="${h - 8}" text-anchor="middle" font-size="10" fill="#64748b">${esc(midDate)}</text>
    <text x="${w - padR}" y="${h - 8}" text-anchor="end" font-size="10" fill="#64748b">${esc(lastDate)}</text>
    <polyline fill="none" stroke="#6366f1" stroke-width="2.2" points="${points("clics")}"/>
    <polyline fill="none" stroke="#06b6d4" stroke-width="2.2" points="${points("inscriptions")}"/>
    <polyline fill="none" stroke="#22c55e" stroke-width="2.2" points="${points("abonnements")}"/>
  </svg>`;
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
  const metrics: GeneratedReport["metrics"] = {
    ...curK,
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

  const fallback = buildRuleInsights(metrics, channels, topBlock);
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
      topBlockingSteps: blocking.steps.slice(0, 4),
    },
    fallback,
  );

  const dateStr = now.toLocaleDateString("fr-FR", { dateStyle: "long" });
  const isoDay = now.toISOString().slice(0, 10);
  const subject = `Rapport VisionNet · ${saasName} (${opts.periodDays}j · ${isoDay})`;

  const channelsRowsHtml = channels.length
    ? channels
        .map(
          (c) => `
          <tr>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:500">${esc(channelLabel(c.channel))}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right">${c.share}%</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right">${c.clicks}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right">${c.signups}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right">${c.subscriptions}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600">${conversionRate(c.subscriptions, c.clicks)}%</td>
          </tr>`,
        )
        .join("")
    : `<tr><td colspan="6" style="padding:12px;text-align:center;color:#64748b">Aucune donnée de canal sur la période.</td></tr>`;

  const highlightsHtml = insights.highlights
    .map((h) => `<li style="margin-bottom:6px">${esc(h)}</li>`)
    .join("");
  const recsHtml = insights.recommendations
    .map((r) => `<li style="margin-bottom:6px">${esc(r)}</li>`)
    .join("");

  const kpiCardsHtml = [
    ["Visites", metrics.clicks, deltaLabel(metrics.clicks, metrics.prevClicks)],
    ["Inscriptions", metrics.signups, deltaLabel(metrics.signups, metrics.prevSignups)],
    ["Activations", metrics.activations, metrics.signups > 0 ? `${Math.round((metrics.activations / metrics.signups) * 100)}% des inscrits` : "—"],
    ["Abonnements", metrics.subscriptions, `${metrics.conversion}% conv.`],
  ]
    .map(
      ([label, val, sub]) => `
      <td style="width:25%;padding:6px;vertical-align:top">
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px">
          <div style="font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.03em">${esc(String(label))}</div>
          <div style="font-size:22px;font-weight:700;color:#0f172a;margin:4px 0">${esc(String(val))}</div>
          <div style="font-size:11px;color:#4f46e5;font-weight:600">${esc(String(sub))}</div>
        </div>
      </td>`,
    )
    .join("");

  const emailHtml = `<!doctype html>
<html lang="fr">
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a">
  <div style="max-width:680px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #e2e8f0;overflow:hidden">
    <div style="background:#5b4fe0;color:#ffffff;padding:22px 24px">
      <div style="font-size:12px;opacity:.85;text-transform:uppercase;letter-spacing:.06em">VisionNet Analytics</div>
      <h1 style="margin:6px 0 2px;font-size:20px">Rapport de performance · ${esc(saasName)}</h1>
      <div style="font-size:13px;opacity:.9">${opts.periodDays} derniers jours · Généré le ${esc(dateStr)}</div>
    </div>

    <div style="padding:20px 24px">
      <table role="presentation" style="width:100%;border-collapse:collapse;margin:0 -6px"><tr>${kpiCardsHtml}</tr></table>

      <div style="margin-top:20px;background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;padding:16px">
        <div style="font-size:12px;font-weight:700;color:#4338ca;text-transform:uppercase;margin-bottom:6px">
          ${insights.source === "ai" ? `✨ Synthèse IA (${esc(insights.providerLabel ?? "Agent IA")})` : "📊 Synthèse analytique"}
        </div>
        <p style="margin:0 0 10px;font-size:14px;line-height:1.5;color:#1e293b">${esc(insights.summary)}</p>
        <div style="font-size:12px;font-weight:600;color:#334155;margin-bottom:4px">Points clés</div>
        <ul style="margin:0 0 10px;padding-left:18px;font-size:13px;color:#334155">${highlightsHtml}</ul>
        <div style="font-size:12px;font-weight:600;color:#334155;margin-bottom:4px">Recommandations</div>
        <ul style="margin:0;padding-left:18px;font-size:13px;color:#1e293b">${recsHtml}</ul>
      </div>

      <h2 style="font-size:15px;margin:24px 0 10px">Performance par canal</h2>
      <table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead>
          <tr style="background:#f8fafc;color:#64748b;font-size:11px;text-transform:uppercase">
            <th style="padding:8px 10px;text-align:left">Canal</th>
            <th style="padding:8px 10px;text-align:right">Part</th>
            <th style="padding:8px 10px;text-align:right">Visites</th>
            <th style="padding:8px 10px;text-align:right">Inscr.</th>
            <th style="padding:8px 10px;text-align:right">Abo.</th>
            <th style="padding:8px 10px;text-align:right">Conv.</th>
          </tr>
        </thead>
        <tbody>${channelsRowsHtml}</tbody>
      </table>

      <p style="margin:22px 0 0;font-size:12px;color:#64748b">
        Le rapport complet avec graphiques vectoriels et détails d'entonnoir est joint à cet e-mail (<code>rapport-visionnet-${isoDay}.html</code>, imprimable en PDF).
      </p>
    </div>
  </div>
</body>
</html>`;

  const funnelHtml = funnelSteps.length
    ? funnelSteps
        .map((st, idx) => {
          const base = Math.max(1, funnelSteps[0]?.value ?? 1);
          const w = Math.max(4, Math.min(100, Math.round((st.value / base) * 100)));
          return `<div style="margin-bottom:8px">
            <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:3px">
              <span>${idx + 1}. ${esc(st.label)}</span><strong>${st.value}</strong>
            </div>
            <div style="height:8px;background:#e2e8f0;border-radius:99px;overflow:hidden">
              <div style="height:100%;width:${w}%;background:#5b4fe0;border-radius:99px"></div>
            </div>
          </div>`;
        })
        .join("")
    : `<p style="color:#64748b;font-size:13px">Sélectionnez un SaaS spécifique pour afficher l'entonnoir détaillé.</p>`;

  const blockingHtml = blocking.steps.length
    ? blocking.steps
        .slice(0, 5)
        .map(
          (b) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #e2e8f0;font-size:13px">
            <span>${esc(b.step)}</span><strong>${b.users} (${b.pct}%)</strong>
          </div>`,
        )
        .join("")
    : `<p style="color:#64748b;font-size:13px">Aucun blocage détecté sur la période.</p>`;

  const attachmentHtml = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8"/>
  <title>${esc(subject)}</title>
  <style>
    body{margin:0;padding:32px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a}
    .wrap{max-width:860px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:32px}
    .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:20px 0}
    .kpi{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px}
    .btn{background:#5b4fe0;color:#fff;border:0;border-radius:8px;padding:8px 14px;font-size:13px;cursor:pointer}
    @media print{body{background:#fff;padding:0}.wrap{border:0;padding:0}.no-print{display:none}}
    @media (max-width:640px){.grid{grid-template-columns:repeat(2,1fr)}}
  </style>
</head>
<body>
  <div class="wrap">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:1px solid #e2e8f0;padding-bottom:18px">
      <div>
        <div style="font-size:12px;color:#5b4fe0;font-weight:700;text-transform:uppercase">VisionNet · Rapport analytique</div>
        <h1 style="margin:4px 0;font-size:24px">${esc(saasName)}</h1>
        <div style="font-size:13px;color:#64748b">Période : ${opts.periodDays} jours · Généré le ${esc(dateStr)}</div>
      </div>
      <button class="btn no-print" onclick="window.print()">Imprimer / PDF</button>
    </div>

    <div class="grid">
      <div class="kpi"><div style="font-size:12px;color:#64748b">Visites</div><div style="font-size:24px;font-weight:700">${metrics.clicks}</div><div style="font-size:12px;color:#5b4fe0">${esc(deltaLabel(metrics.clicks, metrics.prevClicks))}</div></div>
      <div class="kpi"><div style="font-size:12px;color:#64748b">Inscriptions</div><div style="font-size:24px;font-weight:700">${metrics.signups}</div><div style="font-size:12px;color:#5b4fe0">${esc(deltaLabel(metrics.signups, metrics.prevSignups))}</div></div>
      <div class="kpi"><div style="font-size:12px;color:#64748b">Activations</div><div style="font-size:24px;font-weight:700">${metrics.activations}</div><div style="font-size:12px;color:#64748b">Offre gratuite incluse</div></div>
      <div class="kpi"><div style="font-size:12px;color:#64748b">Abonnements</div><div style="font-size:24px;font-weight:700">${metrics.subscriptions}</div><div style="font-size:12px;color:#16a34a;font-weight:600">${metrics.conversion}% conv.</div></div>
    </div>

    <div style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:12px;padding:18px;margin-bottom:24px">
      <div style="font-size:12px;font-weight:700;color:#4338ca;text-transform:uppercase;margin-bottom:6px">
        ${insights.source === "ai" ? `✨ Analyse & Recommandations IA (${esc(insights.providerLabel ?? "Agent IA")})` : "📊 Synthèse & Recommandations"}
      </div>
      <p style="margin:0 0 12px;font-size:14px;line-height:1.55">${esc(insights.summary)}</p>
      <div style="font-size:12px;font-weight:700;margin-bottom:4px">Points clés</div>
      <ul style="margin:0 0 12px;padding-left:18px;font-size:13px">${highlightsHtml}</ul>
      <div style="font-size:12px;font-weight:700;margin-bottom:4px">Actions recommandées</div>
      <ul style="margin:0;padding-left:18px;font-size:13px">${recsHtml}</ul>
    </div>

    <h2 style="font-size:16px;margin:0 0 8px">Évolution quotidienne</h2>
    <div style="font-size:11px;color:#64748b;margin-bottom:8px">
      <span style="color:#6366f1">● Visites</span> &nbsp;
      <span style="color:#06b6d4">● Inscriptions</span> &nbsp;
      <span style="color:#22c55e">● Abonnements</span>
    </div>
    <div style="border:1px solid #e2e8f0;border-radius:10px;padding:12px;margin-bottom:24px">${buildTrendSvg(series)}</div>

    <h2 style="font-size:16px;margin:0 0 10px">Performance par canal</h2>
    <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:24px">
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

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:20px">
      <div style="border:1px solid #e2e8f0;border-radius:10px;padding:16px">
        <h3 style="margin:0 0 12px;font-size:14px">Entonnoir de conversion</h3>
        ${funnelHtml}
      </div>
      <div style="border:1px solid #e2e8f0;border-radius:10px;padding:16px">
        <h3 style="margin:0 0 12px;font-size:14px">Étapes de blocage</h3>
        ${blockingHtml}
      </div>
    </div>
  </div>
</body>
</html>`;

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
  };
}
