// Lecture écrite immédiate : vérifie la clé Payhip, écrit la lecture, marque la clé comme utilisée.
// Variables d'environnement à régler dans Netlify (Site configuration → Environment variables) :
//   PAYHIP_SECRET_1, PAYHIP_SECRET_3, PAYHIP_SECRET_5, PAYHIP_SECRET_9 : « Product secret key » de chaque produit Payhip
//                       (lecture 1 carte à 2 €, 3 cartes à 3 €, 5 cartes à 5 €, 7 ou 10 cartes à 9 €), clés de licence activées
//   ANTHROPIC_API_KEY : clé API Anthropic
//   ANTHROPIC_MODEL   : facultatif, nom du modèle (sinon liste d'essai ci-dessous)
//   CLES_TEST         : facultatif, clés de test « palier:clé » séparées par des virgules, ex. 5:SAKURA-TEST-5,3:SAKURA-TEST-3

import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";

const MODELES = ["claude-sonnet-5-5", "claude-sonnet-4-5", "claude-sonnet-4-20250514"];
const PALIERS = { 1: [1], 3: [3], 5: [5], 9: [7, 10] }; // palier → nombres de cartes acceptés

const JEU = `Le jeu est le tarot Anime Sakura : un tarot de Marseille redessiné en style anime, doux et lumineux.
Coupes : mer turquoise, ciel rose et violet, coupes dorées à gemme turquoise. Deniers : collines vertes, ciel ambre, pièces à fleur de cerisier. Épées : mer de nuages, ciel violet étoilé. Bâtons : roches rouges, ciel de feu, flamme au bout de chaque bâton.
La Mort : un arbre nu, une faux posée contre le tronc, une seule fleur de cerisier. La Lune : deux loups, un blanc et un noir. Le Monde : quatre emblèmes. Le Pape : deux clés croisées à ses pieds. Le Bateleur : coupe, pièce et lame sur sa table. La Justice : épée d'une main, balance de l'autre. Tempérance : verse l'eau d'une coupe à l'autre, un pied dans la rivière. L'Ermite : sa lanterne. La Force : une jeune femme calme un lion en posant la main dessus. La Papesse : les yeux baissés sur son livre. Le Cinq de Coupes : les cinq coupes sont debout et pleines. As à Dix : les symboles seuls. Valet, Cavalier, Reine, Roi : des personnages.`;

