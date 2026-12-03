import { createFileRoute } from "@tanstack/react-router";

const ok = () => new Response("ok");

function menuKeyboard(chatMode: boolean) {
  return {
    inline_keyboard: [
      [
        {
          text: chatMode ? "Mode Chat IA (actif)" : "Mode Chat IA",
          callback_data: "cmd:chat",
        },
        { text: "Stats 7 jours", callback_data: "cmd:stats:7j" },
      ],
      [
        { text: "Rapport 7 jours", callback_data: "cmd:rapport:7j" },
        { text: "Rapport 30 jours", callback_data: "cmd:rapport:30j" },
      ],
      [
        { text: "Blocages", callback_data: "cmd:blocages" },
        ...(chatMode ? [{ text: "Quitter le chat", callback_data: "cmd:stop" }] : []),
      ],
    ],
  };
}

export const Route = createFileRoute("/api/public/telegram-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const header = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const {
          loadTelegram,
          registerTelegramCommands,
          saveTelegram,
          tgApi,
          tgSendDocument,
        } = await import("@/lib/server/telegram.server");
        const { safeEqual } = await import("@/lib/server/crypto");

        const tg = await loadTelegram(supabaseAdmin);
        if (!tg || !header || !safeEqual(header, tg.config.webhook_secret)) {
          return new Response("Unauthorized", { status: 401 });
        }

        const update = (await request.json().catch(() => null)) as {
          message?: {
            text?: string;
            chat?: { id: number; title?: string; username?: string; first_name?: string };
          };
          callback_query?: {
            id: string;
            data?: string;
            message?: { chat?: { id: number } };
          };
        } | null;

        const c = tg.config;

        // Handle inline menu button taps
        if (update?.callback_query) {
          const cq = update.callback_query;
          const chatId = cq.message?.chat?.id;
          await tgApi(c.token, "answerCallbackQuery", { callback_query_id: cq.id }).catch(() => undefined);
          if (!chatId || tg.status !== "active" || chatId !== c.chat_id) return ok();

          const data = cq.data ?? "";
          if (data === "cmd:chat") {
            await saveTelegram(supabaseAdmin, { ...c, chat_mode: true }, "active");
            await tgApi(c.token, "sendMessage", {
              chat_id: chatId,
              parse_mode: "HTML",
              text:
                "<b>Mode Chat Assistant VisionNet activé.</b>\n\n" +
                "Posez-moi vos questions sur vos données, votre évolution, vos canaux ou demandez un rapport sur une date/période (ex: <i>« Envoie le rapport du 2026-11-20 au 2026-12-01 »</i>). Tapez /stop pour quitter.",
            }).catch(() => undefined);
            return ok();
          }

          if (data === "cmd:stop") {
            await saveTelegram(supabaseAdmin, { ...c, chat_mode: false, chat_history: undefined }, "active");
            await tgApi(c.token, "sendMessage", {
              chat_id: chatId,
              text: "Mode chat désactivé. Tapez /menu pour afficher les commandes.",
            }).catch(() => undefined);
            return ok();
          }

          const {
            buildStatsSnapshot,
            formatTelegramBlockingsMessage,
            formatTelegramStatsMessage,
            generateTelegramReportFile,
            parseDateInterval,
          } = await import("@/lib/server/telegram-assistant.server");

          if (data.startsWith("cmd:stats:")) {
            const interval = parseDateInterval(data.slice("cmd:stats:".length));
            const snap = await buildStatsSnapshot(supabaseAdmin, interval.from, interval.to);
            await tgApi(c.token, "sendMessage", {
              chat_id: chatId,
              parse_mode: "HTML",
              text: formatTelegramStatsMessage(snap, interval.label),
            }).catch(() => undefined);
            return ok();
          }

          if (data === "cmd:blocages") {
            const interval = parseDateInterval("30j");
            const snap = await buildStatsSnapshot(supabaseAdmin, interval.from, interval.to);
            await tgApi(c.token, "sendMessage", {
              chat_id: chatId,
              parse_mode: "HTML",
              text: formatTelegramBlockingsMessage(snap, interval.label),
            }).catch(() => undefined);
            return ok();
          }

          if (data.startsWith("cmd:rapport:")) {
            const days = data.endsWith("30j") ? 30 : 7;
            const report = await generateTelegramReportFile(supabaseAdmin, days);
            await tgSendDocument(
              c.token,
              chatId,
              report.attachmentFilename,
              report.attachmentHtml,
              `<b>${report.subject}</b>\n${report.insights.executiveSummary}`,
            ).catch(() => undefined);
            return ok();
          }

          return ok();
        }

        const msg = update?.message;
        if (!msg?.chat || !msg.text) return ok();
        const chatId = msg.chat.id;

        const rawText = msg.text.trim();
        const maybeCode = rawText.replace(/^\/start\s*/i, "").trim().toUpperCase();

        // 1) Initial pairing code flow
        if (c.link_code && c.link_expires && maybeCode === c.link_code) {
          if (c.link_expires < Date.now()) {
            await tgApi(c.token, "sendMessage", {
              chat_id: msg.chat.id,
              text: "Code expiré. Générez-en un nouveau dans VisionNet.",
            }).catch(() => undefined);
            return ok();
          }
          const chat_title = msg.chat.title ?? msg.chat.username ?? msg.chat.first_name ?? "Chat";
          await saveTelegram(
            supabaseAdmin,
            { ...c, chat_id: msg.chat.id, chat_title, link_code: undefined, link_expires: undefined },
            "active",
          );
          await registerTelegramCommands(c.token);
          await supabaseAdmin.from("audit_logs").insert({
            user_id: null,
            action: "telegram.linked",
            details: { chat: chat_title },
          });
          await tgApi(c.token, "sendMessage", {
            chat_id: msg.chat.id,
            parse_mode: "HTML",
            text: "<b>VisionNet est connecté.</b> Vous recevrez ici vos alertes.\n\nTapez /menu pour ouvrir l'assistant VisionNet.",
            reply_markup: menuKeyboard(false),
          }).catch(() => undefined);
          return ok();
        }

        // 2) Only the linked admin chat can run commands or chat
        if (tg.status !== "active" || msg.chat.id !== c.chat_id) return ok();

        const lower = rawText.toLowerCase();

        if (lower === "/menu" || lower === "/start" || lower === "/help") {
          await registerTelegramCommands(c.token);
          await tgApi(c.token, "sendMessage", {
            chat_id: msg.chat.id,
            parse_mode: "HTML",
            text:
              "<b>Menu Assistant VisionNet</b>\n" +
              "Choisissez une action ci-dessous ou utilisez les commandes :\n" +
              "• /chat — Discuter avec l'assistant IA sur vos données\n" +
              "• /rapport <i>7j</i> ou <i>2026-11-01 2026-11-30</i> — Recevoir un rapport\n" +
              "• /stats <i>hier</i> ou <i>30j</i> — Résumé rapide\n" +
              "• /blocages — Points d'arrêt d'onboarding\n" +
              "• /stop — Quitter le mode chat",
            reply_markup: menuKeyboard(!!c.chat_mode),
          }).catch(() => undefined);
          return ok();
        }

        if (lower === "/chat") {
          await saveTelegram(supabaseAdmin, { ...c, chat_mode: true }, "active");
          await tgApi(c.token, "sendMessage", {
            chat_id: msg.chat.id,
            parse_mode: "HTML",
            text:
              "<b>Mode Chat Assistant VisionNet activé.</b>\n\n" +
              "Posez votre question (évolution, canaux, recommandations, ou demande de rapport sur une date/période). Tapez /stop pour quitter.",
          }).catch(() => undefined);
          return ok();
        }

        if (lower === "/stop") {
          await saveTelegram(supabaseAdmin, { ...c, chat_mode: false, chat_history: undefined }, "active");
          await tgApi(c.token, "sendMessage", {
            chat_id: msg.chat.id,
            text: "Mode chat désactivé. Tapez /menu pour revoir les commandes.",
          }).catch(() => undefined);
          return ok();
        }

        const {
          askVisionNetAssistant,
          buildStatsSnapshot,
          formatTelegramBlockingsMessage,
          formatTelegramStatsMessage,
          generateTelegramReportFile,
          parseDateInterval,
        } = await import("@/lib/server/telegram-assistant.server");

        if (lower.startsWith("/stats")) {
          const arg = rawText.slice("/stats".length).trim() || "7j";
          const interval = parseDateInterval(arg);
          const snap = await buildStatsSnapshot(supabaseAdmin, interval.from, interval.to);
          await tgApi(c.token, "sendMessage", {
            chat_id: msg.chat.id,
            parse_mode: "HTML",
            text: formatTelegramStatsMessage(snap, interval.label),
          }).catch(() => undefined);
          return ok();
        }

        if (lower.startsWith("/blocages")) {
          const arg = rawText.slice("/blocages".length).trim() || "30j";
          const interval = parseDateInterval(arg);
          const snap = await buildStatsSnapshot(supabaseAdmin, interval.from, interval.to);
          await tgApi(c.token, "sendMessage", {
            chat_id: msg.chat.id,
            parse_mode: "HTML",
            text: formatTelegramBlockingsMessage(snap, interval.label),
          }).catch(() => undefined);
          return ok();
        }

        if (lower.startsWith("/rapport")) {
          const arg = rawText.slice("/rapport".length).trim() || "7j";
          const interval = parseDateInterval(arg);
          const days = Math.max(
            1,
            Math.min(90, Math.ceil((interval.to.getTime() - interval.from.getTime()) / 86400_000)),
          );
          const snap = await buildStatsSnapshot(supabaseAdmin, interval.from, interval.to);
          await tgApi(c.token, "sendMessage", {
            chat_id: msg.chat.id,
            parse_mode: "HTML",
            text: formatTelegramStatsMessage(snap, interval.label),
          }).catch(() => undefined);

          const report = await generateTelegramReportFile(supabaseAdmin, days);
          await tgSendDocument(
            c.token,
            msg.chat.id,
            report.attachmentFilename,
            report.attachmentHtml,
            `<b>${report.subject}</b>\n${report.insights.executiveSummary}`,
          ).catch(() => undefined);
          return ok();
        }

        // 3) Free-text message in Chat Mode (or prompt user to enable /chat if not in chat mode)
        if (c.chat_mode) {
          const result = await askVisionNetAssistant(supabaseAdmin, rawText, c.chat_history ?? []);
          const nextHistory = [
            ...(c.chat_history ?? []),
            { role: "user" as const, text: rawText.slice(0, 800) },
            { role: "model" as const, text: result.reply.slice(0, 1200) },
          ].slice(-8);
          await saveTelegram(supabaseAdmin, { ...c, chat_history: nextHistory }, "active");

          await tgApi(c.token, "sendMessage", {
            chat_id: chatId,
            parse_mode: "HTML",
            text: result.reply,
          }).catch(async () => {
            // Retry without parse_mode if AI produced unescaped HTML
            await tgApi(c.token, "sendMessage", {
              chat_id: chatId,
              text: result.reply.replace(/<[^>]+>/g, ""),
            }).catch(() => undefined);
          });

          if (result.wantReportDays) {
            const report = await generateTelegramReportFile(supabaseAdmin, result.wantReportDays);
            await tgSendDocument(
              c.token,
              chatId,
              report.attachmentFilename,
              report.attachmentHtml,
              `<b>${report.subject}</b>`,
            ).catch(() => undefined);
          }
          return ok();
        }

        // Outside chat mode: show helpful quick menu hint
        await tgApi(c.token, "sendMessage", {
          chat_id: msg.chat.id,
          parse_mode: "HTML",
          text: "Tapez /menu pour ouvrir les commandes ou /chat pour discuter avec l'assistant VisionNet.",
          reply_markup: menuKeyboard(false),
        }).catch(() => undefined);

        return ok();
      },
    },
  },
});
