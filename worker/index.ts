// API de tarot-sakura.com sur Cloudflare Workers.
//   /api/lecture, /api/payhip, /api/demande, /api/trace, /admin
// Secrets/variables (Settings → Variables and Secrets) : ANTHROPIC_API_KEY, ANTHROPIC_MODEL (facultatif), CLES_TEST,
//   PAYHIP_API_KEY, PAYHIP_PRODUITS ("1:AbCd,3:EfGh,5:IjKl,9:MnOp"), PAYHIP_SECRET_1/_3/_5/_9 (facultatif), ADMIN_CLE, ORIGINES (facultatif)
// Stockage : KV binding "KV".
import { consigneDebut, MODELES, PALIERS as PALIERS_, SYSTEME, fiche, consigneEtape, consigneResume } from "../server/consignes.js";
const PALIERS: Record<number, number[]> = PALIERS_ as Record<number, number[]>;

let kv: any; let ENV: Record<string, string> = {};
const env = (k: string) => ENV[k] || "";

function json(code: number, corps: unknown) {
  return new Response(JSON.stringify(corps), { status: code, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, "0")).join("");
}
// Bons cadeaux ("1:AbCd,3:EfGh,5:IjKl") et guidance imprimée (clé produit Payhip)
function produitsBons(): Record<string, number> {
  const m: Record<string, number> = {};
  (env("PAYHIP_BONS") || "").split(",").forEach(x => { const [p, k] = x.split(":"); if (p && k) m[k.trim()] = +p; });
  return m;
}
function nouveauBon() { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = "CADEAU-"; for (let i = 0; i < 8; i++) { s += A[Math.floor(Math.random() * A.length)]; if (i === 3) s += "-"; } return s; }
function produits(): Record<string, number> {
  const m: Record<string, number> = {};
  env("PAYHIP_PRODUITS").split(",").forEach(x => { const [p, k] = x.split(":"); if (p && k) m[k.trim()] = +p; });
  return m;
}
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

// ---------- achats (webhook Payhip) ----------
type Achat = { email: string; palier: number; transaction: string; produit: string; date: number; utilise: boolean; date_lecture?: number; code?: string };

async function webhookPayhip(req: Request) {
  let d: any; try { d = await req.json(); } catch { return new Response("corps", { status: 400 }); }
  const api = env("PAYHIP_API_KEY").trim();
  const signal = async (etat: string, extra: any = {}) => { try { await kv.put("signaux:" + Date.now(), JSON.stringify({ date: Math.floor(Date.now() / 1000), etat, type: d?.type, email: d?.email, champs: Object.keys(d || {}), items: Array.isArray(d?.items) ? d.items.map((i: any) => i.product_key) : [], metadata: d?.metadata ?? null, ...extra }), { expirationTtl: 30 * 86400 }); } catch { /* sans gravité */ } };
  if (!api || String(d.signature || "").trim().toLowerCase() !== await sha256(api)) {
    console.error("webhook refusé : signature ≠ sha256(PAYHIP_API_KEY)", "clé configurée :", api ? api.length + " caractères" : "absente", "champs reçus :", Object.keys(d || {}).join(","));
    await signal(api ? "refusé : la signature ne correspond pas à la clé API configurée" : "refusé : PAYHIP_API_KEY absente");
    return new Response("signature", { status: 401 });
  }
  if (d.type !== "paid" || !d.email || !Array.isArray(d.items)) return new Response("ok", { status: 200 });
  const map = produits(), bons = produitsBons(), imprimes = ((env("PAYHIP_IMPRIME") || "").split(",").map(x => x.trim()).filter(Boolean).reduce((acc: Record<string, string>, x) => { const i = x.indexOf(":"); if (i > 0) acc[x.slice(i + 1).trim()] = x.slice(0, i).trim(); else acc[x] = "A4"; return acc; }, {} as Record<string, string>)); const email = String(d.email).trim().toLowerCase(); let n = 0;
  // Code glissé par le site dans le lien de paiement (metadata[sakura]=…) : permet de retrouver l'achat sans e-mail
  const code = codeAchat(d);
  for (const it of d.items) {
    // Bon cadeau : on fabrique un code à usage unique, retrouvé par le site au retour (via le code sakura) et par l'acheteuse par e-mail
    if (bons[it.product_key]) {
      const bon = nouveauBon(), palierBon = bons[it.product_key];
      await kv.put("bons:" + bon, JSON.stringify({ code: bon, palier: palierBon, email, transaction: String(d.id), date: d.date || Math.floor(Date.now() / 1000), utilise: false, achat: code || undefined }));
      if (code) await kv.put("bon_par_achat:" + code, bon, { expirationTtl: 30 * 86400 });
      n++; continue;
    }
    // Guidance imprimée : on note la commande avec l'adresse telle que Payhip l'envoie, et le code de la lecture concernée
    if (imprimes[it.product_key]) {
      const adresse = d.shipping_address ?? d.address ?? d.shipping ?? null;
      await kv.put("imprimes:" + d.id + "-" + it.product_key, JSON.stringify({ email, transaction: String(d.id), date: d.date || Math.floor(Date.now() / 1000), lecture: code || "", adresse, nom: d.name ?? d.customer_name ?? "", format: String(it.variant_name ?? it.variant ?? it.variation ?? it.option ?? imprimes[it.product_key] ?? "").slice(0, 80), brut: JSON.stringify(d).slice(0, 2000), envoye: false }));
      n++; continue;
    }
    const palier = map[it.product_key]; if (!palier) continue;
    const q = Math.max(1, parseInt(it.quantity || "1", 10) || 1);
    for (let i = 0; i < q; i++) {
      const key = `achats:${email}:${d.id}-${it.product_key}-${i}`;
      const a: Achat = { email, palier, transaction: String(d.id), produit: it.product_key, date: d.date || Math.floor(Date.now() / 1000), utilise: false, code: code || undefined };
      await kv.put(key, JSON.stringify(a));
      if (code && n === 0) await kv.put("code:" + code, key, { expirationTtl: 30 * 86400 });
      n++;
    }
  }
  if (!code) console.log("webhook sans code", JSON.stringify(d).slice(0, 600));
  console.log("achat noté", email, n, code ? "code " + code : "");
  await signal(n ? ("accepté : " + n + " achat(s) noté(s)" + (code ? ", code du tirage reçu" : ", SANS code du tirage")) : "accepté mais aucun produit reconnu (vérifier PAYHIP_PRODUITS)", { code });
  return json(200, { ok: true, notes: n });
}

