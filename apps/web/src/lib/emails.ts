// The emails Rakancode sends, as HTML (phone-friendly, inline styles) and plain text.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function layout(title: string, body: string, button: { label: string; url: string }, footer: string): string {
  return `<!doctype html><html><body style="margin:0;background:#F8FAFC;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0F172A">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8FAFC;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px">
<tr><td style="padding:24px 24px 0"><span style="display:inline-block;width:32px;height:32px;line-height:32px;text-align:center;border-radius:8px;background:#0F766E;color:#fff;font-weight:800">R</span>
<span style="font-weight:800;font-size:17px;vertical-align:middle;margin-left:8px">Rakancode</span></td></tr>
<tr><td style="padding:20px 24px 8px"><h1 style="margin:0 0 12px;font-size:20px">${esc(title)}</h1>${body}</td></tr>
<tr><td style="padding:8px 24px 24px"><a href="${esc(button.url)}" style="display:inline-block;background:#0F766E;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">${esc(button.label)}</a>
<p style="margin:16px 0 0;font-size:13px;color:#64748B">If the button doesn't work, copy this link into your browser:<br><span style="word-break:break-all">${esc(button.url)}</span></p></td></tr>
</table>
<p style="max-width:520px;margin:16px auto 0;font-size:12px;color:#64748B">${footer}</p>
</td></tr></table></body></html>`;
}

const FOOTER = "Rakancode Technologies is a brand of Scope IT Education (M) Sdn. Bhd. (Co No. 201601015644 (1186575-K)).";

export function resetPasswordEmail(name: string, url: string) {
  const first = name.split(/\s+/)[0] || "there";
  return {
    subject: "Reset your Rakancode password",
    text: `Hi ${first},\n\nSomeone (hopefully you) asked to reset the password for your Rakancode account. Open this link within 1 hour to choose a new password:\n\n${url}\n\nIf you didn't ask, you can ignore this email: your password stays the same.\n\n${FOOTER}`,
    html: layout("Reset your password",
      `<p style="margin:0 0 12px">Hi ${esc(first)},</p><p style="margin:0">Someone (hopefully you) asked to reset the password for your Rakancode account. The link works once, for 1 hour.</p>`,
      { label: "Choose a new password", url },
      `If you didn't ask, ignore this email: your password stays the same. ${FOOTER}`),
  };
}

export function invitationEmail(name: string, brand: string, inviter: string, url: string) {
  const first = name.split(/\s+/)[0] || "there";
  return {
    subject: `${inviter} invited you to ${brand} on Rakancode`,
    text: `Hi ${first},\n\n${inviter} invited you to join ${brand} on Rakancode CRM. Open this link within 14 days to set up your account:\n\n${url}\n\n${FOOTER}`,
    html: layout(`Join ${brand}`,
      `<p style="margin:0 0 12px">Hi ${esc(first)},</p><p style="margin:0">${esc(inviter)} invited you to join <b>${esc(brand)}</b> on Rakancode CRM. The link works for 14 days.</p>`,
      { label: `Join ${brand}`, url },
      `You received this because someone at ${esc(brand)} invited this email address. ${FOOTER}`),
  };
}
