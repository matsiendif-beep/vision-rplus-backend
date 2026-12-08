// ── companies/member-emails.ts ──────────────────────────────
//  Emails d'invitation à travailler sur un dossier (fonctions pures).
// ─────────────────────────────────────────────────────────────

export const ROLE_LABELS: Record<string, string> = {
  admin:     'administrateur (tout, y compris inviter d\'autres personnes)',
  comptable: 'comptable (saisie, imports, états et déclarations)',
  lecture:   'lecture seule (consulter et exporter, sans rien modifier)',
};

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function layout(body: string) {
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#f5f6fa;font-family:Segoe UI,Arial,sans-serif;color:#334155">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden">
<tr><td style="background:#1a2744;padding:20px 28px;color:#fff;font-weight:800;font-size:20px">Vision R<span style="color:#e07b2a">+</span></td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:1.6">${body}
<p style="margin-top:28px">L'équipe Vision R+<br><span style="color:#94a3b8">contact@visionrplus.com</span></p></td></tr>
</table></td></tr></table></body></html>`;
}

const button = (url: string, label: string) =>
  `<p style="margin:28px 0"><a href="${url}" style="background:#e07b2a;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600;display:inline-block">${label}</a></p>`;

/** Le destinataire a déjà un compte : il accepte depuis l'application. */
export function invitationEmail(p: { firstName: string; inviter: string; company: string; role: string; url: string }) {
  const role = ROLE_LABELS[p.role] ?? p.role;
  const html = layout(`<p>Bonjour ${esc(p.firstName)},</p>
<p><b>${esc(p.inviter)}</b> vous invite à travailler sur le dossier <b>${esc(p.company)}</b> dans Vision R+, avec le rôle ${esc(role)}.</p>
${button(p.url, 'Voir l\'invitation')}
<p style="font-size:13px;color:#64748b">Vous pourrez accepter ou refuser. Si vous ne connaissez pas cette personne, ignorez simplement cet email.</p>`);
  const text = `Bonjour ${p.firstName},\n\n${p.inviter} vous invite à travailler sur le dossier ${p.company} dans Vision R+, avec le rôle ${role}.\nVoir l'invitation : ${p.url}\n\nSi vous ne connaissez pas cette personne, ignorez cet email.\n\nL'équipe Vision R+ — contact@visionrplus.com`;
  return { subject: `${p.inviter} vous invite sur le dossier ${p.company}`, html, text };
}

/** Le destinataire n'a pas encore de compte : il le crée, puis l'invitation est renvoyée. */
export function signupInvitationEmail(p: { inviter: string; company: string; url: string }) {
  const html = layout(`<p>Bonjour,</p>
<p><b>${esc(p.inviter)}</b> souhaite travailler avec vous sur le dossier <b>${esc(p.company)}</b> dans Vision R+, le logiciel de comptabilité SYSCOHADA et PCG France.</p>
<p>Créez votre compte gratuit avec <b>cette adresse email</b>, puis prévenez ${esc(p.inviter)} : il pourra vous ajouter au dossier en un clic.</p>
${button(p.url, 'Créer mon compte gratuit')}
<p style="font-size:13px;color:#64748b">Si vous ne connaissez pas cette personne, ignorez simplement cet email.</p>`);
  const text = `Bonjour,\n\n${p.inviter} souhaite travailler avec vous sur le dossier ${p.company} dans Vision R+.\nCréez votre compte gratuit avec cette adresse email : ${p.url}\nPuis prévenez ${p.inviter}, qui pourra vous ajouter au dossier.\n\nL'équipe Vision R+ — contact@visionrplus.com`;
  return { subject: `${p.inviter} vous invite à rejoindre Vision R+`, html, text };
}
