import { env, isMailConfigured } from "../env.js";

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] ?? char);

/** Sends a plain transactional e-mail. Returns false (and logs) when it could not be sent. */
export async function sendMail(to: string, subject: string, lines: string[], link?: { label: string; url: string }): Promise<boolean> {
  if (!isMailConfigured || !to) return false;
  try {
    const { createTransport } = await import("nodemailer");
    const html = [
      ...lines.map((line) => `<p>${escapeHtml(line)}</p>`),
      link ? `<p><a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a></p>` : "",
      `<p style="color:#6B7385;font-size:12px">BizVision AI</p>`,
    ].join("");
    await createTransport(env.smtpUrl).sendMail({
      from: env.mailFrom,
      to,
      subject,
      text: [...lines, link ? `${link.label}: ${link.url}` : ""].join("\n\n"),
      html,
    });
    return true;
  } catch (error) {
    console.error("[mail] göndərilmədi:", error instanceof Error ? error.message : error);
    return false;
  }
}
