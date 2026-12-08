// Offres de lecture écrite immédiate : un produit Payhip par palier.
// Remplacer les liens « A_COMPLETER » par les liens des produits Payhip (payhip.com/b/XXXX) dès qu'ils existent.
var OFFRES = {
  // Adresse de l'API (Cloudflare Worker). Vide = même site.
  api: "https://tarot-sakura-api.tarot-sakura.workers.dev",
  paliers: {
    1: { prix: 2, nom: "Lecture 1 carte",  lien: "A_COMPLETER", tirages: ["jour", "ouinon"] },
    3: { prix: 3, nom: "Lecture 3 cartes", lien: "A_COMPLETER", tirages: ["temps", "amour"] },
    5: { prix: 5, nom: "Lecture 5 cartes", lien: "A_COMPLETER", tirages: ["croix", "prive"] },
    9: { prix: 9, nom: "Lecture 7 ou 10 cartes", lien: "A_COMPLETER", tirages: ["retour", "celtique"] }
  },
  // Lecture en vidéo, vendue en message privé (pas de clé, pas de page)
  video: { prix: 5, lien: "https://payhip.com/b/DgHNn" }
};
function api(chemin){ var b=(OFFRES.api&&OFFRES.api.indexOf("http")===0)? OFFRES.api.replace(/\/$/,"") : ""; return b+chemin; }
function offrePour(idTirage){
  for(var k in OFFRES.paliers){ if(OFFRES.paliers[k].tirages.indexOf(idTirage)>=0) return { palier:+k, prix:OFFRES.paliers[k].prix, nom:OFFRES.paliers[k].nom, lien:OFFRES.paliers[k].lien }; }
  return null;
}

// Écrit une lecture en plusieurs appels courts (ouverture, chaque carte, l'ensemble, la phrase finale).
// corps : { cle|email, prenom, genre, question, contexte, tirage, cartes[] } ; surTexte(texteComplet, enCours) ; retourne une promesse du texte final.
function lireParEtapes(corps, surTexte, surEtat){
  var n=corps.cartes.length, texte="", jeton="";
  var etapes=[{etape:"ouverture"}];
  for(var i=0;i<n;i++) etapes.push({etape:"carte", index:i});
  if(n>1) etapes.push({etape:"ensemble"});
  etapes.push({etape:"finale"});
  function appel(e){
    var c={}; for(var k in corps) c[k]=corps[k];
    c.action="etape"; c.etape=e.etape; c.index=e.index||0; c.deja=texte; if(jeton) c.jeton=jeton;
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
      if(j.jeton) jeton=j.jeton;
      texte = texte ? texte+"\n\n"+(j.texte||"") : (j.texte||"");
      if(surTexte) surTexte(texte, i<etapes.length-1);
      return suite(i+1);
    });
  }
  return suite(0);
}
