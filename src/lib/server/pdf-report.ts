// Pure TypeScript PDF 1.4 generator (zero external deps, zero filesystem font reads).
// Uses built-in PDF Standard Type1 fonts (Helvetica / Helvetica-Bold) with WinAnsiEncoding.

const WIN_ANSI_EXT: Record<number, number> = {
  0x20ac: 0x80, // €
  0x201a: 0x82, // ‚
  0x0192: 0x83, // ƒ
  0x201e: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86, // †
  0x2021: 0x87, // ‡
  0x02c6: 0x88, // ˆ
  0x2030: 0x89, // ‰
  0x0160: 0x8a, // Š
  0x2039: 0x8b, // ‹
  0x0152: 0x8c, // Œ
  0x017d: 0x8e, // Ž
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98, // ˜
  0x2122: 0x99, // ™
  0x0161: 0x9a, // š
  0x203a: 0x9b, // ›
  0x0153: 0x9c, // œ
  0x017e: 0x9e, // ž
  0x0178: 0x9f, // Ÿ
};

function toWinAnsiHex(str: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
    } else if (code >= 0xa0 && code <= 0xff) {
      bytes.push(code);
    } else if (WIN_ANSI_EXT[code] !== undefined) {
      bytes.push(WIN_ANSI_EXT[code]!);
    } else if (code === 0x09 || code === 0x0a || code === 0x0d) {
      bytes.push(0x20);
    } else {
      bytes.push(0x3f); // ?
    }
  }
  return `<${Buffer.from(bytes).toString("hex")}>`;
}

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ` ${w}`;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

class PdfDoc {
  private pages: string[][] = [[]];
  private pageW = 595.28; // A4
  private pageH = 841.89;
  private margin = 42;
  public y = 800;

  constructor() {
    this.y = this.pageH - this.margin;
  }

  private cur(): string[] {
    return this.pages[this.pages.length - 1]!;
  }

  public ensureSpace(needed: number) {
    if (this.y - needed < this.margin + 24) {
      this.pages.push([]);
      this.y = this.pageH - this.margin;
    }
  }

  public rect(x: number, yTop: number, w: number, h: number, fillHex?: string, strokeHex?: string) {
    const ops: string[] = ["q"];
    if (fillHex) {
      const [r, g, b] = rgb(fillHex);
      ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
    }
    if (strokeHex) {
      const [r, g, b] = rgb(strokeHex);
      ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG 0.7 w`);
    }
    const yBottom = yTop - h;
    ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
    if (fillHex && strokeHex) ops.push("B");
    else if (fillHex) ops.push("f");
    else ops.push("S");
    ops.push("Q");
    this.cur().push(ops.join("\n"));
  }

  public line(x1: number, y1: number, x2: number, y2: number, colorHex = "#e2e8f0", width = 0.8) {
    const [r, g, b] = rgb(colorHex);
    this.cur().push(
      `q ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`,
    );
  }

  public text(
    str: string,
    x: number,
    yPos: number,
    opts: { size?: number; bold?: boolean; color?: string; align?: "left" | "right" } = {},
  ) {
    const size = opts.size ?? 10;
    const font = opts.bold ? "F2" : "F1";
    const [r, g, b] = rgb(opts.color ?? "#0f172a");
    let drawX = x;
    if (opts.align === "right") {
      // Approximate Helvetica average char width ~ 0.52 * size
      const estW = str.length * size * 0.5;
      drawX = x - estW;
    }
    this.cur().push(
      `BT /${font} ${size} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg 1 0 0 1 ${drawX.toFixed(2)} ${yPos.toFixed(2)} Tm ${toWinAnsiHex(str)} Tj ET`,
    );
  }

  public paragraph(str: string, x: number, maxWidth: number, size = 10, color = "#334155", bold = false) {
    const maxChars = Math.max(20, Math.floor(maxWidth / (size * 0.48)));
    const lines = wrapText(str, maxChars);
    const lineH = size * 1.45;
    for (const ln of lines) {
      this.ensureSpace(lineH);
      this.text(ln, x, this.y, { size, color, bold });
      this.y -= lineH;
    }
  }

  public sectionTitle(title: string) {
    this.ensureSpace(28);
    this.y -= 8;
    this.text(title, this.margin, this.y, { size: 12.5, bold: true, color: "#0f172a" });
    this.y -= 6;
    this.line(this.margin, this.y, this.pageW - this.margin, this.y, "#cbd5e1", 0.8);
    this.y -= 14;
  }

  public build(): Buffer {
    const objects: string[] = [];
    const addObj = (body: string) => {
      objects.push(body);
      return objects.length;
    };

    const fontRegular = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const fontBold = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

    const pageIds: number[] = [];
    const pagesPlaceholderIdx = objects.length;
    addObj(""); // placeholder for /Pages

    for (let p = 0; p < this.pages.length; p++) {
      // Footer page number
      this.pages[p]!.push(
        `BT /F1 8 Tf 0.45 0.50 0.58 rg 1 0 0 1 ${this.margin} 22 Tm ${toWinAnsiHex(`VisionNet Analytics - Page ${p + 1} / ${this.pages.length}`)} Tj ET`,
      );
      const streamStr = this.pages[p]!.join("\n");
      const streamBytes = Buffer.byteLength(streamStr, "latin1");
      const contentId = addObj(`<< /Length ${streamBytes} >>\nstream\n${streamStr}\nendstream`);
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesPlaceholderIdx + 1} 0 R /MediaBox [0 0 ${this.pageW} ${this.pageH}] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentId} 0 R >>`,
      );
      pageIds.push(pageId);
    }

