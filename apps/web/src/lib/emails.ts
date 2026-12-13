// The emails the CRM sends, as HTML (phone-friendly, inline styles) and plain text, in the sending
// brand's own name, logo and colour (a partner's emails never mention Rakancode).
import type { EmailBrand } from "./emailBrand";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function ink(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (0.299 * r! + 0.587 * g! + 0.114 * b!) > 170 ? "#0F172A" : "#FFFFFF";
}

function layout(brand: EmailBrand, title: string, body: string, button: { label: string; url: string }, footer: string): string {
  const accent = /^#[0-9A-Fa-f]{6}$/.test(brand.accent) ? brand.accent : "#0F766E";
  const mark = brand.logoUrl
    ? `<img src="${esc(brand.logoUrl)}" alt="" width="36" height="36" style="width:36px;height:36px;border-radius:8px;vertical-align:middle;object-fit:contain">`
    : `<span style="display:inline-block;width:32px;height:32px;line-height:32px;text-align:center;border-radius:8px;background:${accent};color:${ink(accent)};font-weight:800">${esc(brand.name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1).toUpperCase())}</span>`;
  return `<!doctype html><html><body style="margin:0;background:#F8FAFC;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0F172A">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8FAFC;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px">
<tr><td style="padding:24px 24px 0">${mark}
<span style="font-weight:800;font-size:17px;vertical-align:middle;margin-left:8px">${esc(brand.name)}</span></td></tr>
<tr><td style="padding:20px 24px 8px"><h1 style="margin:0 0 12px;font-size:20px">${esc(title)}</h1>${body}</td></tr>
<tr><td style="padding:8px 24px 24px"><a href="${esc(button.url)}" style="display:inline-block;background:${accent};color:${ink(accent)};text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">${esc(button.label)}</a>
<p style="margin:16px 0 0;font-size:13px;color:#64748B">If the button doesn't work, copy this link into your browser:<br><span style="word-break:break-all">${esc(button.url)}</span></p></td></tr>
</table>
<p style="max-width:520px;margin:16px auto 0;font-size:12px;color:#64748B">${footer}</p>
</td></tr></table></body></html>`;
}

export function resetPasswordEmail(brand: EmailBrand, name: string, url: string) {
  const first = name.split(/\s+/)[0] || "there";
  return {
    subject: `Reset your ${brand.name} password`,
    text: `Hi ${first},\n\nSomeone (hopefully you) asked to reset the password for your ${brand.name} account. Open this link within 1 hour to choose a new password:\n\n${url}\n\nIf you didn't ask, you can ignore this email: your password stays the same.\n\n${brand.footer}`,
    html: layout(brand, "Reset your password",
      `<p style="margin:0 0 12px">Hi ${esc(first)},</p><p style="margin:0">Someone (hopefully you) asked to reset the password for your ${esc(brand.name)} account. The link works once, for 1 hour.</p>`,
      { label: "Choose a new password", url },
      `If you didn't ask, ignore this email: your password stays the same. ${esc(brand.footer)}`),
  };
}

export function invitationEmail(brand: EmailBrand, name: string, team: string, inviter: string, url: string) {
  const first = name.split(/\s+/)[0] || "there";
  return {
    subject: `${inviter} invited you to ${team}`,
    text: `Hi ${first},\n\n${inviter} invited you to join ${team}. Open this link within 14 days to set up your account:\n\n${url}\n\n${brand.footer}`,
    html: layout(brand, `Join ${team}`,
      `<p style="margin:0 0 12px">Hi ${esc(first)},</p><p style="margin:0">${esc(inviter)} invited you to join <b>${esc(team)}</b>. The link works for 14 days.</p>`,
      { label: `Join ${team}`, url },
      `You received this because someone at ${esc(team)} invited this email address. ${esc(brand.footer)}`),
  };
}
