// ==UserScript==
// @name         GeoLoc → Livro
// @namespace    livro
// @version      1.2
// @description  Envoie automatiquement les commandes en attente de GeoLoc vers Livro (lecture seule, rien n'est modifié dans GeoLoc).
// @match        http://192.168.1.31:8081/*
// @match        http://*/geoloc.html*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
(function () {
  'use strict';
  if (!/geoloc\.html/.test(location.pathname)) return;
  if (window.__livroGeoloc) return; window.__livroGeoloc = true;

  const SUPABASE = 'https://leqxkzbbnmgbvsehwxax.supabase.co';
  const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxlcXhremJibm1nYnZzZWh3eGF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMjY2NDQsImV4cCI6MjExMTYwMjY0NH0.l0tbnGSgR9H3I33MtTRu3-HOiN-T3CnPpEgnPlqxoWY'; // clé publique
  const EVERY = 30000;                 // lecture toutes les 30 s
  const KEY = 'livro_team_code';

  // Le code d'équipe n'est pas dans ce fichier : il est demandé une fois et gardé sur cet ordinateur.
  // accepte le code seul OU le lien d'installation entier (on garde ce qui suit « code= »)
  const clean = v => { v = String(v || '').trim().replace(/^["'\s]+|["'\s]+$/g, ''); const m = v.match(/code=([^&#\s]+)/); if (m) v = m[1]; try { v = decodeURIComponent(v); } catch (e) {} return v.trim(); };
  let code = clean(localStorage.getItem(KEY));
  if (!code) { code = clean(prompt('Livro : colle le code d\'équipe ou le lien d\'installation (une seule fois)')); if (code) localStorage.setItem(KEY, code); }

  // petit badge en bas à gauche de GeoLoc
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;padding:8px 12px;border-radius:12px;font:600 13px -apple-system,Segoe UI,sans-serif;color:#fff;background:#3D4EDF;box-shadow:0 2px 8px rgba(0,0,0,.25);cursor:pointer';
  badge.title = 'Clique pour renvoyer maintenant. Double-clic : changer le code d\'équipe.';
  document.body.appendChild(badge);
  const show = (txt, ok = true) => { badge.textContent = 'Livro · ' + txt; badge.style.background = ok ? '#3D4EDF' : '#D93036'; };

  // "30 A Rue de Fontenelle,1325 DION-VALMONT" → n° "30 A", rue "Rue de Fontenelle"
  function splitAddress(o) {
    let a = String(o.address || '').split(',')[0].trim();
    const m = a.match(/^(\d+(?:\s?[A-Za-z](?=\s))?(?:\s?(?:bte|bus|\/)\s?\w+)?)\s+(.+)$/i);
    return m ? { numero: m[1].trim(), rue: m[2].trim() } : { numero: null, rue: a || null };
  }
  const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : null; };

  function toLivro(o) {
    const ad = splitAddress(o);
    return {
      id: String(o.number || '').trim(),
      commande: String(o.number || '').trim(),
      heure: String(o.hour || '').slice(0, 5) || null,
      nom: o.client ? String(o.client).trim() : null,
      numero: ad.numero, rue: ad.rue,
      code_postal: o.cp ? String(o.cp).trim() : null,
      ville: o.city ? String(o.city).trim() : null,
      montant: num(o.amount),
      lat: num(o.latitude), lon: num(o.longitude)
    };
  }

  let lastSent = '', lastSentAt = 0, busy = false;
  async function tick(force) {
    if (busy) return; busy = true;
    try {
      if (!code) { show('code d\'équipe manquant (double-clic)', false); return; }
      const r = await fetch('/list_orders.json?_=' + Date.now(), { cache: 'no-store' });
      const data = await r.json();
      if (!data || !Array.isArray(data.orders)) throw new Error('lecture GeoLoc impossible');   // jamais de liste vide « par erreur »
      const orders = data.orders.map(toLivro).filter(o => o.id);
      const sig = JSON.stringify(orders);
      const now = Date.now();
      // on n'envoie que si quelque chose a changé (ou toutes les 5 min par sécurité)
      if (!force && sig === lastSent && now - lastSentAt < 300000) { show('connecté · ' + orders.length + ' en attente · ' + new Date().toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })); return; }
      {   // envoyé même vide : les commandes sorties de GeoLoc sont retirées de Livro
        const res = await fetch(SUPABASE + '/rest/v1/rpc/geoloc_sync', {
          method: 'POST',
          headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json', 'x-team-code': code },
          body: JSON.stringify({ p_orders: orders })
        });
        if (!res.ok) { const t = await res.text(); throw new Error(/code equipe/.test(t) ? 'code d\'équipe refusé : double-clic ici pour le corriger' : 'erreur ' + res.status); }
        const out = await res.json();
        show('connecté · ' + (orders.length ? orders.length + ' en attente' : 'aucune commande') + (out.nouvelles ? ' · ' + out.nouvelles + ' nouvelle(s) envoyée(s)' : '') + ' · ' + new Date().toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }));
      }
      lastSent = sig; lastSentAt = now;
    } catch (e) {
      show('pas envoyé (' + (e.message || e) + ')', false);
    } finally { busy = false; }
  }
  badge.onclick = () => tick(true);
  badge.ondblclick = () => { const c = clean(prompt('Livro : colle le code d\'équipe ou le lien d\'installation')); if (c) { code = c; localStorage.setItem(KEY, c); lastSent = ''; tick(true); } };
  show('démarrage…');
  tick(true);
  setInterval(tick, EVERY);
})();
