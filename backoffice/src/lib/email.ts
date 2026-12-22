import "server-only";

const RESEND_API_URL = "https://api.resend.com/emails";

// Expéditeur vérifié chez Resend. EMAIL_FROM reste la valeur de référence,
// mais une adresse dont le domaine n'est pas vérifié fait répondre 403 et
// l'email disparaît sans bruit : vécu côté Edge Functions avec un « e »
// manquant (dimz-copilot.com au lieu de dimz-copilote.com). D'où le repli
// ci-dessous, plutôt que l'ancien défaut onboarding@resend.dev, qui n'était
// de toute façon pas une adresse à nous.
const EXPEDITEUR_VERIFIE = "DIMZ - Mon Copilote Auto <contact@dimz-copilote.com>";

// Domaine stable du back-office en production. En dur ici plutôt qu'en
// variable d'environnement : VERCEL_URL change à chaque déploiement, et des
// liens envoyés par email (suivi client, retour de paiement Stripe) doivent
// rester valides après le déploiement suivant.
const PRODUCTION_APP_URL = "https://back.dimz-copilote.com";

/** Base URL publique du back-office, pour construire des liens absolus dans les emails. */
export function getAppUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_ENV === "production") return PRODUCTION_APP_URL;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
  /**
   * Adresse à laquelle le destinataire répondra s'il clique sur « Répondre ».
   * Sans elle, sa réponse part vers EMAIL_FROM, qui n'est pas forcément une
   * boîte relevée — une réponse perdue étant pire qu'une réponse absente.
   */
  replyTo?: string;
  attachments?: { filename: string; content: string }[]; // content en base64
}

/**
 * Envoie un email via l'API Resend (appel HTTP direct, sans SDK, pour ne
 * dépendre d'aucun package supplémentaire). Ne lève jamais d'exception :
 * un email qui échoue ne doit jamais casser le flux qui l'a déclenché
 * (soumission de formulaire, action du back-office...).
 */
export async function sendEmail(params: SendEmailParams): Promise<{ ok: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("RESEND_API_KEY manquante : email non envoyé.");
    return { ok: false, error: "Service d'email non configuré (RESEND_API_KEY manquante)." };
  }

  const poster = (from: string) =>
    fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: params.to,
        reply_to: params.replyTo,
        subject: params.subject,
        html: params.html,
        attachments: params.attachments,
      }),
    });

  try {
    const configure = process.env.EMAIL_FROM?.trim();
    let res = await poster(configure || EXPEDITEUR_VERIFIE);

    // 403 = expéditeur refusé (domaine non vérifié chez Resend). On réessaie
    // une fois depuis l'expéditeur vérifié plutôt que de perdre l'email.
    if (res.status === 403 && configure && configure !== EXPEDITEUR_VERIFIE) {
      console.error(
        "Expéditeur EMAIL_FROM refusé par Resend (403), repli sur l'expéditeur vérifié:",
        await res.text().catch(() => "")
      );
      res = await poster(EXPEDITEUR_VERIFIE);
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error("Échec envoi email Resend:", res.status, body);
      return { ok: false, error: `Erreur d'envoi (${res.status})` };
    }
    return { ok: true };
  } catch (err) {
    console.error("Échec envoi email:", err);
    return { ok: false, error: "Erreur réseau lors de l'envoi de l'email." };
  }
}
