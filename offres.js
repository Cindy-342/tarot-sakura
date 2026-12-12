// Offres de lecture écrite immédiate : un produit Payhip par palier.
var OFFRES = {
  // Adresse de l'API (Cloudflare Worker). Vide = même site.
  api: "https://tarot-sakura-api.tarot-sakura.workers.dev",
  paliers: {
    1: { prix: 2, nom: "Lecture 1 carte",  lien: "https://payhip.com/b/MouU0", tirages: ["jour", "ouinon", "annee1"] },
    3: { prix: 3, nom: "Lecture 3 cartes", lien: "https://payhip.com/b/GCxaq", tirages: ["temps", "amour", "annee3"] },
    5: { prix: 3, nom: "Lecture 5 cartes", lien: "https://payhip.com/b/ZzoqC", tirages: ["croix", "prive", "annee5"] },
    9: { prix: 9, nom: "Lecture 7 ou 10 cartes", lien: "https://payhip.com/b/yhgD3", tirages: ["retour", "celtique"] }
  },
  // Bons cadeaux (guidance 2027 payée d'avance + 1 € pour le bon) : un produit Payhip par format. Liens à remplir quand les produits existent.
  bons: { 1: { prix: 3, lien: "https://payhip.com/b/1dCIU" }, 3: { prix: 4, lien: "https://payhip.com/b/ZGVtN" }, 5: { prix: 6, lien: "https://payhip.com/b/FfBEl" } },
  // Guidance imprimée, France uniquement (port ajouté par Payhip au paiement)
  imprime: { prix: 10, lien: "https://payhip.com/b/mJ9fX", prixPetit: 7, lienPetit: "https://payhip.com/b/Iy0QH" }, // lien = grand format A4, lienPetit = 13x18 (vide tant que le produit n'existe pas)
  // Jusqu'à cette date, la Guidance 2027 est en tête de l'accueil
  anneeEnTete: "2027-02-01",
  // Lecture en vidéo, vendue en message privé (pas de clé, pas de page)
  video: { prix: 5, lien: "https://payhip.com/b/DgHNn" }
};
// Identifiant anonyme de l'appareil, gardé dans le navigateur : sert seulement à compter les débuts gratuits par appareil plutôt que par connexion.
function idAppareil(){
  try{ var v=localStorage.getItem("ts_appareil"); if(v && /^[A-Za-z0-9_-]{8,64}$/.test(v)) return v;
    var A="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789", r=""; for(var i=0;i<20;i++) r+=A[Math.floor(Math.random()*A.length)];
    localStorage.setItem("ts_appareil", r); return r; }catch(e){ return ""; }
}
function api(chemin){ var b=(OFFRES.api&&OFFRES.api.indexOf("http")===0)? OFFRES.api.replace(/\/$/,"") : ""; return b+chemin; }
function offrePour(idTirage){
  for(var k in OFFRES.paliers){ if(OFFRES.paliers[k].tirages.indexOf(idTirage)>=0) return { palier:+k, prix:OFFRES.paliers[k].prix, nom:OFFRES.paliers[k].nom, lien:OFFRES.paliers[k].lien }; }
  return null;
}

// Écrit une lecture en plusieurs appels courts (chaque carte, l'ensemble, la phrase finale).
// corps : { cle|email, prenom, genre, question, contexte, tirage, cartes[] } ; surTexte(texteComplet, enCours) ; retourne une promesse du texte final.
function lireParEtapes(corps, surTexte, surEtat){
  var n=corps.cartes.length, texte="", jeton="";
  var etapes=[];
  for(var i=0;i<n;i++) etapes.push({etape:"carte", index:i});
  if(n>1) etapes.push({etape:"ensemble"});
  etapes.push({etape:"finale"});
  function appel(e){
    var c={}; for(var k in corps) c[k]=corps[k];
    c.action="etape"; c.appareil=idAppareil(); c.etape=e.etape; c.index=e.index||0; c.deja=texte; if(jeton) c.jeton=jeton;
    return fetch(api("/api/lecture"),{ method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(c) })
      .then(function(r){ return r.json().catch(function(){ return {}; }).then(function(j){
        if(!r.ok){ var err=new Error(j.erreur||"http"); err.detail=(j.erreur||"")+" "+(j.detail||"")+" (HTTP "+r.status+")"; throw err; }
        return j;
      }); });
  }
  function suite(i){
    if(i>=etapes.length) return Promise.resolve(texte);
    if(surEtat) surEtat(etapes[i], i, etapes.length);
    return appel(etapes[i]).then(function(j){
      if(j.jeton){ jeton=j.jeton; try{ window.dernierJeton=jeton; }catch(e){} }
      texte = texte ? texte+"\n\n"+(j.texte||"") : (j.texte||"");
      if(surTexte) surTexte(texte, i<etapes.length-1);
      return suite(i+1);
    });
  }
  return suite(0);
}
