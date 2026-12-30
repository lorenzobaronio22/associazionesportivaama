/**
 * Confirmation email copy for the project form. Kept out of the route module
 * so tracing and validation code stays readable.
 */

export const SITE_ORIGIN = "https://projects.associazionesportivaama.org";
export const EMAIL_SUBJECT = "Trasformazioni in Movimento: completa la tua iscrizione";

const FORM_URL = "https://forms.gle/PD3XP2pLDn9Mpw418";
const PRIVACY_URL = `${SITE_ORIGIN}/trasformazioni-in-movimento/privacy/`;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function emailText(name: string): string {
  return `Ciao ${name},
grazie per aver scelto Trasformazioni in Movimento.

Per partecipare dobbiamo creare il tuo profilo collegato alla tua tessera A.M.A., compila il form e procedi con il pagamento della quota di 25 € valida per 12 mesi:
(Ti bastano due minuti)
${FORM_URL}

Quando abbiamo verificato il pagamento, ti mandiamo il numero di tessera e i link alla rubrica Trasformazioni in Movimento. Di solito ci vogliono pochi giorni lavorativi.

Con la tessera A.M.A. hai:
• tutti gli appuntamenti online del cerchio
• la playlist con i cerchi passati, da rivedere quando vuoi
• il prezzo scontato per gli eventi dal vivo di marzo e settembre

Hai una domanda? Rispondi pure a questa email.
A presto nel cerchio,
Il team di A.M.A.
ASD Acqua in Movimento Academy APS`;
}

/**
 * HTML confirmation email. Table layout and inline styles keep it readable in
 * email clients; the logos are absolute PNG URLs served by the project site.
 */
