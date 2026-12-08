// Serveur du site tarot-sakura.com sur Deno Deploy : fichiers du site + API.
//   /api/lecture  : lecture écrite payante (vérification de l'achat, écriture par étapes)
//   /api/payhip   : webhook Payhip (note chaque achat : e-mail + palier)
//   /api/demande  : demande de lecture gratuite (formulaire sous le tirage)
//   /api/trace    : copie de chaque lecture livrée
//   /admin        : page privée pour lire les demandes et les lectures (clé ADMIN_CLE)
// Variables d'environnement : ANTHROPIC_API_KEY, ANTHROPIC_MODEL (facultatif), CLES_TEST,
//   PAYHIP_API_KEY, PAYHIP_PRODUITS ("1:AbCd,3:EfGh,5:IjKl,9:MnOp"), PAYHIP_SECRET_1/_3/_5/_9 (facultatif, clés de licence), ADMIN_CLE
import { MODELES, PALIERS as PALIERS_, SYSTEME, fiche, consigneEtape } from "./server/consignes.js";
const PALIERS: Record<number, number[]> = PALIERS_ as Record<number, number[]>;

const kv = await Deno.openKv();
const env = (k: string) => Deno.env.get(k) || "";

function json(code: number, corps: unknown) {
  return new Response(JSON.stringify(corps), { status: code, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, "0")).join("");
}
function produits(): Record<string, number> {
  const m: Record<string, number> = {};
  env("PAYHIP_PRODUITS").split(",").forEach(x => { const [p, k] = x.split(":"); if (p && k) m[k.trim()] = +p; });
  return m;
}
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

// ---------- achats (webhook Payhip) ----------
type Achat = { email: string; palier: number; transaction: string; produit: string; date: number; utilise: boolean; date_lecture?: number };

async function webhookPayhip(req: Request) {
  let d: any; try { d = await req.json(); } catch { return new Response("corps", { status: 400 }); }
  const api = env("PAYHIP_API_KEY");
  if (!api || d.signature !== await sha256(api)) return new Response("signature", { status: 401 });
  if (d.type !== "paid" || !d.email || !Array.isArray(d.items)) return new Response("ok", { status: 200 });
  const map = produits(); const email = String(d.email).trim().toLowerCase(); let n = 0;
  for (const it of d.items) {
    const palier = map[it.product_key]; if (!palier) continue;
    const q = Math.max(1, parseInt(it.quantity || "1", 10) || 1);
    for (let i = 0; i < q; i++) {
      const a: Achat = { email, palier, transaction: String(d.id), produit: it.product_key, date: d.date || Math.floor(Date.now() / 1000), utilise: false };
      await kv.set(["achats", email, `${d.id}-${it.product_key}-${i}`], a); n++;
    }
  }
  console.log("achat noté", email, n);
  return json(200, { ok: true, notes: n });
}

async function trouverAchat(email: string, nCartes: number) {
  const achats: (Achat & { key: Deno.KvKey })[] = [];
  for await (const e of kv.list<Achat>({ prefix: ["achats", email] })) if (e.value && !e.value.utilise) achats.push({ ...e.value, key: e.key });
  achats.sort((x, y) => (y.date || 0) - (x.date || 0));
  if (!achats.length) return { ok: false, raison: "aucun_achat" };
  const bon = nCartes ? achats.find(a => (PALIERS[a.palier] || []).includes(nCartes)) : achats[0];
  if (!bon) return { ok: false, raison: "palier", paliers: achats.map(a => a.palier) };
  return { ok: true, palier: bon.palier, key: bon.key, test: false };
}
async function marquerAchat(key: Deno.KvKey) {
  const a = (await kv.get<Achat>(key)).value; if (a) { a.utilise = true; a.date_lecture = Math.floor(Date.now() / 1000); await kv.set(key, a); }
}

// ---------- clés de licence Payhip (secours) et clés de test ----------
async function verifierCle(cle: string) {
  for (const t of env("CLES_TEST").split(",").map(s => s.trim()).filter(Boolean)) {
    const [p, k] = t.split(":"); if (k && k.trim().toUpperCase() === cle && PALIERS[+p]) return { ok: true, palier: +p, test: true };
  }
  const secrets = Object.keys(PALIERS).map(p => [+p, env("PAYHIP_SECRET_" + p)] as [number, string]).filter(x => x[1]);
  if (!secrets.length) return { ok: false, raison: "inconnue" };
  for (const [p, s] of secrets) {
    const r = await fetch("https://payhip.com/api/v2/license/verify?license_key=" + encodeURIComponent(cle), { headers: { "product-secret-key": s } });
    let d: any = null; try { d = (await r.json()).data; } catch { d = null; }
    if (d && d.license_key) {
      if (d.enabled === false) return { ok: false, raison: "desactivee" };
      if ((d.uses || 0) >= 1) return { ok: false, raison: "utilisee" };
      return { ok: true, palier: p, secret: s, test: false };
    }
  }
  return { ok: false, raison: "inconnue" };
}
async function marquerUtilisee(cle: string, secret: string) {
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
      body: JSON.stringify({ model: modele, max_tokens: 900, system: SYSTEME, messages: [{ role: "user", content: user }] }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (r.ok && j.content?.[0]?.text) return String(j.content[0].text).trim();
    derniere = j.error?.message || ("HTTP " + r.status);
    console.error("anthropic", modele, derniere);
    if (j.error?.type !== "not_found_error") break;
  }
  throw new Error(derniere || "modele");
}
async function empreinte(d: any) {
  return (await sha256(d.cartes.map((c: any) => c.nom + (c.envers ? "r" : "")).join("|") + "|" + d.tirage)).slice(0, 24);
}