// Retrouve le code « sakura » dans le webhook, quelle que soit la façon dont Payhip le transmet
function codeAchat(d: any): string {
  let m = d.metadata ?? d.meta ?? d.custom ?? null;
  if (typeof m === "string") { try { m = JSON.parse(m); } catch { m = null; } }
  let v = m && typeof m === "object" ? (m.sakura ?? m["metadata[sakura]"]) : (d["metadata[sakura]"] ?? d.sakura);
  if (Array.isArray(v)) v = v[0];
  v = String(v || "").trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : "";
}
async function trouverAchatParCode(code: string, nCartes: number) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(code)) return { ok: false, raison: "aucun_achat" };
  const key = await kv.get("code:" + code, "text"); if (!key) return { ok: false, raison: "aucun_achat" };
  const a = await kv.get(key, "json") as Achat | null; if (!a) return { ok: false, raison: "aucun_achat" };
  if (a.utilise) return { ok: false, raison: "utilisee" };
  if (nCartes && !(PALIERS[a.palier] || []).includes(nCartes)) return { ok: false, raison: "palier", paliers: [a.palier] };
  return { ok: true, palier: a.palier, key, test: false };
}
async function trouverAchat(email: string, nCartes: number) {
  const achats: (Achat & { key: string })[] = [];
  const liste = await kv.list({ prefix: "achats:" + email + ":" });
  for (const k of liste.keys) { const a = await kv.get(k.name, "json") as Achat | null; if (a && !a.utilise) achats.push({ ...a, key: k.name }); }
  achats.sort((x, y) => (y.date || 0) - (x.date || 0));
  if (!achats.length) return { ok: false, raison: "aucun_achat" };
  const bon = nCartes ? achats.find(a => (PALIERS[a.palier] || []).includes(nCartes)) : achats[0];
  if (!bon) return { ok: false, raison: "palier", paliers: achats.map(a => a.palier) };
  return { ok: true, palier: bon.palier, key: bon.key, test: false };
}
async function marquerAchat(key: string) {
  const a = await kv.get(key, "json") as Achat | null; if (a) { a.utilise = true; a.date_lecture = Math.floor(Date.now() / 1000); await kv.put(key, JSON.stringify(a)); }
}

