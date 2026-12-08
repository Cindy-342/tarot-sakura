// Offres de lecture écrite immédiate : un produit Payhip par palier.
// Remplacer les liens « A_COMPLETER » par les liens des produits Payhip (payhip.com/b/XXXX) dès qu'ils existent.
var OFFRES = {
  paliers: {
    1: { prix: 2, nom: "Lecture 1 carte",  lien: "A_COMPLETER", tirages: ["jour", "ouinon"] },
    3: { prix: 3, nom: "Lecture 3 cartes", lien: "A_COMPLETER", tirages: ["temps", "amour"] },
    5: { prix: 5, nom: "Lecture 5 cartes", lien: "A_COMPLETER", tirages: ["croix", "prive"] },
    9: { prix: 9, nom: "Lecture 7 ou 10 cartes", lien: "A_COMPLETER", tirages: ["retour", "celtique"] }
  },
  // Lecture en vidéo, vendue en message privé (pas de clé, pas de page)
  video: { prix: 5, lien: "https://payhip.com/b/DgHNn" }
};
function offrePour(idTirage){
  for(var k in OFFRES.paliers){ if(OFFRES.paliers[k].tirages.indexOf(idTirage)>=0) return { palier:+k, prix:OFFRES.paliers[k].prix, nom:OFFRES.paliers[k].nom, lien:OFFRES.paliers[k].lien }; }
  return null;
}
