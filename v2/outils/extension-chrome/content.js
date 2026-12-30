// ==UserScript==
// @name         GeoLoc → Livro
// @namespace    livro
// @version      1.9
// @description  Envoie automatiquement les commandes en attente de GeoLoc vers Livro (lecture seule, rien n'est modifié dans GeoLoc).
// @match        http://192.168.1.31:8081/*
// @match        http://*/geoloc.html*
// @grant        none
// @run-at       document-idle
// ==/UserScript==
(function () {
  'use strict';
  const LOG = (...a) => console.log('[Sushi Drive]', ...a);   // visible dans la console (F12) pour dépanner
  LOG('script 1.9 chargé sur', location.href, window === window.top ? '(page)' : '(cadre)');
  // GeoLoc s'ouvre soit sur …/geoloc.html (Mac), soit directement à la racine du port 8081 (PC du shop)
  if (!/geoloc\.html/.test(location.pathname) && location.port !== '8081') { LOG('pas une page GeoLoc, arrêt'); return; }
  if (window.__livroGeoloc) return; window.__livroGeoloc = true;

  const SUPABASE = 'https://leqxkzbbnmgbvsehwxax.supabase.co';
  const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxlcXhremJibm1nYnZzZWh3eGF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMjY2NDQsImV4cCI6MjExMTYwMjY0NH0.l0tbnGSgR9H3I33MtTRu3-HOiN-T3CnPpEgnPlqxoWY'; // clé publique
  const EVERY = 30000;                 // lecture toutes les 30 s
  const KEY = 'livro_team_code';

  // Le code d'équipe n'est pas dans ce fichier : il est demandé une fois et gardé sur cet ordinateur.
  // accepte le code seul OU le lien d'installation entier (on garde ce qui suit « code= »)
  const clean = v => { v = String(v || '').trim().replace(/^["'\s]+|["'\s]+$/g, ''); const m = v.match(/code=([^&#\s]+)/); if (m) v = m[1]; try { v = decodeURIComponent(v); } catch (e) {} return v.trim(); };
  let code = clean(localStorage.getItem(KEY));
  if (!code) { code = clean(prompt('Sushi Drive : colle le code d\'équipe ou le lien d\'installation (une seule fois)')); if (code) localStorage.setItem(KEY, code); }

  // témoin en bas à gauche de GeoLoc : point vert = connecté, point gris = démarrage, étiquette rouge avec le texte = souci
  const badge = document.createElement('div');
  // aux couleurs de Sushi Drive : vert matcha + le rond du logo
  badge.style.cssText = 'position:fixed;left:10px;bottom:58px;z-index:99999;display:flex;align-items:center;gap:6px;padding:5px 10px 5px 6px;border-radius:999px;font:600 12px -apple-system,Segoe UI,sans-serif;letter-spacing:-.01em;color:#fff;background:#3d5a45;box-shadow:0 2px 10px rgba(27,31,26,.3);cursor:pointer';
  const mark = document.createElement('i');
  mark.style.cssText = 'flex:none;width:14px;height:14px;border-radius:50%;border:3px solid #fff;box-sizing:border-box;background:#a9c79c';
  const label = document.createElement('span');
  badge.append(mark, label);
  (document.body && document.body.tagName !== 'FRAMESET' ? document.body : document.documentElement).appendChild(badge);
  LOG('badge ajouté');
  const show = (txt, ok = true) => {
    label.textContent = ok ? '' : 'Sushi Drive · ' + txt;
    badge.title = 'Sushi Drive · ' + txt + '\nClic : renvoyer maintenant. Double-clic : changer le code d\'équipe.';
    mark.style.display = ok ? 'none' : 'block'; label.style.display = ok ? 'none' : 'block';
    badge.style.width = badge.style.height = ok ? '14px' : 'auto'; badge.style.padding = ok ? '0' : '5px 10px 5px 6px'; badge.style.boxSizing = ok ? 'border-box' : 'content-box';
    badge.style.border = ok ? '2px solid #fff' : '0';
    badge.style.background = !ok ? '#d93b3b' : /^connecté/.test(txt) ? '#2fa84f' : '#9a9a9a'; };

  // "30 A Rue de Fontenelle,1325 DION-VALMONT" → n° "30 A", rue "Rue de Fontenelle"
  // "13-, bt Rue du Béguinage,1300 WAVRE" (boîte vide) → n° "13", rue "Rue du Béguinage" ; "13-2, bt Rue …" → boîte "2"
  function splitAddress(o) {
    const parts = String(o.address || '').split(',').map(s => s.trim()).filter(Boolean);
    while (parts.length > 1 && /^\d{4}\b/.test(parts[parts.length - 1])) parts.pop();   // enlève « 1300 WAVRE »
    const a = parts.join(' ');
    const b = a.match(/^(\d{1,3}(?:\s?[A-Za-z](?=[\s-]))?)\s*-\s*(\d[A-Za-z0-9]{0,4}|[A-Za-z](?=\s))?\s*(?:(?:bte?|bo[iî]te|bus)\.?\s+)?([A-Za-zÀ-ÿ]{2}.*)$/i);
    if (b) return { numero: b[1].trim(), appartement: b[2] || null, rue: b[3].trim() };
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
      numero: ad.numero, rue: ad.rue, appartement: ad.appartement || null,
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
      lastSent = sig; lastSentAt = now; LOG('envoyé :', orders.length, 'commande(s)');
    } catch (e) {
      console.warn('[Sushi Drive] erreur', e);
      show('pas envoyé (' + (e.message || e) + ')', false);
    } finally { busy = false; }
  }
  badge.onclick = () => tick(true);
  badge.ondblclick = () => { const c = clean(prompt('Sushi Drive : colle le code d\'équipe ou le lien d\'installation')); if (c) { code = c; localStorage.setItem(KEY, c); lastSent = ''; tick(true); } };
  show('démarrage…');
  tick(true);
  setInterval(tick, EVERY);
})();
