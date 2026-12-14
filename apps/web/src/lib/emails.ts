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

/** Mika's 8:30 morning brief. Names and previews come from leads, so everything is escaped. */
export function morningBriefEmail(brand: EmailBrand, workspace: string, name: string, day: string, brief: import("@rakancode/core").Brief, origin: string) {
  const first = name.split(/\s+/)[0] || "there";
  const nice = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const sections: [string, import("@rakancode/core").BriefSection, boolean][] = [
    ["Chats waiting for your reply", brief.chats, true], ["Hot leads", brief.hot, false],
    ["Waiting for a first contact", brief.waiting, false], ["Your leads quiet for 3+ days", brief.quiet, false],
  ];
  const link = (i: import("@rakancode/core").BriefItem, chat: boolean) => `${origin}${chat && i.conversationId ? `/inbox/${i.conversationId}` : `/leads/${i.leadId}`}`;
  const html = sections.filter(([, s]) => s.count).map(([title, s, chat]) =>
    `<h2 style="margin:18px 0 6px;font-size:15px">${esc(title)} <span style="color:#64748B;font-weight:400">(${s.count})</span></h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${s.items.map((i) =>
      `<tr><td style="padding:6px 0;border-bottom:1px solid #E2E8F0;font-size:14px"><a href="${esc(link(i, chat))}" style="color:#0F172A;font-weight:600;text-decoration:none">${esc(i.name)}</a><br><span style="color:#64748B;font-size:13px">${esc(i.detail ?? "")}</span></td></tr>`).join("")}</table>${
      s.count > s.items.length ? `<p style="margin:6px 0 0;font-size:13px;color:#64748B">and ${s.count - s.items.length} more</p>` : ""}`).join("");
  const text = sections.filter(([, s]) => s.count).map(([title, s, chat]) =>
    `${title} (${s.count})\n${s.items.map((i) => `- ${i.name}${i.detail ? `: ${i.detail}` : ""}\n  ${link(i, chat)}`).join("\n")}`).join("\n\n");
  const counts = [brief.chats.count ? `${brief.chats.count} chat${brief.chats.count === 1 ? "" : "s"} to answer` : null, brief.hot.count ? `${brief.hot.count} hot` : null].filter(Boolean).join(", ");
  return {
    subject: `Your ${workspace} brief for ${nice}${counts ? `: ${counts}` : ""}`,
    text: `Good morning ${first},\n\nHere's what Mika found for you today.\n\n${text}\n\nOpen Mika's Desk: ${origin}/desk\n\nTo stop these emails, switch off the morning brief in My profile.\n${brand.footer}`,
    html: layout(brand, `Good morning, ${first}`,
      `<p style="margin:0">Here's what Mika found for you today, ${esc(nice)}.</p>${html}`,
      { label: "Open Mika's Desk", url: `${origin}/desk` },
      `To stop these emails, switch off the morning brief in My profile. ${esc(brand.footer)}`),
  };
}

/** A number linked by QR needs a person: scan again, or check the phone. Sent by Rakancode (platform email). */
export function linkAlertEmail(brand: EmailBrand, a: { brandName: string; displayName: string; phone: string; state: string; detail: string }, url: string) {
  const what: Record<string, string> = {
    logged_out: "was unlinked from WhatsApp (removed under Linked devices, or the phone was offline for about 14 days)",
    banned: "was restricted by WhatsApp",
    wrong_number: "was scanned with a different phone, so it was unlinked again",
    disconnected: "has not been connected to WhatsApp for over 10 minutes",
    error: "has a connection problem",
  };
  const line = `+${a.phone} (${a.displayName}, ${a.brandName}) ${what[a.state] ?? `changed to ${a.state}`}.`;
  const todo = a.state === "disconnected" || a.state === "error"
    ? "Check that the phone is on, online and has WhatsApp open. If it stays down, link it again from the Platform console."
    : "Open the Platform console and link it again: scan the QR code with that phone, or type the pairing code.";
  return {
    subject: `WhatsApp +${a.phone} needs attention`,
    text: `${line}\n${a.detail ? `Detail: ${a.detail}\n` : ""}\n${todo}\n${url}\n\nMessages sent from the CRM to this number's chats fail until it is back.`,
    html: layout(brand, `WhatsApp +${esc(a.phone)} needs attention`,
      `<p style="margin:0 0 10px">${esc(line)}</p>${a.detail ? `<p style="margin:0 0 10px;color:#64748B">Detail: ${esc(a.detail)}</p>` : ""}<p style="margin:0">${esc(todo)}</p>`,
      { label: "Open the Platform console", url },
      "Messages sent from the CRM to this number's chats fail until it is back."),
  };
}

/** Hand-offs (decision 0010): Mika handed a chat to a person, a lead was passed to a branch, or came back to HQ. */
export function handoffEmail(brand: EmailBrand, a: { kind: "mika" | "branch" | "returned" | "given"; leadName: string; reason: string; unitName: string | null; minutes: number | null; name: string }, url: string) {
  const title = a.kind === "given" ? `${a.leadName} is now yours`
    : a.kind === "mika" ? `Mika handed ${a.leadName} to you`
    : a.kind === "branch" ? `New lead for ${a.unitName}: ${a.leadName}`
    : `${a.leadName} is back with HQ`;
  const line = a.kind === "given" ? `${a.leadName} has been given to you (${a.reason}). Please reply to the lead; it's waiting in your Hand-offs.`
    : a.kind === "mika" ? `Mika needs a person to reply to ${a.leadName}${a.reason ? `: ${a.reason}` : ""}.`
    : a.kind === "branch" ? `${a.leadName} has been passed to ${a.unitName}${a.reason ? ` (${a.reason})` : ""}. Take it or reply within ${a.minutes} minutes, or it moves to the next branch.`
    : `${a.leadName} wasn't taken by any branch in time (${a.reason}), so it's back with you at HQ.`;
  return {
    subject: title,
    text: `Hi ${a.name},\n\n${line}\n\n${url}`,
    html: layout(brand, title, `<p style="margin:0 0 10px">Hi ${esc(a.name)},</p><p style="margin:0">${esc(line)}</p>`,
      { label: a.kind === "branch" ? "Take it" : "Open the hand-off", url }, "You get this because you look after this lead or its pipeline."),
  };
}
