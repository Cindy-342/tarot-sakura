// Guidance 2027 : rendu de la lecture dans la charte (fond couleur, double cadre doré, carte en transparence, zigzag),
// à l'écran et en PDF. Même mise en page que les maquettes validées (pdfdesign/lecture_zigzag.py).
// construireGuidance(o) → élément racine contenant des pages A4 (.g-page)
//   o = { couleur, prenom, de (offert par), titre, date, n, blocs:[{pos, nom, img, envers, textes:[...]}], ensemble:[...], finale, filigrane }
// pdfGuidance(racine, fichier) → promesse d'un Blob PDF (html2pdf), une page PDF par .g-page
(function(){
  var PAL = {
    violet:   { f1:"#3a1f63", f2:"#22113f", texte:"#f4ecf8", titre:"#ffe3a3", accent:"#f0c66b", doux:"#cdbfe3", halo:"255,220,150" },
    rose:     { f1:"#7a2a5a", f2:"#4a1538", texte:"#fff0f6", titre:"#ffd6e4", accent:"#ffb3cf", doux:"#e9b7cc", halo:"255,190,220" },
    rouge:    { f1:"#7a1f2e", f2:"#3d0f18", texte:"#fff1ec", titre:"#ffd9a8", accent:"#f0c66b", doux:"#e8b9b0", halo:"255,200,140" },
    bleu:     { f1:"#1f2f6b", f2:"#0f1740", texte:"#edf1ff", titre:"#ffe3a3", accent:"#f0c66b", doux:"#b9c3e8", halo:"200,220,255" },
    vert:     { f1:"#1f5a4a", f2:"#0f2f27", texte:"#edfaf4", titre:"#ffe3a3", accent:"#e8c56b", doux:"#b5d8c9", halo:"200,255,220" },
    turquoise:{ f1:"#1a5c6b", f2:"#0c2f38", texte:"#eefafc", titre:"#ffe8b0", accent:"#f0c66b", doux:"#b3dde4", halo:"180,240,255" },
    orange:   { f1:"#8a4a1e", f2:"#43220c", texte:"#fff5ea", titre:"#ffe3a3", accent:"#ffd27a", doux:"#e8c4a3", halo:"255,210,150" },
    noir:     { f1:"#1c1c22", f2:"#09090c", texte:"#f2f2f4", titre:"#ffe3a3", accent:"#f0c66b", doux:"#b8b8c4", halo:"255,220,150" },
    blanc:    { f1:"#ffffff", f2:"#f3eef8", texte:"#2f2a3a", titre:"#5a3a6e", accent:"#b8862b", doux:"#8d8398", halo:"255,230,170" },
    lavande:  { f1:"#ebe3f7", f2:"#d9cbee", texte:"#352a4a", titre:"#5a3a8a", accent:"#9a6bd6", doux:"#8a7aa6", halo:"255,255,255" }
  };
  var NOMS = { violet:"Violet", rose:"Rose", rouge:"Rouge", bleu:"Bleu nuit", vert:"Vert", turquoise:"Turquoise", orange:"Orange", noir:"Noir", blanc:"Blanc", lavande:"Lavande" };
  var ORDRE = ["violet","rose","rouge","bleu","vert","turquoise","orange","noir","blanc","lavande"];
  var FILIGRANE = { 1:"18-la-lune", 3:"19-le-soleil", 5:"21-le-monde" };
  var MM = 96/25.4;                       // 1 mm en px CSS
  var PAGE_H = (297-16-17)*MM;             // hauteur utile d'une page (marge haute 16 mm, pied 17 mm : le pied commence à 13 mm du bas)
  function clair(p){ return p.f1==="#ffffff" || p.f1==="#ebe3f7"; }
  function el(tag, cls, txt){ var e=document.createElement(tag); if(cls) e.className=cls; if(txt!=null) e.textContent=txt; return e; }

  function css(p, id){
    var cl=clair(p);
    return "#"+id+"{font-family:'Crimson Text',Georgia,serif;font-weight:600;color:"+p.texte+"}"+
    "#"+id+" p,#"+id+" h2,#"+id+" h3,#"+id+" div{max-width:none;color:inherit}#"+id+" .g-zz>div{flex:1 1 auto;min-width:0}"+
    "#"+id+" .g-page{width:210mm;height:297mm;box-sizing:border-box;position:relative;overflow:hidden;background:linear-gradient(180deg,"+p.f1+","+p.f2+");padding:16mm 22mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}"+
    "#"+id+" .g-fil{position:absolute;right:-26mm;bottom:-18mm;width:150mm;opacity:"+(cl?".18":".14")+";"+(cl?"mix-blend-mode:multiply;filter:saturate(1.3);":"")+"transform:rotate(12deg);pointer-events:none}"+
    "#"+id+" .g-fil.g{right:auto;left:-26mm;transform:rotate(-12deg)}"+
    "#"+id+" .g-cadre{position:absolute;inset:8mm;border:1px solid "+p.accent+";opacity:.65;border-radius:6mm}"+
    "#"+id+" .g-cadre:after{content:'';position:absolute;inset:2mm;border:1px solid "+p.accent+";opacity:.45;border-radius:5mm}"+
    "#"+id+" .g-halo{position:absolute;left:50%;top:62mm;width:150mm;height:150mm;transform:translate(-50%,-50%);background:radial-gradient(circle,rgba("+p.halo+","+(cl?".45":".28")+"),rgba("+p.halo+",0) 60%)}"+
    "#"+id+" .g-marque{position:relative;text-align:center;font-size:9pt;letter-spacing:.35em;text-transform:uppercase;color:"+p.accent+"}"+
    "#"+id+" .g-pour{position:relative;text-align:center;font-size:9pt;color:"+p.doux+";font-style:italic;margin-top:1mm}"+
    "#"+id+" .g-q{position:relative;text-align:center;font-family:'Cormorant Garamond',Georgia,serif;font-size:19pt;color:"+p.titre+";margin:4mm 0 7mm;line-height:1.3;font-weight:500}"+
    "#"+id+" .g-petit{position:relative;text-align:center;font-size:9pt;letter-spacing:.35em;text-transform:uppercase;color:"+p.accent+";margin-bottom:6mm}"+
    "#"+id+" .g-carte{position:relative;width:62mm;aspect-ratio:480/860;margin:0 auto;display:block;border-radius:3mm}"+
    "#"+id+" .g-pos{position:relative;text-align:center;font-size:9pt;letter-spacing:.3em;text-transform:uppercase;color:"+p.accent+";margin-top:6mm}"+
    "#"+id+" .g-nom{position:relative;text-align:center;font-family:'Cormorant Garamond',Georgia,serif;font-size:26pt;margin:1mm 0 5mm;color:"+p.titre+";font-weight:500}"+
    "#"+id+" .g-txt{position:relative;font-size:10.8pt;line-height:1.6} #"+id+" .g-txt p{margin:0 0 3mm;text-align:justify}"+
    "#"+id+" .g-txt p:first-child::first-letter{font-family:'Cormorant Garamond',Georgia,serif;font-size:34pt;float:left;line-height:.8;margin:1mm 2mm 0 0;color:"+p.accent+"}"+
    "#"+id+" .g-zz{position:relative;display:flex;gap:8mm;align-items:center;margin:0 0 6mm} #"+id+" .g-zz.inv{flex-direction:row-reverse}"+
    "#"+id+" .g-zz img{width:40mm;aspect-ratio:480/860;border-radius:2.5mm;flex:none;display:block} #"+id+" .g-zz img.envers{transform:rotate(180deg)}"+
    "#"+id+" .g-zz h3{font-family:'Cormorant Garamond',Georgia,serif;font-weight:500;font-size:17pt;margin:0 0 2mm;color:"+p.titre+"} #"+id+" .g-zz .g-p2{font-size:8pt;letter-spacing:.25em;text-transform:uppercase;color:"+p.accent+"}"+
    "#"+id+" .g-zz p{margin:0 0 3mm;font-size:10.2pt;line-height:1.5;text-align:justify}"+
    "#"+id+" .g-ens{position:relative;border-top:1px solid "+p.accent+";padding-top:5mm;margin-top:4mm} #"+id+" .g-ens h2{font-family:'Cormorant Garamond',Georgia,serif;font-weight:500;font-size:20pt;margin:0 0 2mm;color:"+p.titre+";text-align:center}"+
    "#"+id+" .g-ens p{margin:0 0 3mm;font-size:10.8pt;line-height:1.6;text-align:justify}"+
    "#"+id+" .g-fin{position:relative;margin-top:6mm;text-align:center;font-family:'Cormorant Garamond',Georgia,serif;font-style:italic;font-size:13.5pt;color:"+p.accent+";line-height:1.4}"+
    "#"+id+" .g-pied{position:absolute;left:17mm;right:17mm;bottom:9mm;display:flex;justify-content:space-between;font-size:7.5pt;letter-spacing:.08em;color:"+p.doux+"}"+
    "#"+id+" .g-mesure{position:absolute;left:0;top:0;visibility:hidden}"+
    "#"+id+".g-compact .g-zz img{width:33mm} #"+id+".g-compact .g-zz{margin:0 0 3.5mm;gap:6mm} #"+id+".g-compact .g-zz p{font-size:9.3pt;line-height:1.42;margin:0 0 1.6mm} #"+id+".g-compact .g-zz h3{font-size:14.5pt;margin:0 0 .8mm}"+
    "#"+id+".g-compact .g-ens{padding-top:3.5mm;margin-top:1.5mm} #"+id+".g-compact .g-ens p{font-size:9.6pt;line-height:1.45;margin:0 0 1.6mm} #"+id+".g-compact .g-fin{margin-top:3mm;font-size:12pt}"+
    "#"+id+".g-compact .g-q{margin:2mm 0 4mm}"+
    "#"+id+".g-k .g-zz img{width:calc(40mm*var(--gk,1))} #"+id+".g-k .g-zz{margin:0 0 calc(6mm*var(--gk,1))} #"+id+".g-k .g-zz p{font-size:calc(10.2pt*var(--gk,1));margin:0 0 calc(3mm*var(--gk,1))} #"+id+".g-k .g-zz h3{font-size:calc(17pt*var(--gk,1))} #"+id+".g-k .g-ens p{font-size:calc(10.8pt*var(--gk,1))} #"+id+".g-k .g-fin{font-size:calc(13.5pt*var(--gk,1));margin-top:calc(6mm*var(--gk,1))}"+
    "#"+id+".g-compact2 .g-zz img{width:calc(20mm*var(--gk,1))} #"+id+".g-compact2 .g-zz{margin:0 0 calc(2mm*var(--gk,1));gap:5mm} #"+id+".g-compact2 .g-zz p{font-size:calc(8.4pt*var(--gk,1));line-height:1.36;margin:0 0 calc(1.2mm*var(--gk,1))} #"+id+".g-compact2 .g-zz h3{font-size:calc(12.5pt*var(--gk,1));margin:0 0 1mm}"+
    "#"+id+".g-compact2 .g-ens{padding-top:calc(2.5mm*var(--gk,1));margin-top:1mm} #"+id+".g-compact2 .g-ens p{font-size:calc(8.8pt*var(--gk,1));line-height:1.38;margin:0 0 calc(1.2mm*var(--gk,1))} #"+id+".g-compact2 .g-fin{margin-top:calc(2mm*var(--gk,1));font-size:calc(11pt*var(--gk,1))} #"+id+".g-compact2 .g-trio img{width:calc(28mm*var(--gk,1))}";
  }
  function pied(){ var f=el("div","g-pied"); f.appendChild(el("span",null,"TAROT-SAKURA.COM")); f.appendChild(el("span",null,"Une guidance, pas une certitude · la décision te revient")); return f; }
  function page(o, fil, gauche){
    var pg=el("div","g-page"); var im=new Image(); im.className="g-fil"+(gauche?" g":""); im.src="cartes/"+fil+".webp"; im.alt=""; pg.appendChild(im);
    pg.appendChild(el("div","g-cadre")); return pg;
  }
  function tete(o){
    var d=document.createDocumentFragment();
    d.appendChild(el("div","g-marque","Tarot Sakura"));
    var pour = o.de ? ("Pour "+o.prenom+" · de la part de "+o.de+" · "+o.date) : (o.prenom ? "Pour "+o.prenom+" · "+o.date : o.date);
    d.appendChild(el("div","g-pour",o.titre+" · "+pour));
    d.appendChild(el("div","g-q","« "+(o.sousTitre||"Ton année 2027")+" »"));
    return d;
  }
  function paras(parent, textes){ textes.forEach(function(t){ if(t&&t.trim()) parent.appendChild(el("p",null,t.trim())); }); }


  // Charge les polices de la guidance avant de mesurer les pages (sinon la mise en page est calculée avec la police de secours)
  var policesPretes=null;
  window.chargerPolicesGuidance = function(){
    if(policesPretes) return policesPretes;
    if(!document.fonts || !document.fonts.load) return (policesPretes=Promise.resolve());
    var l=["12pt 'Crimson Text'","italic 12pt 'Crimson Text'","600 12pt 'Crimson Text'","12pt 'Cormorant Garamond'","500 12pt 'Cormorant Garamond'","600 12pt 'Cormorant Garamond'","italic 12pt 'Cormorant Garamond'"].map(function(f){ return document.fonts.load(f).catch(function(){}); });
    policesPretes = Promise.race([Promise.all(l), new Promise(function(r){ setTimeout(r,4000); })]).then(function(){ return document.fonts.ready; }).catch(function(){});
    return policesPretes;
  };

  window.PALETTES_GUIDANCE = PAL; window.NOMS_COULEURS = NOMS; window.ORDRE_COULEURS = ORDRE;

  window.construireGuidance = function(o){
    var p = PAL[o.couleur] || PAL.violet, id = "g"+Math.random().toString(36).slice(2,8);
    var racine = el("div","g-racine"); racine.id = id; racine.setAttribute("data-couleur", o.couleur||"violet");
    var st = el("style"); st.textContent = css(p, id); racine.appendChild(st);
    var n = o.blocs.length, fil = o.filigrane || FILIGRANE[n] || "19-le-soleil";
    if(n===1){
      var b=o.blocs[0], pg=page(o, fil); pg.appendChild(el("div","g-halo")); pg.appendChild(tete(o));
      var im=new Image(); im.className="g-carte"+(b.envers?" envers":""); im.src="cartes/"+b.img+".webp"; im.alt=b.nom; pg.appendChild(im);
      pg.appendChild(el("div","g-pos",b.pos)); pg.appendChild(el("div","g-nom",b.nom+(b.envers?", à l'envers":"")));
      var tx=el("div","g-txt"); paras(tx,b.textes); pg.appendChild(tx);
      if(o.finale) pg.appendChild(el("div","g-fin",o.finale));
      pg.appendChild(pied()); racine.appendChild(pg);
      return racine;
    }
    // plusieurs cartes : zigzag, pagination mesurée (blocs jamais coupés)
    var blocs = o.blocs.map(function(b,i){
      var z=el("div","g-zz"+(i%2?" inv":"")); var im=new Image(); im.src="cartes/"+b.img+".webp"; im.alt=b.nom; if(b.envers) im.className="envers"; z.appendChild(im);
      var d=el("div"); d.appendChild(el("div","g-p2",b.pos)); d.appendChild(el("h3",null,b.nom+(b.envers?", à l'envers":""))); paras(d,b.textes); z.appendChild(d); return z;
    });
    var ens=el("div","g-ens"); ens.appendChild(el("h2",null,"L'ensemble")); paras(ens,o.ensemble||[]); if(o.finale) ens.appendChild(el("div","g-fin",o.finale));
    var teteEl=el("div"); teteEl.appendChild(tete(o)); var petit=el("div","g-petit","Tarot Sakura · "+o.titre);
    // mesure
    var mes=el("div","g-mesure"); var pgm=page(o,fil); mes.appendChild(pgm); racine.appendChild(mes);
    document.body.appendChild(racine);
    function h(e){ pgm.appendChild(e); var r=e.getBoundingClientRect().height, cs=getComputedStyle(e), m=(parseFloat(cs.marginTop)||0)+(parseFloat(cs.marginBottom)||0);
      // marges internes du dernier enfant (ex. .g-q, .g-fin) comptées aussi
      var k=e.lastElementChild; if(k){ var ck=getComputedStyle(k); m+=(parseFloat(ck.marginBottom)||0); } var f=e.firstElementChild; if(f){ var cf=getComputedStyle(f); m+=(parseFloat(cf.marginTop)||0); }
      return r+m; }
    var hT=h(teteEl), hP=h(petit), hB=blocs.map(h), hE=h(ens);
    var total=hT+hB.reduce(function(a,b){ return a+b; },0)+hE;
    function remesure(){ pgm.textContent=""; hT=h(teteEl); hP=h(petit); hB=blocs.map(h); hE=h(ens); return hT+hB.reduce(function(a,b){ return a+b; },0)+hE; }
    if(o.unePage){                                    // version à encadrer : une seule page, remplie
      racine.classList.add("g-compact"); racine.classList.add("g-compact2");
      // on cherche le plus grand facteur de taille (--gk) qui tient sur la page, pour que le texte occupe la page
      var bas=0.8, haut=1.9, ok=null;
      for(var it=0; it<9; it++){ var k=(bas+haut)/2; racine.style.setProperty("--gk", k.toFixed(3)); var tot=remesure(); if(tot<=PAGE_H){ ok=k; bas=k; } else haut=k; }
      racine.style.setProperty("--gk", (ok||bas).toFixed(3)); remesure();
    } else {
      // Version complète : on cherche le plus petit nombre de pages atteignable sans trop réduire (--gk ≥ 0.86),
      // puis la plus grande taille qui tient dans ce nombre de pages, pour que les pages soient pleines.
      function nbPages(){ var n=1, reste=PAGE_H-hT; hB.forEach(function(h,i){ if(h>reste && i>0){ n++; reste=PAGE_H-hP; } reste-=h; }); if(hE>reste) n++; return n; }
      racine.classList.add("g-k");
      var kMin=0.86, kMax=1.25, cible=null;
      racine.style.setProperty("--gk", kMin.toFixed(3)); remesure(); cible=nbPages();
      var bas2=kMin, haut2=kMax, ok2=kMin;
      for(var it2=0; it2<9; it2++){ var k2=(bas2+haut2)/2; racine.style.setProperty("--gk", k2.toFixed(3)); remesure(); if(nbPages()<=cible){ ok2=k2; bas2=k2; } else haut2=k2; }
      racine.style.setProperty("--gk", ok2.toFixed(3)); remesure();
    }
    racine.removeChild(mes);
    racine._mesures={ PAGE_H:PAGE_H, hT:hT, hB:hB, hE:hE };
    // Répartition : d'abord le nombre de pages minimal (glouton), puis une répartition équilibrée sur ce nombre de pages,
    // et sur chaque page l'espace restant est réparti entre les blocs pour que le haut et le bas soient occupés.
    var items=blocs.map(function(z,i){ return { el:z, h:hB[i] }; }); items.push({ el:ens, h:hE });
    function capacite(i){ return PAGE_H-(i===0?hT:hP); }
    function glouton(){ var n=1, reste=capacite(0); items.forEach(function(it,i){ if(it.h>reste && i>0){ n++; reste=capacite(n-1); } reste-=it.h; }); return n; }
    var P=glouton(), rep=[];
    if(P>1){
      var totalH=items.reduce(function(a,it){ return a+it.h; },0), cibleH=totalH/P, pageI=0, cour=[], usedH=0;
      items.forEach(function(it,i){
        var restantItems=items.length-i, pagesRestantes=P-pageI-1;
        if(cour.length && (usedH+it.h>capacite(pageI) || (usedH>=cibleH*0.92 && restantItems>pagesRestantes && pagesRestantes>0))){ rep.push(cour); pageI++; cour=[]; usedH=0; }
        cour.push(it); usedH+=it.h;
      });
      rep.push(cour);
      if(rep.length>P || rep.some(function(pg,i){ return pg.reduce(function(a,it){ return a+it.h; },0)>capacite(i); })){ rep=[]; var c2=[], u2=0, pi=0; items.forEach(function(it){ if(c2.length && u2+it.h>capacite(pi)){ rep.push(c2); pi++; c2=[]; u2=0; } c2.push(it); u2+=it.h; }); rep.push(c2); }
    } else rep=[items];
    var pages=[];
    rep.forEach(function(liste,i){
      var pg=page(o, fil, i%2===1); if(i===0){ pg.appendChild(el("div","g-halo")); pg.appendChild(teteEl); } else pg.appendChild(petit);
      var used=liste.reduce(function(a,it){ return a+it.h; },0), libre=capacite(i)-used;
      liste.forEach(function(it,k){ pg.appendChild(it.el); if(libre>0 && liste.length>1 && k<liste.length-1) it.el.style.marginBottom=(parseFloat(getComputedStyle(it.el).marginBottom)||0)+Math.min(libre, capacite(i)*0.3)/(liste.length-1)*0.96+"px"; });
      pages.push(pg);
    });
    pages.forEach(function(pg){ pg.appendChild(pied()); racine.appendChild(pg); });
    return racine;
  };

  // Lit le texte markdown de la lecture (## Position — Carte / paragraphes / ## L'ensemble / dernière ligne) → blocs
  window.decouperLecture = function(texte, prises){
    var blocs=[], ensemble=[], finale="", courant=null, i=0;
    texte.split(/\n+/).forEach(function(l){ l=l.trim(); if(!l) return;
      if(/^##\s*/.test(l)){
        var t=l.replace(/^##\s*/,"");
        if(/^L'ensemble/i.test(t)){ courant={ens:true}; return; }
        var pr=prises[i++]||{}; var m=t.split(/\s[—–-]\s/);
        courant={pos:m[0]||"", nom:(pr.c&&pr.c.nom)||m[1]||"", img:(pr.c&&pr.c.id)||"", envers:!!pr.envers, textes:[]}; blocs.push(courant);
      } else if(courant && courant.ens) ensemble.push(l);
      else if(courant) courant.textes.push(l);
    });
    if(ensemble.length>1){ finale=ensemble.pop(); } else if(blocs.length && blocs[blocs.length-1].textes.length>1 && !ensemble.length){ finale=blocs[blocs.length-1].textes.pop(); }
    return { blocs:blocs, ensemble:ensemble, finale:finale };
  };

  // Bon cadeau : une page dans la charte, avec le code à usage unique
  window.construireBon = function(o){
    var p = PAL[o.couleur||"violet"] || PAL.violet, id = "b"+Math.random().toString(36).slice(2,8);
    var racine = el("div","g-racine"); racine.id=id; var st=el("style"); st.textContent=css(p,id)+
      "#"+id+" .g-code{position:relative;text-align:center;margin:10mm auto 6mm;width:max-content;padding:4mm 12mm;border:1.5px solid "+p.accent+";border-radius:4mm;font-family:'Cormorant Garamond',Georgia,serif;font-size:26pt;letter-spacing:.18em;color:"+p.titre+"}"+
      "#"+id+" .g-grand{position:relative;text-align:center;font-family:'Cormorant Garamond',Georgia,serif;font-size:34pt;color:"+p.titre+";margin:14mm 0 4mm;line-height:1.15;font-weight:500}"+
      "#"+id+" .g-offert{position:relative;text-align:center;font-size:13pt;color:"+p.texte+";margin:0 0 6mm}"+
      "#"+id+" .g-mode{position:relative;font-size:11pt;line-height:1.65;max-width:120mm;margin:0 auto} #"+id+" .g-mode p{margin:0 0 3mm}"+
      "#"+id+" .g-trio{position:relative;display:flex;justify-content:center;gap:6mm;margin:8mm 0 0} #"+id+" .g-trio img{width:34mm;aspect-ratio:480/860;border-radius:2.5mm}";
    racine.appendChild(st);
    var pg=page(o,"19-le-soleil"); pg.appendChild(el("div","g-halo")); pg.appendChild(el("div","g-marque","Tarot Sakura"));
    pg.appendChild(el("div","g-grand",(o.de? o.de+" t'offre ton année 2027" : "Ton année 2027, offerte")));
    pg.appendChild(el("div","g-offert",(o.n===1?"Ta carte de l'année":o.n===3?"Tes trois saisons":"Tout ce qui compte cette année, en cinq cartes")+", lue dans tes propres cartes, à ton prénom, dans ta couleur."));
    var trio=el("div","g-trio"); ["17-l-etoile","19-le-soleil","18-la-lune"].forEach(function(c){ var im=new Image(); im.src="cartes/"+c+".webp"; im.alt=""; trio.appendChild(im); }); pg.appendChild(trio);
    pg.appendChild(el("div","g-code",o.code));
    var mode=el("div","g-mode");
    [ "1. Va sur tarot-sakura.com et touche « J'ai un bon cadeau ».", "2. Entre ce code, choisis ta couleur et ton prénom.", "3. Mélange le jeu et tire tes cartes (ou laisse le site les tirer pour toi).", "4. Ta guidance s'écrit sous tes yeux : garde-la, relis-la en décembre." ].forEach(function(t){ mode.appendChild(el("p",null,t)); });
    pg.appendChild(mode);
    pg.appendChild(el("div","g-fin","Belle année 2027, elle commence ici 🌸"));
    pg.appendChild(pied()); racine.appendChild(pg); return racine;
  };

  var CDN="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js";
  function charger(){ if(window.html2pdf) return Promise.resolve(); return new Promise(function(res,rej){ var s=document.createElement("script"); s.src=CDN; s.onload=res; s.onerror=rej; document.head.appendChild(s); }); }
  window.pdfGuidance = function(racine, fichier){
    return charger().then(function(){
      var clone=racine.cloneNode(true); clone.id=racine.id; // même id : le style s'applique
      Array.prototype.forEach.call(clone.querySelectorAll(".g-page"),function(pg,i,all){ pg.style.pageBreakAfter = i<all.length-1 ? "always" : "auto"; pg.style.height="296.4mm"; pg.style.pageBreakInside="avoid"; }); // un peu moins que 297 mm : sinon l'arrondi crée une page blanche après chaque page
      var cache=document.createElement("div"); cache.id="g-cache-pdf"; cache.setAttribute("style","position:absolute;left:0;top:0;width:210mm;pointer-events:none;clip-path:inset(100%);-webkit-clip-path:inset(100%)"); cache.appendChild(clone); document.body.appendChild(cache);
      var imgs=Array.prototype.map.call(clone.querySelectorAll("img"),function(i){ return i.complete?Promise.resolve():new Promise(function(r){ i.onload=i.onerror=r; }); });
      var defil={x:window.pageXOffset||0,y:window.pageYOffset||0};
      return Promise.all(imgs).then(function(){ return (document.fonts? document.fonts.ready : Promise.resolve()); }).then(function(){ window.scrollTo(0,0); return new Promise(function(r){ setTimeout(r,250); }); }).then(function(){
        var w=window.html2pdf().set({ margin:0, filename:(fichier||"guidance-2027")+".pdf", image:{type:"jpeg",quality:0.95}, html2canvas:{scale:2,useCORS:true,backgroundColor:null,scrollX:0,scrollY:0,onclone:function(doc){ var c=doc.getElementById("g-cache-pdf"); if(c){ c.style.clipPath="none"; c.style.webkitClipPath="none"; } }}, jsPDF:{unit:"mm",format:"a4",orientation:"portrait"}, pagebreak:{mode:["css"]} }).from(clone);
        var minuteur=new Promise(function(_,rej){ setTimeout(function(){ rej(new Error("delai")); }, 40000); });
        return Promise.race([ w.outputPdf("blob"), minuteur ]);
      }).then(function(blob){ cache.remove(); window.scrollTo(defil.x,defil.y); return blob; }, function(e){ cache.remove(); window.scrollTo(defil.x,defil.y); throw e; });
    });
  };
})();
