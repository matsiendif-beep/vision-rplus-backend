// ── auth/password-reset.ts ──────────────────────────────────
//  « Mot de passe oublié » sans table supplémentaire :
//  le lien contient un jeton signé avec une clé qui dépend du
//  mot de passe actuel (son empreinte argon2). Dès que le mot de
//  passe change, tous les liens déjà envoyés deviennent invalides :
//  chaque lien ne sert donc qu'une fois. Durée de validité : 1 h.
// ─────────────────────────────────────────────────────────────

export const RESET_PURPOSE     = 'pwd-reset';
export const RESET_TOKEN_TTL   = '1h';
export const RESET_GENERIC_MESSAGE =
  'Si un compte existe avec cet email, vous allez recevoir un lien pour choisir un nouveau mot de passe. Pensez à regarder dans les spams.';

/** Clé de signature du lien : change avec le mot de passe. */
export function resetSecret(jwtSecret: string, passwordHash: string): string {
  return `${jwtSecret}:${RESET_PURPOSE}:${passwordHash}`;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function resetEmail(firstName: string, url: string) {
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#f5f6fa;font-family:Segoe UI,Arial,sans-serif;color:#334155">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden">
<tr><td style="background:#1a2744;padding:20px 28px;color:#fff;font-weight:800;font-size:20px">Vision R<span style="color:#e07b2a">+</span></td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:1.6">
<p>Bonjour ${esc(firstName)},</p>
<p>Vous avez demandé à réinitialiser le mot de passe de votre compte Vision R+.</p>
<p style="margin:28px 0"><a href="${url}" style="background:#e07b2a;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600;display:inline-block">Choisir un nouveau mot de passe</a></p>
<p style="font-size:13px;color:#64748b">Ce lien est valable 1 heure et ne fonctionne qu'une fois. Si vous n'êtes pas à l'origine de cette demande, ignorez cet email : votre mot de passe reste inchangé.</p>
<p style="margin-top:28px">L'équipe Vision R+<br><span style="color:#94a3b8">contact@visionrplus.com</span></p></td></tr>
</table></td></tr></table></body></html>`;
  const text = `Bonjour ${firstName},\n\nVous avez demandé à réinitialiser le mot de passe de votre compte Vision R+.\nChoisissez un nouveau mot de passe ici (lien valable 1 heure, utilisable une seule fois) :\n${url}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez cet email.\n\nL'équipe Vision R+ — contact@visionrplus.com`;
  return { subject: 'Réinitialisation de votre mot de passe Vision R+', html, text };
}