// ---------- clés de licence Payhip (secours) et clés de test ----------
async function verifierCle(cle: string) {
  if (/^CADEAU-/.test(cle)) {
    const b = await kv.get("bons:" + cle, "json") as any;
    if (!b) return { ok: false, raison: "inconnue" };
    if (b.utilise) return { ok: false, raison: "utilisee" };
    return { ok: true, palier: +b.palier, bon: cle, test: false };
  }
  for (const t of env("CLES_TEST").split(",").map(s => s.trim()).filter(Boolean)) {
    const [p, k] = t.split(":"); if (k && k.trim().toUpperCase() === cle && PALIERS[+p]) return { ok: true, palier: +p, test: true };
  }
  const secrets = Object.keys(PALIERS).map(p => [+p, env("PAYHIP_SECRET_" + p)] as [number, string]).filter(x => x[1]);
  if (!secrets.length) return { ok: false, raison: "inconnue" };
  for (const [p, s] of secrets) {
    const r = await fetch("https://payhip.com/api/v2/license/verify?license_key=" + encodeURIComponent(cle), { headers: { "product-secret-key": s } });
    let d: any = null; try { d = ((await r.json()) as any).data; } catch { d = null; }
    if (d && d.license_key) {
      if (d.enabled === false) return { ok: false, raison: "desactivee" };
      if ((d.uses || 0) >= 1) return { ok: false, raison: "utilisee" };
      return { ok: true, palier: p, secret: s, test: false };
    }
  }
  return { ok: false, raison: "inconnue" };
}
async function marquerUtilisee(cle: string, secret: string) {
  if (/^CADEAU-/.test(cle)) { const b = await kv.get("bons:" + cle, "json") as any; if (b) { b.utilise = true; b.date_lecture = Math.floor(Date.now() / 1000); await kv.put("bons:" + cle, JSON.stringify(b)); } return; }
  try { await fetch("https://payhip.com/api/v2/license/usage", { method: "PUT", headers: { "product-secret-key": secret, "Content-Type": "application/x-www-form-urlencoded" }, body: "license_key=" + encodeURIComponent(cle) }); } catch { /* sans gravité */ }
}