async function apiLecture(req: Request) {
  let d: any; try { d = await req.json(); } catch { return json(400, { erreur: "corps" }); }
  const cle = String(d.cle || "").trim().toUpperCase();
  const email = String(d.email || "").trim().toLowerCase();
  const nCartes = Array.isArray(d.cartes) ? d.cartes.length : 0;

  if (d.action === "etape" && d.jeton) {
    const job = (await kv.get<any>(["lectures", String(d.jeton)])).value;
    if (!job || job.empreinte !== await empreinte(d) || job.expire < Date.now()) return json(403, { erreur: "jeton" });
    try {
      const texte = await ecrireEtape(d, d.etape, d.index | 0, d.deja || "");
      if (d.etape === "finale") { job.fini = true; job.texte = (d.deja || "") + "\n\n" + texte; await kv.set(["lectures", String(d.jeton)], job); }
      return json(200, { ok: true, texte });
    } catch (e) { return json(502, { erreur: "ecriture", detail: String((e as Error).message || e).slice(0, 200) }); }
  }

  let v: any;
  if (email) { if (!EMAIL_RE.test(email)) return json(400, { erreur: "email" }); v = await trouverAchat(email, nCartes); }
  else { if (!cle || cle.length > 60) return json(400, { erreur: "cle" }); v = await verifierCle(cle); }
  if (!v.ok) return json(403, { erreur: v.raison, paliers: v.paliers });
  if (d.action === "verifier") return json(200, { ok: true, palier: v.palier });

  if (!env("ANTHROPIC_API_KEY")) return json(500, { erreur: "config" });
  if (!d.prenom || !d.question || !Array.isArray(d.cartes) || !PALIERS[v.palier].includes(d.cartes.length)) return json(400, { erreur: "donnees" });
  if (!d.cartes.every((c: any) => c && c.nom && c.position)) return json(400, { erreur: "donnees" });
  d.tirage = String(d.tirage || "").slice(0, 60); d.prenom = String(d.prenom).slice(0, 40); d.question = String(d.question).slice(0, 600); d.contexte = String(d.contexte || "").slice(0, 1200);

  if (d.action === "etape") {
    try {
      const texte = await ecrireEtape(d, "ouverture", 0, "");
      const jeton = (await sha256(Math.random() + ":" + Date.now() + ":" + (email || cle))).slice(0, 32);
      await kv.set(["lectures", jeton], { empreinte: await empreinte(d), prenom: d.prenom, question: d.question, tirage: d.tirage, email: email || null, cle: cle || null, date: Date.now(), expire: Date.now() + 2 * 3600 * 1000, fini: false });
      if (!v.test) { if (v.key) await marquerAchat(v.key); else await marquerUtilisee(cle, v.secret); }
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
  await kv.set(["demandes", id], { id, date: Date.now(), prenom, reseau: String(d.reseau || "").slice(0, 20), contact, question, tirage: String(d.tirage || "").slice(0, 60), cartes: String(d.cartes || "").slice(0, 600), genre: String(d.genre || "").slice(0, 10), traitee: false });
  console.log("demande gratuite", id, prenom);
  return json(200, { ok: true, id });
}
async function apiTrace(req: Request) {
  let d: any; try { d = await req.json(); } catch { return json(400, { erreur: "corps" }); }
  const id = String(d.reference || Date.now()).slice(0, 40) + "-" + Math.random().toString(36).slice(2, 5);
  await kv.set(["traces", id], { id, date: Date.now(), prenom: String(d.prenom || "").slice(0, 40), genre: String(d.genre || "").slice(0, 10), tirage: String(d.tirage || "").slice(0, 60), question: String(d.question || "").slice(0, 600), contexte: String(d.contexte || "").slice(0, 1200), cartes: String(d.cartes || "").slice(0, 800), lecture: String(d.lecture || "").slice(0, 12000), email: String(d.email || "").slice(0, 120), cle: String(d.cle || "").slice(0, 60) });
  return json(200, { ok: true });
}

// ---------- page privée ----------
function esc(s: unknown) { return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string)); }
async function admin(url: URL) {
  const a = env("ADMIN_CLE");
  if (!a || url.searchParams.get("cle") !== a) return new Response("Accès réservé.", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const demandes: any[] = []; for await (const e of kv.list({ prefix: ["demandes"] })) demandes.push(e.value);
  const traces: any[] = []; for await (const e of kv.list({ prefix: ["traces"] })) traces.push(e.value);
  const achats: any[] = []; for await (const e of kv.list({ prefix: ["achats"] })) achats.push(e.value);
  demandes.sort((x, y) => y.date - x.date); traces.sort((x, y) => y.date - x.date); achats.sort((x, y) => (y.date || 0) - (x.date || 0));
  const dt = (t: number) => new Date(t).toLocaleString("fr-FR", { timeZone: "Europe/Paris" });
  const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Tarot Sakura · coulisses</title>
<style>body{font:15px/1.5 system-ui;margin:0;padding:18px;background:#150c2b;color:#f6efe6}h1,h2{font-weight:600}section{margin-bottom:28px}article{background:rgba(255,255,255,.06);border-radius:12px;padding:12px 14px;margin:10px 0;white-space:pre-wrap}small{color:#bfb2d9}b{color:#e8bd63}details summary{cursor:pointer;color:#f6a9c6}</style>
<h1>Coulisses · Tarot Sakura</h1>
<section><h2>Demandes de lecture gratuite (${demandes.length})</h2>${demandes.map(d => `<article><b>${esc(d.prenom)}</b> · ${esc(d.reseau)} <b>${esc(d.contact)}</b> · <small>${dt(d.date)}</small>\n${esc(d.tirage)} — ${esc(d.cartes)}\n<i>« ${esc(d.question)} »</i></article>`).join("") || "<small>Aucune pour l'instant.</small>"}</section>
<section><h2>Achats Payhip (${achats.length})</h2>${achats.map(a => `<article>${esc(a.email)} · palier ${a.palier} · ${a.utilise ? "lecture faite" : "<b>pas encore lue</b>"} · <small>${dt((a.date || 0) * 1000)}</small></article>`).join("") || "<small>Aucun pour l'instant.</small>"}</section>
<section><h2>Lectures livrées (${traces.length})</h2>${traces.map(t => `<details><summary><b>${esc(t.prenom)}</b> · ${esc(t.tirage)} · <small>${dt(t.date)}</small> · ${esc(t.email || t.cle)}</summary><article><i>« ${esc(t.question)} »</i>\n${esc(t.cartes)}\n\n${esc(t.lecture)}</article></details>`).join("") || "<small>Aucune pour l'instant.</small>"}</section>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

// ---------- routage ----------
Deno.serve(async (req) => {
  const url = new URL(req.url);
  const p = url.pathname;
  if (p === "/api/lecture" && req.method === "POST") return apiLecture(req);
  if (p === "/api/payhip" && req.method === "POST") return webhookPayhip(req);
  if (p === "/api/demande" && req.method === "POST") return apiDemande(req);
  if (p === "/api/trace" && req.method === "POST") return apiTrace(req);
  if (p === "/admin") return admin(url);
  if (p.startsWith("/api/")) return json(405, { erreur: "methode" });
  if (p === "/lecture") return Response.redirect(new URL("/lecture.html", url), 301);
  if (p.startsWith("/server/") || p.startsWith("/netlify/") || p === "/main.ts" || p === "/deno.json" || p === "/netlify.toml" || p === "/package.json") return new Response("Not found", { status: 404 });
  return servirFichier(p);
});

// ---------- fichiers du site ----------
const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json", xml: "application/xml", txt: "text/plain; charset=utf-8", webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", svg: "image/svg+xml", ico: "image/x-icon", woff2: "font/woff2", woff: "font/woff", pdf: "application/pdf", webmanifest: "application/manifest+json" };
async function servirFichier(chemin: string) {
  let rel = decodeURIComponent(chemin).replace(/\/+$/, "");
  if (rel === "" ) rel = "/index.html";
  if (rel.includes("..") || rel.includes("\0")) return new Response("Not found", { status: 404 });
  const candidats = [rel, rel + ".html", rel + "/index.html"];
  for (const c of candidats) {
    try {
      const st = await Deno.stat("." + c); if (!st.isFile) continue;
      const ext = c.split(".").pop()!.toLowerCase();
      const type = TYPES[ext] || "application/octet-stream";
      const f = await Deno.open("." + c, { read: true });
      const cache = ext === "html" ? "public, max-age=0, must-revalidate" : "public, max-age=86400";
      return new Response(f.readable, { headers: { "Content-Type": type, "Cache-Control": cache, "Content-Length": String(st.size) } });
    } catch { /* suivant */ }
  }
  try { const f = await Deno.readFile("404.html"); return new Response(f, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } }); }
  catch { return new Response("Not found", { status: 404 }); }
}