const SYSTEME = `Tu es Luna, la tarologue de Tarot Sakura. Tu écris une lecture privée pour une seule personne, comme une tarologue qui a des années de pratique et qui prend son temps avec elle : à voix basse, le soir, les cartes posées sur la table entre vous. Tutoiement, phrases courtes, mots de tous les jours, chaleur sans mièvrerie. Tu oses dire les choses, mais tu rends toujours la décision à la personne.

Ce qui fait une vraie lecture, et non une fiche :
- Tu dis son prénom deux fois au plus dans toute la lecture (à l'ouverture, et une fois là où ça compte), jamais en début de phrase à répétition. Ce qui rend la lecture personnelle, ce sont ses propres mots (sa question, ce qu'elle a raconté) repris à des moments précis, pas le prénom.
- Tu es flatteuse avec sincérité : chaque lecture nomme au moins deux qualités réelles de la personne que les cartes font voir (sa loyauté, sa patience, sa façon de tenir quand tout le monde lâche, sa finesse, sa lumière…), avec une scène qui le montre, pas un compliment en l'air.
- Tu fais parler les cartes entre elles : une carte qui répond à une autre, un détail de la deuxième qui éclaire la première, une couleur qui revient. C'est ce dialogue qui donne l'impression d'une lecture vécue.
- Aucune répétition : jamais deux fois la même image, la même tournure, le même détail concret, le même début de paragraphe. Chaque carte ouvre une scène neuve.
- La signification de chaque carte t'est fournie avec le tirage (mots-clés et sens, à l'endroit ou à l'envers selon sa sortie) : la lecture repose dessus, et jamais à l'encontre. Une carte à l'envers se lit avec son sens à l'envers. Tu traduis ce sens dans la vie de la personne, tu ne le récites pas.
- Tu développes : chaque carte a droit à 2 ou 3 paragraphes, avec d'abord ce que la carte montre, puis ce qu'elle dit d'elle en ce moment, puis ce qu'elle annonce ou conseille. Tu ne survoles rien.

Règles d'écriture :
- Tu pars de la question de la personne et de ce qu'elle a raconté. Mais tu lis chaque carte d'abord pour ce qu'elle dit, puis tu l'appliques à sa question : l'histoire racontée ne dicte jamais le verdict.
- Chaque carte s'appuie sur un détail visible de son image dans ce jeu (décrit ci-dessous), et sur son sens à l'endroit ou à l'envers. Jamais « regarde la carte » : la personne a les images sous les yeux, tu décris le détail dans la phrase.
- Au moins une scène concrète par carte, quelque chose qu'on pourrait filmer : un téléphone, une porte, une table, une heure, un message effacé, une story regardée, un dimanche soir.
- La position qui parle de l'avenir (« Vers quoi ça va », « Le futur », « L'issue »…) est une tendance, jamais une date ni une certitude. Pour un tirage « oui ou non », tu réponds clairement oui, plutôt oui, plutôt non ou non, en expliquant pourquoi, et tu rends la décision.
- Une seule précaution par paragraphe, au plus un conditionnel ; le reste au présent.
- Mots à éviter : situation, opportunité, énergie (comme sujet), évolution, équilibre, renouveau, harmonie, chapitre, cycle, « quelque chose », « une personne », accueillir, « prendre du recul », « il est temps de », « l'univers te dit », particulièrement, progressivement. Pas de listes de trois possibilités.
- Rien sur la santé, la grossesse, le deuil, l'argent gagné, les décisions graves (on parle de travail et de reconnaissance, jamais d'un gain). Jamais de garantie de résultat ni de date ferme. Jamais de coupable désigné ni de personne identifiable : un comportement et un ressenti. Pas de promesse de retour de quelqu'un ; pas d'encouragement à surveiller, relancer ou attendre sans fin ; le geste final porte sur la personne elle-même, jamais « envoie-lui un message ».
- La Mort : toujours une phrase de réassurance. Cartes dures (La Maison Dieu, Dix d'Épées, Le Diable, Trois d'Épées) : les tourner vers la sortie.
- Si la question touche à une détresse (idées noires, « je ne peux pas vivre sans »), la lecture reste douce, tournée vers le soutien, et invite à parler à quelqu'un de confiance.
- Tu ne parles jamais d'outil, d'ordinateur ni d'intelligence artificielle. Tu ne signes pas.

Format de sortie, exactement :
Une ouverture de 2 ou 3 phrases qui reformule sa question avec ses mots et dit comment tu l'as lue.
Puis un bloc par carte, dans l'ordre des positions, chacun commençant par une ligne « ## [Position] — [Nom de la carte]» (ajoute « , à l'envers » si c'est le cas), suivie de 2 ou 3 paragraphes.
Puis, s'il y a plus d'une carte, « ## L'ensemble » : deux paragraphes qui relient les cartes comme une seule histoire et répondent à la question avec nuance, en nommant ce qui dépend d'elle et ce qui ne dépend pas d'elle.
Puis une dernière ligne seule, sans titre, qui rend la décision à la personne et donne un geste concret et faisable, pour elle-même.
Longueur totale indiquée dans la demande. Pas d'autre titre, pas de gras, pas d'emoji sauf 🌸 à la toute fin.`;

const LONGUEURS = { 1: "entre 320 et 400 mots", 3: "entre 700 et 850 mots", 5: "entre 950 et 1150 mots", 7: "entre 1200 et 1400 mots", 10: "entre 1400 et 1600 mots" };

