// Webhook Payhip : à chaque paiement, on note l'achat (e-mail + palier) pour que la cliente
// puisse lire ses cartes sans clé, juste avec l'e-mail utilisé au paiement.
// Variables Netlify :
//   PAYHIP_API_KEY   : clé API Payhip (Settings → Developer) ; sert à vérifier la signature du webhook
//   PAYHIP_PRODUITS  : correspondance produit → palier, ex. "1:AbCd,3:EfGh,5:IjKl,9:MnOp" (clé produit = fin du lien payhip.com/b/XXXX)
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";

export function produits() {
  const m = {};
  (process.env.PAYHIP_PRODUITS || "").split(",").forEach(x => { const [p, k] = x.split(":"); if (p && k) m[k.trim()] = +p; });
  return m;
}

export default async function (req) {
  if (req.method !== "POST") return new Response("ok", { status: 200 });
  let d; try { d = await req.json(); } catch (e) { return new Response("corps", { status: 400 }); }

  const attendu = process.env.PAYHIP_API_KEY ? createHash("sha256").update(process.env.PAYHIP_API_KEY).digest("hex") : "";
  if (!attendu || d.signature !== attendu) return new Response("signature", { status: 401 });
  if (d.type !== "paid" || !d.email || !Array.isArray(d.items)) return new Response("ok", { status: 200 });

  const map = produits();
  const email = String(d.email).trim().toLowerCase();
  const store = getStore("achats");
  let n = 0;
  for (const it of d.items) {
    const palier = map[it.product_key];
    if (!palier) continue;
    const q = Math.max(1, parseInt(it.quantity || "1", 10) || 1);
    for (let i = 0; i < q; i++) {
      const id = `${email}/${d.id}-${it.product_key}-${i}`;
      await store.setJSON(id, { email, palier, transaction: d.id, produit: it.product_key, date: d.date || Math.floor(Date.now() / 1000), utilise: false });
      n++;
    }
  }
  return new Response(JSON.stringify({ ok: true, notes: n }), { status: 200, headers: { "Content-Type": "application/json" } });
}

export const config = { path: "/api/payhip" };