    objects[pagesPlaceholderIdx] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
    const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesPlaceholderIdx + 1} 0 R >>`);

    const chunks: string[] = ["%PDF-1.4\n"];
    const offsets: number[] = [0];
    let byteLen = Buffer.byteLength(chunks[0]!, "latin1");

    for (let i = 0; i < objects.length; i++) {
      offsets.push(byteLen);
      const entry = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
      chunks.push(entry);
      byteLen += Buffer.byteLength(entry, "latin1");
    }

    const xrefOffset = byteLen;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    chunks.push(xref);

    return Buffer.from(chunks.join(""), "latin1");
  }
}

export type PdfReportInput = {
  saasName: string;
  periodDays: number;
  dateStr: string;
  analysisHeading: string;
  executiveSummary: string;
  performanceAnalysis: string;
  highlights: string[];
  recommendations: string[];
  kpis: { label: string; value: string; sub: string }[];
  channels: { name: string; share: number; clicks: number; signups: number; subscriptions: number; conv: number }[];
  topLinks: { name: string; channel: string; visits: number; signups: number; subscriptions: number; conv: number }[];
  funnel: { label: string; value: number }[];
  blocking: { step: string; users: number; pct: number }[];
};

export function buildReportPdfBuffer(input: PdfReportInput): Buffer {
  const doc = new PdfDoc();
  const contentW = 595.28 - 84; // 511.28

  // Top Header Banner (Executive Slate + Indigo accent)
  doc.rect(42, doc.y, contentW, 68, "#0f172a");
  doc.rect(42, doc.y - 65, contentW, 3, "#4f46e5");
  doc.text("VISIONNET · RAPPORT EXÉCUTIF", 56, doc.y - 20, { size: 8, bold: true, color: "#818cf8" });
  doc.text(input.saasName, 56, doc.y - 39, { size: 17.5, bold: true, color: "#ffffff" });
  doc.text(`Période analysée : ${input.periodDays} derniers jours  |  Édité le ${input.dateStr}`, 56, doc.y - 55, {
    size: 8.5,
    color: "#94a3b8",
  });
  doc.y -= 84;

  // 4 KPI Cards with top accent bar
  const cardGap = 8;
  const cardW = (contentW - cardGap * 3) / 4;
  for (let i = 0; i < input.kpis.length; i++) {
    const k = input.kpis[i]!;
    const cx = 42 + i * (cardW + cardGap);
    doc.rect(cx, doc.y, cardW, 56, "#f8fafc", "#e2e8f0");
    doc.rect(cx, doc.y, cardW, 2.5, "#4f46e5");
    doc.text(k.label.toUpperCase(), cx + 10, doc.y - 16, { size: 7.2, bold: true, color: "#64748b" });
    doc.text(k.value, cx + 10, doc.y - 34, { size: 15.5, bold: true, color: "#0f172a" });
    doc.text(k.sub, cx + 10, doc.y - 47, { size: 7.5, bold: true, color: "#4f46e5" });
  }
  doc.y -= 72;

  // Narrative Analysis Section
  doc.sectionTitle(input.analysisHeading);
  doc.paragraph(input.executiveSummary, 42, contentW, 10, "#0f172a", false);
  doc.y -= 4;
  doc.paragraph(input.performanceAnalysis, 42, contentW, 9.5, "#334155", false);
  doc.y -= 6;

  if (input.highlights.length) {
    doc.ensureSpace(24);
    doc.text("Constats clés", 42, doc.y, { size: 10, bold: true, color: "#0f172a" });
    doc.y -= 13;
    for (const h of input.highlights) {
      doc.paragraph(`•  ${h}`, 48, contentW - 10, 9.5, "#334155");
    }
    doc.y -= 4;
  }

  if (input.recommendations.length) {
    doc.ensureSpace(24);
    doc.text("Plan d'action recommandé", 42, doc.y, { size: 10, bold: true, color: "#0f172a" });
    doc.y -= 13;
    for (const r of input.recommendations) {
      doc.paragraph(`•  ${r}`, 48, contentW - 10, 9.5, "#0f172a");
    }
  }

  // Channels Table
  doc.sectionTitle("Performance par canal d'acquisition");
  if (!input.channels.length) {
    doc.paragraph("Aucune donnée de canal enregistrée sur cette période.", 42, contentW, 9.5, "#64748b");
  } else {
    doc.ensureSpace(28);
    doc.rect(42, doc.y, contentW, 20, "#f1f5f9");
    doc.text("Canal", 50, doc.y - 13, { size: 8.5, bold: true, color: "#475569" });
    doc.text("Part", 250, doc.y - 13, { size: 8.5, bold: true, color: "#475569", align: "right" });
    doc.text("Visites", 320, doc.y - 13, { size: 8.5, bold: true, color: "#475569", align: "right" });
    doc.text("Inscr.", 390, doc.y - 13, { size: 8.5, bold: true, color: "#475569", align: "right" });
    doc.text("Abo.", 455, doc.y - 13, { size: 8.5, bold: true, color: "#475569", align: "right" });
    doc.text("Conv.", 540, doc.y - 13, { size: 8.5, bold: true, color: "#475569", align: "right" });
    doc.y -= 22;

    for (let idx = 0; idx < input.channels.length; idx++) {
      const c = input.channels[idx]!;
      doc.ensureSpace(20);
      if (idx % 2 === 1) doc.rect(42, doc.y, contentW, 18, "#f8fafc");
      doc.text(c.name.slice(0, 26), 50, doc.y - 12, { size: 9, bold: true, color: "#0f172a" });
      doc.text(`${c.share}%`, 250, doc.y - 12, { size: 9, color: "#475569", align: "right" });
      doc.text(String(c.clicks), 320, doc.y - 12, { size: 9, color: "#0f172a", align: "right" });
      doc.text(String(c.signups), 390, doc.y - 12, { size: 9, color: "#0f172a", align: "right" });
      doc.text(String(c.subscriptions), 455, doc.y - 12, { size: 9, color: "#0f172a", align: "right" });
      doc.text(`${c.conv}%`, 540, doc.y - 12, { size: 9, bold: true, color: "#4f46e5", align: "right" });
      doc.line(42, doc.y - 18, 42 + contentW, doc.y - 18, "#e2e8f0", 0.5);
      doc.y -= 20;
    }
  }

  // Top Affiliate Links
  if (input.topLinks.length) {
    doc.sectionTitle("Top liens affilies");
    doc.ensureSpace(28);
    doc.rect(42, doc.y, contentW, 20, "#f1f5f9");
    doc.text("Lien", 50, doc.y - 13, { size: 8.5, bold: true, color: "#475569" });
    doc.text("Canal", 210, doc.y - 13, { size: 8.5, bold: true, color: "#475569" });
    doc.text("Visites", 340, doc.y - 13, { size: 8.5, bold: true, color: "#475569", align: "right" });
    doc.text("Inscr.", 410, doc.y - 13, { size: 8.5, bold: true, color: "#475569", align: "right" });
    doc.text("Abo.", 475, doc.y - 13, { size: 8.5, bold: true, color: "#475569", align: "right" });
    doc.text("Conv.", 540, doc.y - 13, { size: 8.5, bold: true, color: "#475569", align: "right" });
    doc.y -= 22;

    for (const l of input.topLinks) {
      doc.ensureSpace(20);
      doc.text(l.name.slice(0, 24), 50, doc.y - 12, { size: 9, bold: true, color: "#0f172a" });
      doc.text(l.channel.slice(0, 14), 210, doc.y - 12, { size: 9, color: "#475569" });
      doc.text(String(l.visits), 340, doc.y - 12, { size: 9, color: "#0f172a", align: "right" });
      doc.text(String(l.signups), 410, doc.y - 12, { size: 9, color: "#0f172a", align: "right" });
      doc.text(String(l.subscriptions), 475, doc.y - 12, { size: 9, color: "#0f172a", align: "right" });
      doc.text(`${l.conv}%`, 540, doc.y - 12, { size: 9, bold: true, color: "#4f46e5", align: "right" });
      doc.line(42, doc.y - 18, 42 + contentW, doc.y - 18, "#e2e8f0", 0.5);
      doc.y -= 20;
    }
  }

  // Funnel & Blocking
  if (input.funnel.length || input.blocking.length) {
    doc.sectionTitle("Entonnoir & Points de blocage");
    if (input.funnel.length) {
      const base = Math.max(1, input.funnel[0]?.value ?? 1);
      for (const st of input.funnel) {
        doc.ensureSpace(22);
        const barW = Math.max(4, Math.round((st.value / base) * 260));
        doc.text(st.label.slice(0, 28), 42, doc.y - 10, { size: 9, color: "#0f172a" });
        doc.rect(220, doc.y - 3, 260, 8, "#e2e8f0");
        doc.rect(220, doc.y - 3, barW, 8, "#4f46e5");
        doc.text(String(st.value), 540, doc.y - 10, { size: 9, bold: true, color: "#0f172a", align: "right" });
        doc.y -= 18;
      }
      doc.y -= 6;
    }
    if (input.blocking.length) {
      doc.ensureSpace(22);
      doc.text("Principales etapes d'arret avant activation :", 42, doc.y, { size: 9.5, bold: true, color: "#0f172a" });
      doc.y -= 14;
      for (const b of input.blocking.slice(0, 5)) {
        doc.ensureSpace(16);
        doc.text(`- ${b.step} : ${b.users} utilisateur(s) (${b.pct}%)`, 48, doc.y, { size: 9, color: "#334155" });
        doc.y -= 14;
      }
    }
  }

  return doc.build();
}