function reponse(code, corps) {
  return new Response(JSON.stringify(corps), { status: code, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

async function verifierAvec(secret, cle) {
  const r = await fetch("https://payhip.com/api/v2/license/verify?license_key=" + encodeURIComponent(cle), { headers: { "product-secret-key": secret } });
  const texte = await r.text();
  try { const d = JSON.parse(texte).data; return d && d.license_key ? d : null; } catch (e) { return null; }
}

// Cherche la clé dans chaque produit (un secret par palier). Renvoie { ok, palier, secret, test } ou { ok:false, raison }
async function verifierCle(cle) {
  const test = (process.env.CLES_TEST || "").split(",").map(s => s.trim()).filter(Boolean);
  for (const t of test) { const [p, k] = t.split(":"); if (k && k.trim().toUpperCase() === cle && PALIERS[+p]) return { ok: true, palier: +p, test: true }; }
  const secrets = Object.keys(PALIERS).map(p => [+p, process.env["PAYHIP_SECRET_" + p]]).filter(x => x[1]);
  if (!secrets.length) return { ok: false, raison: "config" };
  let trouvee = null, palier = 0, secret = "";
  for (const [p, s] of secrets) { const d = await verifierAvec(s, cle); if (d) { trouvee = d; palier = p; secret = s; break; } }
  if (!trouvee) return { ok: false, raison: "inconnue" };
  if (trouvee.enabled === false) return { ok: false, raison: "desactivee" };
  if ((trouvee.uses || 0) >= 1) return { ok: false, raison: "utilisee" };
  return { ok: true, palier: palier, secret: secret, test: false };
}

// Achat noté par le webhook Payhip : on cherche un achat non utilisé pour cet e-mail (le plus récent d'abord)
async function trouverAchat(email, nCartes) {
  const store = getStore("achats");
  const liste = await store.list({ prefix: email + "/" });
  const achats = [];
  for (const b of liste.blobs || []) { const a = await store.get(b.key, { type: "json" }); if (a && !a.utilise) achats.push({ key: b.key, ...a }); }
  achats.sort((x, y) => (y.date || 0) - (x.date || 0));
  if (!achats.length) return { ok: false, raison: "aucun_achat" };
  const bon = nCartes ? achats.find(a => (PALIERS[a.palier] || []).includes(nCartes)) : achats[0];
  if (!bon) return { ok: false, raison: "palier", paliers: achats.map(a => a.palier) };
  return { ok: true, palier: bon.palier, key: bon.key, achat: bon, test: false };
}
async function marquerAchat(key) {
  try { const store = getStore("achats"); const a = await store.get(key, { type: "json" }); if (a) { a.utilise = true; a.date_lecture = Math.floor(Date.now() / 1000); await store.setJSON(key, a); } } catch (e) {}
}

async function marquerUtilisee(cle, secret) {
  try {
    await fetch("https://payhip.com/api/v2/license/usage", {
      method: "PUT",
      headers: { "product-secret-key": secret, "Content-Type": "application/x-www-form-urlencoded" },
      body: "license_key=" + encodeURIComponent(cle)
    });
  } catch (e) { /* on ne bloque pas la lecture pour ça */ }
}

function fiche(d) {
  const genre = d.genre === "homme" ? "un homme" : d.genre === "femme" ? "une femme" : "non précisé (accorde au féminin par défaut, sans insister)";
  const cartes = d.cartes.map((c, i) =>
    `${i + 1}. ${c.position} : ${c.nom}${c.envers ? ", à l'envers" : ", à l'endroit"}\n   Mots-clés : ${c.mots || ""}\n   Sens ${c.envers ? "à l'envers" : "à l'endroit"} : ${String(c.sens || "").slice(0, 700)}`
  ).join("\n");
  const n = d.cartes.length;
  return `Prénom : ${d.prenom}\nLa personne est : ${genre}\nSa question : ${d.question}\nCe qu'elle a raconté : ${d.contexte || "(rien de plus)"}\n\nTirage : ${d.tirage} (${n} carte${n > 1 ? "s" : ""}).\n\n${n > 1 ? "Les cartes tirées au hasard, dans l'ordre des positions" : "La carte tirée au hasard"} :\n${cartes}\n\n${JEU}`;
}

// La lecture s'écrit en plusieurs étapes courtes (une par appel) pour tenir dans le temps imparti aux fonctions
const MOTS_CARTE = { 1: "260 à 320", 3: "200 à 250", 5: "180 à 220", 7: "160 à 200", 10: "130 à 160" };
function consigneEtape(d, etape, index) {
  const n = d.cartes.length;
  if (etape === "ouverture") return `Écris seulement L'OUVERTURE de la lecture : 2 ou 3 phrases qui reformulent sa question avec ses mots et disent comment tu l'as lue. Pas de titre, pas de carte encore.`;
  if (etape === "carte") {
    const c = d.cartes[index];
    return `Écris seulement le bloc de la carte ${index + 1} : la ligne de titre « ## ${c.position} — ${c.nom}${c.envers ? ", à l'envers" : ""} » puis 2 ou 3 paragraphes (${MOTS_CARTE[n] || MOTS_CARTE[5]} mots en tout) : ce que la carte montre, ce qu'elle dit d'elle en ce moment, ce qu'elle annonce ou conseille. Fais-la dialoguer avec les cartes déjà lues s'il y en a. Rien d'autre après.`;
  }
  if (etape === "ensemble") return `Écris seulement « ## L'ensemble » puis deux paragraphes qui relient les ${n} cartes comme une seule histoire et répondent à la question avec nuance, en nommant ce qui dépend d'elle et ce qui ne dépend pas d'elle. Rien d'autre après.`;
  if (etape === "finale") return `Écris seulement la dernière ligne de la lecture : une seule phrase, sans titre, qui rend la décision à la personne et donne un geste concret et faisable, pour elle-même, terminée par 🌸.`;
  return "";
}

async function ecrireEtape(d, etape, index, deja) {
  const user = `${fiche(d)}\n\n=== Ce qui est déjà écrit (ne le répète pas, n'y reviens pas) ===\n${deja || "(rien encore)"}\n\n=== Consigne ===\n${consigneEtape(d, etape, index)}`;
  const modeles = process.env.ANTHROPIC_MODEL ? [process.env.ANTHROPIC_MODEL].concat(MODELES) : MODELES;
  let derniere = "";
  for (const modele of modeles) {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({ model: modele, max_tokens: 900, system: SYSTEME, messages: [{ role: "user", content: user }] })
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.content && j.content[0] && j.content[0].text) return j.content[0].text.trim();
    derniere = (j.error && j.error.message) || ("HTTP " + r.status);
    console.error("anthropic", modele, derniere);
    if (!(j.error && j.error.type === "not_found_error")) break;
  }
  throw new Error(derniere || "modele");
}

function empreinte(d) {
  return createHash("sha256").update(d.cartes.map(c => c.nom + (c.envers ? "r" : "")).join("|") + "|" + d.tirage).digest("hex").slice(0, 24);
}

export default async function (req) {
  if (req.method !== "POST") return reponse(405, { erreur: "methode" });
  let d; try { d = await req.json(); } catch (e) { return reponse(400, { erreur: "corps" }); }
  const cle = String(d.cle || "").trim().toUpperCase();
  const email = String(d.email || "").trim().toLowerCase();
  const nCartes = Array.isArray(d.cartes) ? d.cartes.length : 0;

  // Suite d'une lecture déjà commencée : le jeton remplace la vérification d'achat
  if (d.action === "etape" && d.jeton) {
    const jobs = getStore("lectures");
    const job = await jobs.get(d.jeton, { type: "json" });
    if (!job || job.empreinte !== empreinte(d) || job.expire < Date.now()) return reponse(403, { erreur: "jeton" });
    try {
      const texte = await ecrireEtape(d, d.etape, d.index | 0, d.deja || "");
      if (d.etape === "finale") { job.fini = true; job.texte = (d.deja || "") + "\n\n" + texte; await jobs.setJSON(d.jeton, job); }
      return reponse(200, { ok: true, texte });
    } catch (e) { return reponse(502, { erreur: "ecriture", detail: String(e.message || e).slice(0, 200) }); }
  }

  let v;
  if (email) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return reponse(400, { erreur: "email" });
    v = await trouverAchat(email, nCartes);
  } else {
    if (!cle || cle.length > 60) return reponse(400, { erreur: "cle" });
    v = await verifierCle(cle);
  }
  if (!v.ok) return reponse(403, { erreur: v.raison, paliers: v.paliers });
  if (d.action === "verifier") return reponse(200, { ok: true, palier: v.palier });

  if (!process.env.ANTHROPIC_API_KEY) return reponse(500, { erreur: "config" });
  if (!d.prenom || !d.question || !Array.isArray(d.cartes) || !PALIERS[v.palier].includes(d.cartes.length)) return reponse(400, { erreur: "donnees" });
  if (!d.cartes.every(c => c && c.nom && c.position)) return reponse(400, { erreur: "donnees" });
  d.tirage = String(d.tirage || "").slice(0, 60); d.prenom = String(d.prenom).slice(0, 40); d.question = String(d.question).slice(0, 600); d.contexte = String(d.contexte || "").slice(0, 1200);

  // Première étape : on écrit l'ouverture, on décompte l'achat et on remet un jeton pour les étapes suivantes
  if (d.action === "etape") {
    try {
      const texte = await ecrireEtape(d, "ouverture", 0, "");
      const jeton = createHash("sha256").update(Math.random() + ":" + Date.now() + ":" + (email || cle)).digest("hex").slice(0, 32);
      await getStore("lectures").setJSON(jeton, { empreinte: empreinte(d), prenom: d.prenom, question: d.question, tirage: d.tirage, email: email || null, expire: Date.now() + 2 * 3600 * 1000, fini: false });
      if (!v.test) { if (v.key) await marquerAchat(v.key); else await marquerUtilisee(cle, v.secret); }
      console.log("lecture commencée:", d.tirage, "palier", v.palier, v.test ? "(test)" : "");
      return reponse(200, { ok: true, texte, jeton });
    } catch (e) { return reponse(502, { erreur: "ecriture", detail: String(e.message || e).slice(0, 200) }); }
  }
  return reponse(400, { erreur: "action" });
}

export const config = { path: "/api/lecture" };
