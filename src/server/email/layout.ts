import "server-only";

/**
 * A simple branded email: heading, paragraphs, an optional details table and one button, as HTML
 * (inline styles and a table layout, which every mail app renders) plus the same content as plain
 * text. Every value is escaped; links are only ever ones we built.
 */

export const BRAND = "GymPilot";
const ACCENT = "#ea580c";

export type EmailContent = {
  /** Shown as the inbox preview line. */
  preview: string;
  heading: string;
  paragraphs: string[];
  details?: [label: string, value: string][];
  button?: { label: string; url: string };
  /** Small print under the button, e.g. how long a link lasts. */
  note?: string;
};

const escape = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function renderEmail(c: EmailContent): { text: string; html: string } {
  const text = [
    c.heading,
    "",
    ...c.paragraphs.flatMap((p) => [p, ""]),
    ...(c.details?.length ? [...c.details.map(([k, v]) => `${k}: ${v}`), ""] : []),
    ...(c.button ? [`${c.button.label}:`, c.button.url, ""] : []),
    ...(c.note ? [c.note, ""] : []),
    `— The ${BRAND} team`,
    "Powered by Aatralx.com (https://aatralx.com)",
  ].join("\n");

  const details = c.details?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:8px 0 20px;border-collapse:collapse;font-size:14px">${c.details
        .map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#71717a;white-space:nowrap;vertical-align:top">${escape(k)}</td><td style="padding:6px 0;color:#18181b">${escape(v)}</td></tr>`)
        .join("")}</table>`
    : "";
  const button = c.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 16px"><tr><td style="border-radius:8px;background:${ACCENT}"><a href="${escape(c.button.url)}" style="display:inline-block;padding:12px 22px;font-weight:600;font-size:15px;color:#ffffff;text-decoration:none;border-radius:8px">${escape(c.button.label)}</a></td></tr></table>
       <p style="margin:0 0 16px;font-size:12px;color:#71717a;word-break:break-all">Or copy this link: ${escape(c.button.url)}</p>`
    : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(c.heading)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escape(c.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 16px;font-weight:700;font-size:18px;color:${ACCENT}">${BRAND}</td></tr>
<tr><td style="background:#ffffff;border-radius:12px;padding:28px 28px 20px;border:1px solid #e4e4e7">
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#18181b">${escape(c.heading)}</h1>
${c.paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55">${escape(p)}</p>`).join("")}
${details}${button}
${c.note ? `<p style="margin:0 0 8px;font-size:13px;color:#71717a;line-height:1.5">${escape(c.note)}</p>` : ""}
</td></tr>
<tr><td style="padding:16px 4px;font-size:12px;color:#a1a1aa;line-height:1.5">You're receiving this because of a request made on ${BRAND}. If it wasn't you, you can ignore this email.<br>Powered by <a href="https://aatralx.com" style="color:#a1a1aa">Aatralx.com</a></td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}
