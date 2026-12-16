// ==UserScript==
// @name         Shyfter → Sushi Drive (repérage)
// @namespace    sushidrive
// @version      0.1
// @description  Étape 1 : repère comment Shyfter range les horaires. N'envoie RIEN, ne modifie rien. Produit un rapport sans noms ni coordonnées.
// @match        https://v3-app.shyfter.co/*
// @inject-into  page
// @run-at       document-start
// @grant        none
// ==/UserScript==
(function () {
  'use strict';
  if (window.__sdShyfter) return; window.__sdShyfter = true;
  const LOG = (...a) => console.log('[Sushi Drive · Shyfter]', ...a);
  const WANT = /\/(shifts|users|skills|sections|user-categories)(\/|\?|$)/;   // réponses utiles pour l'horaire
  const seen = {};   // chemin -> { url, n, shape }

  // Forme d'une valeur SANS son contenu : seuls les dates / heures et les mots courts de type « statut » restent lisibles.
  const isDate = s => /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?/.test(s) || /^\d{1,2}:\d{2}(:\d{2})?$/.test(s);
  function shape(v, d) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return v.length ? [shape(v[0], d + 1), '… ' + v.length + ' élément(s)'] : [];
    if (typeof v === 'object') {
      if (d > 5) return '{…}';
      const o = {}; Object.keys(v).slice(0, 60).forEach(k => { o[k] = shape(v[k], d + 1); }); return o;
    }
    if (typeof v === 'string') return isDate(v) ? v : 'texte(' + v.length + ')';
    return typeof v;   // number / boolean
  }
  // Pour les listes d'objets : toutes les clés vues dans les 30 premiers éléments (certaines n'existent pas partout)
  function keysUnion(v) {
    const arr = Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v).find(Array.isArray) : null);
    if (!arr) return null;
    const k = new Set(); arr.slice(0, 30).forEach(x => x && typeof x === 'object' && Object.keys(x).forEach(y => k.add(y))); return [...k];
  }
  const cleanUrl = u => { try { const x = new URL(u, location.href); x.searchParams.forEach((val, key) => { if (val.length > 40) x.searchParams.set(key, '…'); }); return x.pathname + x.search; } catch (e) { return '?'; } };

  function record(url, text) {
    try {
      const path = new URL(url, location.href).pathname; if (!WANT.test(path)) return;
      const j = JSON.parse(text);
      seen[path] = { url: cleanUrl(url), shape: shape(j, 0), keys: keysUnion(j) };
      LOG('lu :', path); paint();
    } catch (e) { /* pas du JSON */ }
  }
  // On écoute les réponses que la page Shyfter reçoit déjà (rien n'est demandé en plus à Shyfter)
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, url) { this.__sdUrl = url; return open.apply(this, arguments); };
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener('load', () => { if (this.__sdUrl && (this.responseType === '' || this.responseType === 'text')) record(this.__sdUrl, this.responseText); });
    return send.apply(this, arguments);
  };
  const f = window.fetch;
  window.fetch = function (input, init) {
    return f.apply(this, arguments).then(res => { try { const u = typeof input === 'string' ? input : input.url; if (WANT.test(new URL(u, location.href).pathname)) res.clone().text().then(t => record(u, t)).catch(() => {}); } catch (e) {} return res; });
  };

  // Petit badge (même style que celui de GeoLoc) : clic = copier le rapport
  let badge;
  function paint() {
    if (!document.body) return;
    if (!badge) {
      badge = document.createElement('div');
      badge.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:2147483647;padding:7px 12px;border-radius:999px;font:600 12px -apple-system,Segoe UI,sans-serif;color:#fff;background:#3d5a45;box-shadow:0 2px 10px rgba(27,31,26,.3);cursor:pointer';
      badge.title = 'Clic : copier le rapport (aucun nom, e-mail ni téléphone dedans)';
      badge.onclick = copy; document.body.appendChild(badge);
    }
    const got = Object.keys(seen).map(p => p.split('/').pop());
    badge.textContent = 'Sushi Drive · repérage : ' + (got.length ? got.join(', ') + ' · clic = copier' : 'ouvre l\'onglet Horaires');
  }
  async function copy() {
    const rep = JSON.stringify({ version: '0.1', page: location.pathname, lu_a: new Date().toISOString(), reponses: seen }, null, 1);
    try { await navigator.clipboard.writeText(rep); badge.textContent = 'Rapport copié : colle-le à Claude'; }
    catch (e) { console.log(rep); badge.textContent = 'Copie impossible : rapport affiché dans la console'; }
  }
  document.addEventListener('DOMContentLoaded', paint);
  LOG('script de repérage 0.1 chargé (rien n\'est envoyé)');
})();