export function emailHtml(name: string): string {
  const escapedName = escapeHtml(name);
  const headingFont = "'Baloo 2','Trebuchet MS',Arial,sans-serif";
  const tableAttrs = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
  const logoUrl = (file: string) => `${SITE_ORIGIN}/assets/${file}`;
  const footerLinkStyle = "color:#e8c37a;font-weight:600;text-decoration:underline";
  const bullets = [
    "tutti gli appuntamenti online del cerchio",
    "la playlist con i cerchi passati, da rivedere quando vuoi",
    "il prezzo scontato per gli eventi dal vivo di marzo e settembre",
  ];

  return [
    '<!doctype html>',
    '<html lang="it">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="x-apple-disable-message-reformatting">',
    '<meta name="color-scheme" content="light only">',
    `<title>${EMAIL_SUBJECT}</title>`,
    '<style>',
    "@import url('https://fonts.googleapis.com/css2?family=Baloo+2:wght@700;800&family=Poppins:wght@400;500;600&display=swap');",
    '@media only screen and (max-width:600px){.px{padding-left:18px!important;padding-right:18px!important}.card{padding:18px!important}.h1{font-size:30px!important}.price{font-size:32px!important}}',
    '</style>',
    '</head>',
    '<body bgcolor="#e9e4d8" style="margin:0;padding:0;background:#e9e4d8">',
    '<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">Compila il form e paga la quota: ti bastano due minuti.</div>',
    `<table ${tableAttrs} width="100%" bgcolor="#e9e4d8" style="border-collapse:collapse;background:#e9e4d8;font-family:'Poppins','Helvetica Neue',Arial,sans-serif;color:#1c373a">`,
    '<tr><td align="center" style="padding:32px 16px">',
    `<table ${tableAttrs} width="600" style="width:100%;max-width:600px;border-collapse:collapse;background:#f6f1e8;border-radius:20px">`,
    '<tr><td class="px" style="padding:12px 32px 0;font-size:12px;line-height:1.5;color:#6b7f7e;text-align:center">Compila il form e paga la quota: ti bastano due minuti.</td></tr>',
    '<tr><td class="px" bgcolor="#1c373a" style="background:#1c373a;padding:28px 32px 36px;color:#f3efe6;border-radius:20px 20px 0 0">',
    `<table ${tableAttrs}><tr>`,
    `<td style="padding-right:12px"><img src="${logoUrl("email-logo-trasformazioni.png")}" width="56" height="56" alt="Trasformazioni in Movimento" style="display:block;border:0"></td>`,
    `<td style="font-family:${headingFont};font-weight:700;font-size:18px;line-height:1.05;color:#f3efe6">Trasformazioni<br><span style="color:#e8c37a">in Movimento</span></td>`,
    '</tr></table>',
    `<p style="margin:28px 0 0;font-size:16px;line-height:1.5;color:#d5dedc">Ciao ${escapedName},</p>`,
    `<h1 class="h1" style="margin:6px 0 0;font-family:${headingFont};font-weight:800;font-size:40px;line-height:1.05;color:#f3efe6">Ci siamo quasi. <br><span style="color:#e8c37a">Manca solo la tua tessera.</span></h1>`,
    '<p style="margin:14px 0 0;font-size:16px;line-height:1.55;color:#d5dedc">Grazie per aver scelto Trasformazioni in Movimento.</p>',
    '</td></tr>',
    '<tr><td class="px" style="padding:28px 32px 8px">',
    `<table ${tableAttrs} width="100%"><tr><td class="card" bgcolor="#e8c37a" style="background:#e8c37a;border-radius:18px;padding:24px;color:#1c373a">`,
    '<p style="margin:0;font-size:15px;line-height:1.55">Per partecipare dobbiamo creare il tuo profilo collegato alla tua tessera A.M.A.: compila il form e procedi con il pagamento della quota.</p>',
    `<p style="margin:12px 0 0;font-size:15px;line-height:1.5"><b class="price" style="font-family:${headingFont};font-weight:800;font-size:40px;line-height:1.05">25 €</b>&nbsp; valida per 12 mesi</p>`,
    '<p style="margin:6px 0 18px;font-size:14px;line-height:1.5">Ti bastano due minuti.</p>',
    `<table ${tableAttrs} width="100%" style="border-collapse:separate"><tr><td align="center" bgcolor="#c4502e" style="background:#c4502e;border-radius:999px;padding:16px 24px;font-weight:600;font-size:17px;line-height:1.3"><a href="${FORM_URL}" style="display:inline-block;color:#ffffff;text-decoration:none;font-weight:600;font-size:17px;line-height:1.3">Compila il form e paga</a></td></tr></table>`,
    '</td></tr></table>',
    '</td></tr>',
    '<tr><td class="px" style="padding:22px 32px 0;font-size:15px;line-height:1.55">Quando abbiamo verificato il pagamento, ti mandiamo il numero di tessera e i link alla rubrica Trasformazioni in Movimento. Di solito ci vogliono pochi giorni lavorativi.</td></tr>',
    '<tr><td class="px" style="padding:22px 32px 0">',
    `<p style="margin:0;font-family:${headingFont};font-weight:800;font-size:24px;line-height:1.05">Con la tessera A.M.A. hai</p>`,
    `<table ${tableAttrs} width="100%" style="margin-top:8px">`,
    ...bullets.map((item) => `<tr><td width="22" valign="top" style="padding:5px 0;color:#c4502e;font-size:18px;line-height:1.3">•</td><td style="padding:5px 0;font-size:15px;line-height:1.5">${item}</td></tr>`),
    '</table>',
    '</td></tr>',
    '<tr><td class="px" style="padding:22px 32px 28px;font-size:15px;line-height:1.55">Hai una domanda? Rispondi pure a questa email.<br><br>A presto nel cerchio,<br><b>Il team di A.M.A.</b><br><span style="font-size:13px;color:#6b7f7e">ASD Acqua in Movimento Academy APS</span></td></tr>',
    '<tr><td class="px" bgcolor="#1c373a" style="background:#1c373a;padding:24px 32px;text-align:center;color:#d5dedc;font-size:12px;line-height:1.6;border-radius:0 0 20px 20px">',
    `<table ${tableAttrs} align="center" style="margin:0 auto 14px"><tr>`,
    `<td style="padding:0 10px"><img src="${logoUrl("email-logo-trasformazioni.png")}" width="44" height="44" alt="Trasformazioni in Movimento" style="display:block;border:0"></td>`,
    `<td style="padding:0 10px"><img src="${logoUrl("email-logo-ama-bianco.png")}" width="70" height="70" alt="A.M.A. – Acqua in Movimento Academy" style="display:block;border:0"></td>`,
    `<td style="padding:0 10px"><img src="${logoUrl("email-logo-csen.png")}" width="44" height="44" alt="Affiliata CSEN – Centro Sportivo Educativo Nazionale" style="display:block;border:0"></td>`,
    '</tr></table>',
    'Trasformazioni in Movimento è un format di<br>ASD Acqua in Movimento Academy APS<br>',
    `<a href="https://instagram.com/associazionesportivaama" style="${footerLinkStyle}">@associazionesportivaama</a><br>`,
    `<a href="mailto:associazionesportivaama.asd@gmail.com" style="${footerLinkStyle}">associazionesportivaama.asd@gmail.com</a><br>`,
    `<a href="${PRIVACY_URL}" style="${footerLinkStyle}">Informativa privacy</a>`,
    '</td></tr>',
    '</table>',
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('\n');
}
