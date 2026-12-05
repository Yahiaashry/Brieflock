function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

export function transferDeliveryEmail(link: string, code: string | null, sender: string, details: {
  note?: string | null;
  attachmentNames?: string[];
  portalOnly?: number;
  unlockEmail?: boolean;
  senderKey?: "delivered" | "manual";
  preview?: boolean;
} = {}) {
  const keyLabel = details.senderKey ? "Encryption key" : "Unlock code";
  const subject = details.unlockEmail ? `Your BriefLock ${keyLabel.toLowerCase()}` : "Encrypted files are ready in BriefLock";
  const heading = details.unlockEmail ? `Your ${keyLabel.toLowerCase()} is ready` : "Your encrypted files are ready";
  const mark = new URL("/brieflock-email-mark.png", link).toString();
  const unlockLink = new URL("/unlock-attachment", link).toString();
  const attachmentNames = details.attachmentNames ?? [];
  const instruction = details.senderKey === "delivered"
    ? details.unlockEmail
      ? "Enter this encryption key to open the files in BriefLock or unlock an attachment from the first email."
      : "These files use AES-256-GCM encryption. Sign in and accept the transfer to reveal the encryption key in BriefLock and receive it in a separate email."
    : details.senderKey === "manual"
    ? "These files use AES-256-GCM encryption. Ask the sender for the encryption key through a separate channel. To open the files in BriefLock, sign in and accept the transfer, then enter the key."
    : code ? details.unlockEmail
    ? "Use this code to open the files in BriefLock or unlock an attachment from the first email."
    : "Sign in and accept the transfer, then enter the code when you open a file."
    : "Sign in and accept the transfer to receive your unlock code in a second email.";
  const portalNote = details.portalOnly ? "Some files are available through the transfer link because they are view-only or too large to attach." : "";
  const hasUnlockLink = details.unlockEmail || (details.senderKey && attachmentNames.length > 0);
  const text = [
    `${sender} sent you encrypted files through BriefLock.`,
    details.note ? `Case instructions:\n${details.note}` : "",
    details.preview ? "Review the transfer: [link added when sent]" : `Review the transfer: ${link}`,
    attachmentNames.length ? `Encrypted attachments:\n${attachmentNames.join("\n")}` : "",
    instruction,
    portalNote,
    code ? `${keyLabel}: ${code}` : "",
    hasUnlockLink ? `Unlock an attachment: ${unlockLink}` : "",
  ].filter(Boolean).join("\n\n");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f5f7fb;color:#182438;font-family:Inter,'Segoe UI',Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background:#ffffff;border:1px solid #dfe6f0;border-radius:12px">
<tr><td style="padding:18px 24px;background:#0f172a;border-radius:11px 11px 0 0">
<table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="padding-right:10px"><img src="${escapeHtml(mark)}" alt="" width="36" height="36" style="display:block;border-radius:8px;background:#4f46e5"></td><td style="color:#ffffff;font-size:17px;font-weight:600;letter-spacing:-0.35px">BriefLock</td></tr></table>
</td></tr>
<tr><td style="padding:24px"><h1 style="margin:0 0 10px;font-size:26px;line-height:1.25;letter-spacing:-0.55px">${heading}</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#52637b"><strong style="color:#182438">${escapeHtml(sender)}</strong> sent you files. ${instruction}</p>
<table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#4f46e5" style="border-radius:8px"><a href="${escapeHtml(link)}" style="display:inline-block;padding:11px 16px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600">Review transfer</a></td></tr></table>
${details.note ? `<div style="margin-top:24px;border:1px solid #dfe6f0;border-radius:8px;padding:14px 16px"><strong style="font-size:14px">Case instructions</strong><p style="margin:6px 0 0;line-height:1.6;font-size:14px;color:#52637b">${escapeHtml(details.note).replace(/\r?\n/g, "<br>")}</p></div>` : ""}
${attachmentNames.length ? `<p style="margin:20px 0 0;font-size:14px;color:#52637b"><strong>Encrypted attachments</strong><br>${attachmentNames.map(escapeHtml).join("<br>")}</p>` : ""}
${portalNote ? `<p style="margin:14px 0 0;font-size:13px;color:#52637b">${portalNote}</p>` : ""}
${code ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:24px;background:#edf3ff;border:1px solid #dfe6f0;border-radius:8px"><tr><td style="padding:14px 16px"><div style="margin-bottom:6px;color:#182438;font-size:13px;font-weight:600">${keyLabel}</div><div style="color:#182438;font-family:'JetBrains Mono',Consolas,monospace;font-size:17px;word-break:break-all;white-space:pre-wrap">${escapeHtml(code)}</div></td></tr></table>` : ""}
${hasUnlockLink ? `<p style="margin:16px 0 0;font-size:14px"><a style="color:#4f46e5" href="${escapeHtml(unlockLink)}">Unlock an attachment</a></p>` : ""}
<p style="margin:16px 0 0;color:#52637b;font-size:13px;line-height:1.55">Use the account that received this email. ${details.senderKey ? "Keep your encryption key private." : "Keep your code private."}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