// ---------- écriture ----------
async function ecrireEtape(d: any, etape: string, index: number, deja: string) {
  const user = `${fiche(d)}\n\n=== Ce qui est déjà écrit (ne le répète pas, n'y reviens pas) ===\n${deja || "(rien encore)"}\n\n=== Consigne ===\n${consigneEtape(d, etape, index)}`;
  const modeles = env("ANTHROPIC_MODEL") ? [env("ANTHROPIC_MODEL"), ...MODELES] : MODELES;
  let derniere = "";
  for (const modele of modeles) {
    const r = await fetch((env("ANTHROPIC_URL") || "https://api.anthropic.com/v1/messages"), {
      method: "POST",
      headers: { "x-api-key": env("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({ model: modele, max_tokens: 4000, system: SYSTEME, messages: [{ role: "user", content: user }] }),
    });
    const brut = await r.text();
    let j: any = {}; try { j = JSON.parse(brut); } catch { j = {}; }
    const texte = Array.isArray(j.content) ? j.content.filter((c: any) => c && c.type === "text" && c.text).map((c: any) => c.text).join("\n").trim() : "";
    if (r.ok && texte) return texte;
    derniere = j.error?.message || ("HTTP " + r.status + (j.stop_reason ? " " + j.stop_reason : ""));
    console.error("anthropic", modele, derniere, brut.slice(0, 400));
    if (j.error?.type !== "not_found_error") break;
  }
  throw new Error(derniere || "modele");
}
async function appelModele(user: string, maxTokens: number, minCaracteres = 0) {
  const modeles = env("ANTHROPIC_MODEL") ? [env("ANTHROPIC_MODEL"), ...MODELES] : MODELES;
  let derniere = "";
  for (const modele of modeles) {
    for (let essai = 0; essai < 2; essai++) {
      const r = await fetch((env("ANTHROPIC_URL") || "https://api.anthropic.com/v1/messages"), {
        method: "POST",
        headers: { "x-api-key": env("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify({ model: modele, max_tokens: maxTokens, system: SYSTEME, messages: [{ role: "user", content: user }] }),
      });
      const brut = await r.text();
      let j: any = {}; try { j = JSON.parse(brut); } catch { j = {}; }
      const texte = Array.isArray(j.content) ? j.content.filter((c: any) => c && c.type === "text" && c.text).map((c: any) => c.text).join("\n").trim() : "";
      if (r.ok && texte && texte.length >= minCaracteres) return texte;
      derniere = j.error?.message || (r.ok ? ((texte ? "court:" : "vide:") + (j.stop_reason || "?")) : ("HTTP " + r.status));
      console.error("anthropic", modele, "essai", essai + 1, derniere, brut.slice(0, 400));
      if (!r.ok && j.error?.type === "not_found_error") break; // modèle inconnu : suivant
      if (!r.ok && r.status !== 529 && r.status !== 500 && r.status !== 503) break; // autre erreur : pas la peine d'insister
      // réponse vide ou surcharge : on réessaie une fois, puis on passe au modèle suivant
    }
  }
  throw new Error(derniere || "modele");
}
async function empreinte(d: any) {
  return (await sha256(d.cartes.map((c: any) => c.nom + (c.envers ? "r" : "")).join("|"))).slice(0, 24);
}

async function apiLecture(req: Request) {
  let d: any; try { d = await req.json(); } catch { return json(400, { erreur: "corps" }); }
  const cle = String(d.cle || "").trim().toUpperCase();
  const email = String(d.email || "").trim().toLowerCase();
  const code = String(d.achat || "").trim();
  const nCartes = Array.isArray(d.cartes) ? d.cartes.length : 0;

  if (d.action === "etape" && d.jeton) {
    const job = await kv.get("lectures:" + String(d.jeton), "json") as any;
    if (!job || job.empreinte !== await empreinte(d) || job.expire < Date.now()) return json(403, { erreur: "jeton" });
    try {
      const texte = await ecrireEtape(d, d.etape, d.index | 0, d.deja || "");
      if (d.etape === "finale") { job.fini = true; job.texte = (d.deja || "") + "\n\n" + texte; await kv.put("lectures:" + String(d.jeton), JSON.stringify(job), { expirationTtl: 7 * 86400 }); }
      return json(200, { ok: true, texte });
    } catch (e) { return json(502, { erreur: "ecriture", detail: String((e as Error).message || e).slice(0, 200) }); }
  }

  // Version « une page » d'une lecture livrée (à encadrer) : réservée au jeton de la lecture, ou à l'admin
  if (d.action === "resume") {
    const admin = env("ADMIN_CLE") && String(d.cle || "") === env("ADMIN_CLE");
    let texte = String(d.texte || "");
    if (!admin) {
      const job = await kv.get("lectures:" + String(d.jeton || ""), "json") as any;
      if (!job) return json(403, { erreur: "jeton" });
      if (!texte) texte = String(job.texte || "");
    }
    if (!texte || texte.length < 120 || !Array.isArray(d.cartes) || !d.cartes.length || !d.cartes.every((c: any) => c && c.nom && c.position)) return json(400, { erreur: "donnees" });
    d.tirage = String(d.tirage || "").slice(0, 60); d.prenom = String(d.prenom || "").slice(0, 40); d.question = String(d.question || "").slice(0, 600); d.contexte = String(d.contexte || "").slice(0, 1200);
    const cleR = "resumes:" + (await sha256(texte)).slice(0, 24);
    const deja = await kv.get(cleR, "json") as any;
    if (deja && deja.texte) return json(200, { ok: true, texte: deja.texte });
    try {
      const court = await appelModele(`${fiche(d)}\n\n${consigneResume(d, texte)}`, 2500);
      await kv.put(cleR, JSON.stringify({ texte: court, date: Date.now() }), { expirationTtl: 30 * 86400 });
      return json(200, { ok: true, texte: court });
    } catch (e) { return json(502, { erreur: "ecriture", detail: String((e as Error).message || e).slice(0, 200) }); }
  }

  // Début gratuit : l'ouverture et la première carte, écrites pour la personne, avant tout paiement.
  if (d.action === "debut") {
    if (!env("ANTHROPIC_API_KEY")) return json(500, { erreur: "config" });
    if (!Array.isArray(d.cartes) || !d.cartes.length || d.cartes.length > 10 || !d.cartes.every((c: any) => c && c.nom && c.position)) return json(400, { erreur: "donnees" });
    d.tirage = String(d.tirage || "").slice(0, 60); d.prenom = String(d.prenom || "").slice(0, 40); d.question = String(d.question || "").slice(0, 600).trim() || "Ce que les cartes ont à me dire en ce moment"; d.contexte = String(d.contexte || "").slice(0, 1200);
    const cleDebut = "debuts:" + await empreinte(d) + ":" + (await sha256(d.prenom.toLowerCase() + "|" + d.question.toLowerCase())).slice(0, 12);
    const deja = await kv.get(cleDebut, "json") as any;
    if (deja && deja.texte) return json(200, { ok: true, texte: deja.texte });
    // Limite par jour (heure UTC) : 8 débuts gratuits par appareil (identifiant gardé dans le navigateur) et 60 par connexion.
    // Sur mobile, beaucoup de personnes partagent la même adresse IP : la limite par connexion n'est qu'un garde-fou contre les abus.
    // Le compteur de l'appareil repart à zéro à chaque lecture payée. Aucune limite avec la clé admin.
    const ip = req.headers.get("cf-connecting-ip") || "?";
    const jour = new Date().toISOString().slice(0, 10);
    const appareil = typeof d.appareil === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(d.appareil) ? d.appareil : "";
    const cleIp = "quota:" + jour + ":ip:" + (await sha256(ip)).slice(0, 16);
    const cleApp = appareil ? "quota:" + jour + ":app:" + (await sha256(appareil)).slice(0, 16) : "";
    const admin = !!env("ADMIN_CLE") && typeof d.cle === "string" && d.cle === env("ADMIN_CLE");
    if (!admin) {
      const nIp = parseInt((await kv.get(cleIp)) || "0", 10);
      const nApp = cleApp ? parseInt((await kv.get(cleApp)) || "0", 10) : 0;
      if (nIp >= 60 || nApp >= 8) return json(429, { erreur: "quota" });
      await kv.put(cleIp, String(nIp + 1), { expirationTtl: 2 * 86400 });
      if (cleApp) await kv.put(cleApp, String(nApp + 1), { expirationTtl: 2 * 86400 });
    }
    try {
      let texte = "";
      try { texte = await appelModele(`${fiche(d)}\n\n${consigneDebut(d)}`, 900, 350); }
      catch (e1) { console.error("debut: consigne courte sans réponse, repli sur la carte 1", String((e1 as Error).message || e1)); texte = await ecrireEtape(d, "carte", 0, ""); }
      await kv.put(cleDebut, JSON.stringify({ texte, date: Date.now() }), { expirationTtl: 7 * 86400 });
      return json(200, { ok: true, texte });
    } catch (e) { return json(502, { erreur: "ecriture", detail: String((e as Error).message || e).slice(0, 200) }); }
  }

  let v: any;
  if (code) v = await trouverAchatParCode(code, nCartes);
  else if (email) { if (!EMAIL_RE.test(email)) return json(400, { erreur: "email" }); v = await trouverAchat(email, nCartes); }
  else { if (!cle || cle.length > 60) return json(400, { erreur: "cle" }); v = await verifierCle(cle); }
  if (!v.ok) return json(403, { erreur: v.raison, paliers: v.paliers });
  if (code && v.ok) { const a = await kv.get(v.key, "json") as Achat | null; if (a) d.email = a.email; }
  if (d.action === "verifier") return json(200, { ok: true, palier: v.palier });

  if (!env("ANTHROPIC_API_KEY")) return json(500, { erreur: "config" });
  if (!d.prenom || !d.question || !Array.isArray(d.cartes) || !PALIERS[v.palier].includes(d.cartes.length)) return json(400, { erreur: "donnees" });
  if (!d.cartes.every((c: any) => c && c.nom && c.position)) return json(400, { erreur: "donnees" });
  d.tirage = String(d.tirage || "").slice(0, 60); d.prenom = String(d.prenom).slice(0, 40); d.question = String(d.question).slice(0, 600); d.contexte = String(d.contexte || "").slice(0, 1200);

  if (d.action === "etape") {
    try {
      const cleDebut = "debuts:" + await empreinte(d) + ":" + (await sha256(String(d.prenom).toLowerCase() + "|" + String(d.question).toLowerCase())).slice(0, 12);
      const debut = await kv.get(cleDebut, "json") as any;
      const envoye = typeof d.debut === "string" && d.debut.length > 40 && d.debut.length < 2000 ? d.debut : "";
      const texte = (debut && debut.texte) ? debut.texte : envoye || await ecrireEtape(d, "carte", 0, "");
      const jeton = (await sha256(Math.random() + ":" + Date.now() + ":" + (email || cle))).slice(0, 32);
      await kv.put("lectures:" + jeton, JSON.stringify({ empreinte: await empreinte(d), prenom: d.prenom, question: d.question, tirage: d.tirage, email: (d.email || email) || null, cle: cle || null, date: Date.now(), expire: Date.now() + 2 * 3600 * 1000, fini: false }), { expirationTtl: 7 * 86400 });
      if (!v.test) { if (v.key) await marquerAchat(v.key); else await marquerUtilisee(cle, v.secret || ""); }
      try { if (typeof d.appareil === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(d.appareil)) await kv.delete("quota:" + new Date().toISOString().slice(0, 10) + ":app:" + (await sha256(d.appareil)).slice(0, 16)); } catch {}
      console.log("lecture commencée", d.tirage, "palier", v.palier, v.test ? "(test)" : "");
      return json(200, { ok: true, texte, jeton });
    } catch (e) { return json(502, { erreur: "ecriture", detail: String((e as Error).message || e).slice(0, 200) }); }
  }
  return json(400, { erreur: "action" });
}

// ---------- demandes gratuites et traces ----------
async function apiDemande(req: Request) {
  let d: any; try { d = await req.json(); } catch { return json(400, { erreur: "corps" }); }
  if (d["site-web"]) return json(200, { ok: true }); // pot de miel
  const prenom = String(d.prenom || "").trim().slice(0, 40), contact = String(d.contact || "").trim().slice(0, 120), question = String(d.question || "").trim().slice(0, 400);
  if (!prenom || !contact || !question || d.majeure !== "oui") return json(400, { erreur: "donnees" });
  const id = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14) + "-" + Math.random().toString(36).slice(2, 6);
  await kv.put("demandes:" + id, JSON.stringify({ id, date: Date.now(), prenom, reseau: String(d.reseau || "").slice(0, 20), contact, question, tirage: String(d.tirage || "").slice(0, 60), cartes: String(d.cartes || "").slice(0, 600), genre: String(d.genre || "").slice(0, 10), traitee: false }));
  console.log("demande gratuite", id, prenom);
  return json(200, { ok: true, id });
}
async function apiTrace(req: Request) {
  let d: any; try { d = await req.json(); } catch { return json(400, { erreur: "corps" }); }
  const id = String(d.reference || Date.now()).slice(0, 40) + "-" + Math.random().toString(36).slice(2, 5);
  await kv.put("traces:" + id, JSON.stringify({ id, date: Date.now(), achat: String(d.achat || "").slice(0, 64), options: (d.options && typeof d.options === "object") ? { couleur: String(d.options.couleur || "").slice(0, 20), de: String(d.options.de || "").slice(0, 40), annee: !!d.options.annee } : null, prenom: String(d.prenom || "").slice(0, 40), genre: String(d.genre || "").slice(0, 10), tirage: String(d.tirage || "").slice(0, 60), question: String(d.question || "").slice(0, 600), contexte: String(d.contexte || "").slice(0, 1200), cartes: String(d.cartes || "").slice(0, 800), lecture: String(d.lecture || "").slice(0, 12000), email: String(d.email || "").slice(0, 120), cle: String(d.cle || "").slice(0, 60) }));
  return json(200, { ok: true });
}

async function apiBon(req: Request) {
  let d: any; try { d = await req.json(); } catch { return json(400, { erreur: "corps" }); }
  const achat = String(d.achat || "").trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(achat)) return json(400, { erreur: "code" });
  const bon = await kv.get("bon_par_achat:" + achat);
  if (!bon) return json(404, { erreur: "aucun_bon" });
  const b = await kv.get("bons:" + bon, "json") as any;
  return json(200, { ok: true, code: bon, palier: b ? b.palier : null });
}
// Lecture livrée, pour la refaire en PDF (guidance imprimée) : réservé à l'admin
async function apiGuidance(url: URL) {
  const a = env("ADMIN_CLE"); if (!a || url.searchParams.get("cle") !== a) return json(403, { erreur: "acces" });
  const id = String(url.searchParams.get("id") || "");
  const t = await kv.get("traces:" + id, "json");
  if (!t) return json(404, { erreur: "introuvable" });
  return json(200, t);
}

// ---------- page privée ----------
function esc(s: unknown) { return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string)); }
async function admin(url: URL) {
  const a = env("ADMIN_CLE");
  if (!a || url.searchParams.get("cle") !== a) return new Response("Accès réservé.", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  async function tous(prefix: string) { const out: any[] = []; const l = await kv.list({ prefix }); for (const k of l.keys) { const v = await kv.get(k.name, "json"); if (v) out.push(v); } return out; }
  // Ajout d'un achat à la main (signal Payhip perdu) : ?ajouter=1&email=…&palier=1
  let note = "";
  if (url.searchParams.get("ajouter")) {
    const email = String(url.searchParams.get("email") || "").trim().toLowerCase(), palier = +(url.searchParams.get("palier") || 0);
    if (EMAIL_RE.test(email) && PALIERS[palier]) {
      const id = "manuel-" + Date.now().toString(36);
      await kv.put(`achats:${email}:${id}`, JSON.stringify({ email, palier, transaction: id, produit: "manuel", date: Math.floor(Date.now() / 1000), utilise: false }));
      // On revient sur la page sans les paramètres, pour qu'un rechargement ne recrée pas l'achat
      return new Response(null, { status: 303, headers: { Location: url.pathname + "?cle=" + encodeURIComponent(a) + "&note=" + encodeURIComponent("Achat ajouté : " + email + ", palier " + palier) } });
    } else note = `<p style="background:#6a2a2a;padding:10px 14px;border-radius:10px">E-mail ou palier invalide.</p>`;
  }
  // Contrôle de la clé API Payhip : on appelle l'API Payhip avec la clé ; une clé fausse est refusée
  let etatCle = "non configurée";
  const apiKey = env("PAYHIP_API_KEY").trim();
  if (apiKey) {
    try {
      const r = await fetch("https://payhip.com/api/v2/license/verify?product_link=x&license_key=x", { headers: { "payhip-api-key": apiKey } });
      const t = await r.text();
      etatCle = (r.status === 401 || r.status === 403 || /api key|unauthori|invalid key/i.test(t)) ? "REFUSÉE par Payhip (recopie la clé de Payhip → Developer, puis Save et Deploy)" : "acceptée par Payhip (HTTP " + r.status + ")";
    } catch (e) { etatCle = "impossible à vérifier (" + String(e).slice(0, 80) + ")"; }
  }
  if (url.searchParams.get("note")) note = `<p style="background:#2a5a3a;padding:10px 14px;border-radius:10px">${esc(url.searchParams.get("note") || "")}</p>`;
  const signaux = (await tous("signaux:")).sort((x: any, y: any) => y.date - x.date).slice(0, 10);
  const demandes = await tous("demandes:"), traces = await tous("traces:"), achats = await tous("achats:"), bonsL = await tous("bons:"), imprimes = await tous("imprimes:");
  bonsL.sort((x: any, y: any) => (y.date || 0) - (x.date || 0)); imprimes.sort((x: any, y: any) => (y.date || 0) - (x.date || 0));
  const traceParAchat = (c: string) => traces.find((t: any) => t.achat && t.achat === c);
  demandes.sort((x, y) => y.date - x.date); traces.sort((x, y) => y.date - x.date); achats.sort((x, y) => (y.date || 0) - (x.date || 0));
  const dt = (t: number) => new Date(t).toLocaleString("fr-FR", { timeZone: "Europe/Paris" });
  const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Tarot Sakura · coulisses</title>
<style>body{font:15px/1.5 system-ui;margin:0;padding:18px;background:#150c2b;color:#f6efe6}h1,h2{font-weight:600}section{margin-bottom:28px}article{background:rgba(255,255,255,.06);border-radius:12px;padding:12px 14px;margin:10px 0;white-space:pre-wrap}small{color:#bfb2d9}b{color:#e8bd63}details summary{cursor:pointer;color:#f6a9c6}</style>
<h1>Coulisses · Tarot Sakura</h1>${note}
<section><h2>Réglages</h2><p>Clé API Payhip : <strong>${esc(etatCle)}</strong> · Produits : ${esc(Object.entries(produits()).map(([k, v]) => k + "→" + v).join(", ") || "aucun")} · Bons : ${esc(Object.entries(produitsBons()).map(([k, v]) => k + "→" + v).join(", ") || "aucun")} · Imprimé : ${esc(env("PAYHIP_IMPRIME") || "aucun")}</p></section>
<section><h2>Derniers signaux Payhip (${signaux.length})</h2>${signaux.length ? signaux.map((g: any) => `<article><b>${esc(g.etat)}</b> · ${esc(g.type || "?")} · ${esc(g.email || "")} · ${esc(dt(g.date * 1000))}<br><small>champs : ${esc((g.champs || []).join(", "))}${g.metadata ? " · metadata : " + esc(JSON.stringify(g.metadata)) : ""}</small></article>`).join("") : "<p>Aucun pour l'instant.</p>"}</section>
<section><h2>Ajouter un achat à la main</h2><small>Si le signal Payhip s'est perdu : l'e-mail de la commande (Payhip → Customers) et la formule.</small>
<form method="get" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><input type="hidden" name="cle" value="${esc(a)}"><input type="hidden" name="ajouter" value="1"><input name="email" type="email" placeholder="e-mail de l'acheteuse" required style="padding:8px;border-radius:8px;border:1px solid #666;min-width:260px"><select name="palier" style="padding:8px;border-radius:8px"><option value="1">1 carte (2 €)</option><option value="3">3 cartes (3 €)</option><option value="5">5 cartes (5 €)</option><option value="9">7 ou 10 cartes (9 €)</option></select><button style="padding:8px 14px;border-radius:8px;border:0;background:#e8bd63;font-weight:600">Ajouter</button></form></section>
<section><h2>Demandes de lecture gratuite (${demandes.length})</h2>${demandes.map(d => `<article><b>${esc(d.prenom)}</b> · ${esc(d.reseau)} <b>${esc(d.contact)}</b> · <small>${dt(d.date)}</small>\n${esc(d.tirage)} — ${esc(d.cartes)}\n<i>« ${esc(d.question)} »</i></article>`).join("") || "<small>Aucune pour l'instant.</small>"}</section>
<section><h2>Guidances imprimées à envoyer (${imprimes.length})</h2>${imprimes.map((i: any) => { const t = traceParAchat(i.lecture); return `<article><b>${esc(i.nom || i.email)}</b> · ${esc(i.email)} · <small>${dt((i.date || 0) * 1000)}</small>${i.format ? ` · <b>Format : ${esc(i.format)}</b>` : ""}\nAdresse : ${esc(typeof i.adresse === "string" ? i.adresse : JSON.stringify(i.adresse || "(voir Payhip → Orders)"))}\n${t ? `Guidance : <b>${esc(t.prenom)}</b> · ${esc(t.tirage)} · couleur ${esc((t.options || {}).couleur || "violet")} · <a href="https://tarot-sakura.com/lecture.html?guidance=${encodeURIComponent(t.id)}&cle=${encodeURIComponent(a)}" style="color:#e8bd63">ouvrir / PDF</a>` : "Guidance : non retrouvée (code " + esc(i.lecture || "absent") + ") — chercher dans les lectures livrées"}</article>`; }).join("") || "<small>Aucune</small>"}</section>
<section><h2>Bons cadeaux (${bonsL.length})</h2>${bonsL.map((b: any) => `<article><b>${esc(b.code)}</b> · ${b.palier} carte(s) · ${esc(b.email)} · ${b.utilise ? "utilisé" : "<b>pas encore utilisé</b>"} · <small>${dt((b.date || 0) * 1000)}</small></article>`).join("") || "<small>Aucun</small>"}</section>
<section><h2>Achats Payhip (${achats.length})</h2>${achats.map(a => `<article>${esc(a.email)} · palier ${a.palier} · ${a.utilise ? "lecture faite" : "<b>pas encore lue</b>"} · <small>${dt((a.date || 0) * 1000)}</small></article>`).join("") || "<small>Aucun pour l'instant.</small>"}</section>
<section><h2>Lectures livrées (${traces.length})</h2>${traces.map(t => `<details><summary><b>${esc(t.prenom)}</b> · ${esc(t.tirage)} · <small>${dt(t.date)}</small> · ${esc(t.email || t.cle)}</summary><article><i>« ${esc(t.question)} »</i>\n${esc(t.cartes)}\n\n${esc(t.lecture)}</article></details>`).join("") || "<small>Aucune pour l'instant.</small>"}</section>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}


// ---------- routage + CORS ----------
function origineOk(req: Request) {
  const o = req.headers.get("Origin") || "";
  const liste = (env("ORIGINES") || "https://tarot-sakura.com,https://www.tarot-sakura.com,https://cindy-342.github.io,http://localhost:8000").split(",").map(s => s.trim());
  return liste.includes(o) ? o : "";
}
function cors(res: Response, origine: string) {
  const h = new Headers(res.headers);
  if (origine) { h.set("Access-Control-Allow-Origin", origine); h.set("Vary", "Origin"); }
  h.set("Access-Control-Allow-Methods", "POST, GET, OPTIONS"); h.set("Access-Control-Allow-Headers", "Content-Type");
  return new Response(res.body, { status: res.status, headers: h });
}

export default {
  async fetch(req: Request, e: any): Promise<Response> {
    kv = e.KV; ENV = e;
    const url = new URL(req.url); const p = url.pathname; const origine = origineOk(req);
    if (req.method === "OPTIONS") return cors(new Response(null, { status: 204 }), origine);
    let res: Response;
    if (p === "/api/lecture" && req.method === "POST") res = await apiLecture(req);
    else if (p === "/api/payhip" && req.method === "POST") res = await webhookPayhip(req);
    else if (p === "/api/demande" && req.method === "POST") res = await apiDemande(req);
    else if (p === "/api/trace" && req.method === "POST") res = await apiTrace(req);
    else if (p === "/api/bon" && req.method === "POST") res = await apiBon(req);
    else if (p === "/api/guidance") res = await apiGuidance(url);
    else if (p === "/admin") res = await admin(url);
    else if (p === "/" || p === "") res = new Response("Tarot Sakura · API 🌸", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    else res = json(404, { erreur: "introuvable" });
    return cors(res, origine);
  },
};
