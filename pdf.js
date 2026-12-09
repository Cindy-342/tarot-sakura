// Téléchargement de la lecture en PDF (généré dans le navigateur, fond clair, cartes incluses).
// telechargerLecturePdf({ titre, question, prenom, cartes:[{nom,position,envers,src}], blocs:HTMLElement }) → promesse d'un Blob PDF
// proposerPdf(bouton, blob, nomFichier) : remplace le bouton par un lien « Ouvrir mon PDF » (geste direct de l'utilisateur, iPhone compris)
(function(){
  var CDN="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js";
  function charger(){
    if(window.html2pdf) return Promise.resolve();
    return new Promise(function(res,rej){ var s=document.createElement("script"); s.src=CDN; s.onload=res; s.onerror=rej; document.head.appendChild(s); });
  }
  function el(tag, style, txt){ var e=document.createElement(tag); if(style) e.setAttribute("style",style); if(txt!=null) e.textContent=txt; return e; }
  window.proposerPdf=function(bouton, blob, nom){
    var url=URL.createObjectURL(blob), a=document.createElement("a");
    a.className=bouton.className; a.href=url; a.download=nom||"lecture-tarot-sakura.pdf"; a.textContent="Ouvrir mon PDF 🌸"; a.setAttribute("role","button");
    a.addEventListener("click",function(){ setTimeout(function(){ a.textContent="Télécharger à nouveau"; }, 1500); });
    bouton.parentNode.insertBefore(a, bouton); bouton.hidden=true;
    return a;
  };
  window.telechargerLecturePdf=function(o){
    return charger().then(function(){
      var page=el("div","width:720px;padding:40px 44px;background:#fffaf4;color:#2a1b3d;font:15px/1.6 Georgia,'Times New Roman',serif;box-sizing:border-box");
      page.appendChild(el("div","font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#9a7bb0","Tarot Sakura · tarot-sakura.com"));
      page.appendChild(el("h1","font:400 30px/1.2 Georgia,serif;color:#7a4b8f;margin:6px 0 2px",o.titre||"Ta lecture"));
      page.appendChild(el("div","font-size:13px;color:#7b6a8e;margin-bottom:14px",(o.prenom?("Pour "+o.prenom+" · "):"")+new Date().toLocaleDateString("fr-FR",{day:"numeric",month:"long",year:"numeric"})));
      if(o.question) page.appendChild(el("p","border-left:3px solid #f6a9c6;padding:4px 0 4px 14px;font-style:italic;color:#5a4470;margin:0 0 18px","« "+o.question+" »"));
      var src=o.blocs; var iCarte=0;
      Array.prototype.forEach.call(src.children,function(b){
        if(b.classList.contains("bloc-carte")){
          var c=o.cartes[iCarte++]||{}, row=el("div","display:flex;gap:18px;align-items:flex-start;margin:0 0 18px;page-break-inside:avoid");
          var img=b.querySelector("img"); if(img){ var im=new Image(); im.src=img.src; im.setAttribute("style","width:110px;border-radius:8px;flex:none"+(c.envers?";transform:rotate(180deg)":"")); row.appendChild(im); }
          var txt=el("div","flex:1;min-width:0");
          b.querySelectorAll("h3,p").forEach(function(n){ txt.appendChild(el(n.tagName==="H3"?"h2":"p", n.tagName==="H3"?"font:400 20px/1.3 Georgia,serif;color:#b8862b;margin:0 0 8px":"margin:0 0 10px", n.textContent)); });
          row.appendChild(txt); page.appendChild(row);
        } else if(b.classList.contains("bloc-ensemble")){
          var ens=el("div","border-top:1px solid #e9d7e3;padding-top:14px;margin:4px 0 14px;page-break-inside:avoid");
          b.querySelectorAll("h3,p").forEach(function(n){ ens.appendChild(el(n.tagName==="H3"?"h2":"p", n.tagName==="H3"?"font:400 20px/1.3 Georgia,serif;color:#b8862b;margin:0 0 8px":"margin:0 0 10px", n.textContent)); });
          page.appendChild(ens);
        } else if(b.tagName==="P"){ page.appendChild(el("p","font-style:italic;color:#c0567f;margin:6px 0 0", b.textContent)); }
      });
      page.appendChild(el("div","margin-top:26px;font-size:12px;color:#9a8aa8;border-top:1px solid #e9d7e3;padding-top:10px","C'est une guidance, pas une certitude : la décision te revient toujours. Prends ce qui te parle, laisse le reste 🌸"));
      var cache=el("div","position:absolute;left:0;top:0;width:720px;pointer-events:none;clip-path:inset(100%);-webkit-clip-path:inset(100%)"); cache.appendChild(page); document.body.appendChild(cache);
      var imgs=Array.prototype.map.call(page.querySelectorAll("img"),function(i){ return i.complete?Promise.resolve():new Promise(function(r){ i.onload=i.onerror=r; }); });
      // La capture échoue si la page est défilée : on remonte en haut le temps de la capture, puis on revient où on était.
      var defil={x:window.pageXOffset||0, y:window.pageYOffset||0};
      return Promise.all(imgs).then(function(){ window.scrollTo(0,0); return new Promise(function(r){ setTimeout(r, 250); }); }).then(function(){
        var w=window.html2pdf().set({ margin:[10,8,12,8], filename:(o.fichier||"lecture-tarot-sakura")+".pdf", image:{type:"jpeg",quality:0.92}, html2canvas:{scale:2,useCORS:true,backgroundColor:"#fffaf4"}, jsPDF:{unit:"mm",format:"a4",orientation:"portrait"}, pagebreak:{mode:["css","legacy"]} }).from(page);
        // On fabrique le fichier (blob) sans déclencher nous-mêmes le téléchargement : c'est la page qui propose un lien
        // à toucher, ce qui marche aussi sur iPhone (Safari bloque les téléchargements lancés hors d'un geste direct).
        var minuteur=new Promise(function(_,rej){ setTimeout(function(){ rej(new Error("delai")); }, 25000); });
        return Promise.race([ w.outputPdf("blob"), minuteur ]);
      }).then(function(blob){ cache.remove(); window.scrollTo(defil.x, defil.y); return blob; }, function(e){ cache.remove(); window.scrollTo(defil.x, defil.y); throw e; });
    });
  };
})();
