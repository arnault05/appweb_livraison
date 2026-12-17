// ==UserScript==
// @name         Shyfter → Sushi Drive
// @namespace    sushidrive
// @version      1.3
// @downloadURL  https://arnault05.github.io/appweb_livraison/v2/outils/shyfter-sushidrive.user.js
// @updateURL    https://arnault05.github.io/appweb_livraison/v2/outils/shyfter-sushidrive.user.js
// @description  Envoie l'horaire des livreurs et des desks de Shyfter vers Sushi Drive (toutes les 10 min tant que l'onglet est ouvert). Lecture seule : rien n'est modifié dans Shyfter.
// @match        https://v3-app.shyfter.co/*
// @inject-into  page
// @run-at       document-start
// @grant        none
// ==/UserScript==
(function () {
  'use strict';
  if (window.__sdShyfter) return; window.__sdShyfter = true;
  const LOG = (...a) => console.log('[Sushi Drive · Shyfter]', ...a);
  const SUPABASE = 'https://leqxkzbbnmgbvsehwxax.supabase.co';
  const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxlcXhremJibm1nYnZzZWh3eGF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMjY2NDQsImV4cCI6MjExMTYwMjY0NH0.l0tbnGSgR9H3I33MtTRu3-HOiN-T3CnPpEgnPlqxoWY'; // clé publique
  const KEY = 'sushidrive_team_code', EVERY = 10 * 60000;
  const API = /\/(shifts|users|skills|sections|user-categories|departments)(\/|\?|$)/;

  // ---------- Ce que la page Shyfter charge déjà (on écoute, on ne demande rien de plus) ----------
  const names = { users: {}, skills: {}, sections: {}, 'user-categories': {}, departments: {} };   // id -> nom
  const weeks = {};          // url des shifts -> { at, shifts }
  let tpl = null;            // dernière requête « shifts » faite par la page (pour la refaire toutes les 10 min)
  const report = {};         // forme des réponses (sans contenu), pour dépanner

  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const BXL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function fromDate(d) {
    if (isNaN(d)) return null;
    const p = {}; BXL.formatToParts(d).forEach(x => { p[x.type] = x.value; });
    return { day: p.year + '-' + p.month + '-' + p.day, hm: p.hour + ':' + p.minute };
  }
  // « 2026-12-21 10:00:00 » (heure locale), « 2026-12-21T09:00:00Z » (UTC), 1797840000 (secondes), « 10:00 » (+ jour à part)
  function parseDT(v, dayHint) {
    if (typeof v === 'number' && v > 1e9) return fromDate(new Date(v < 1e12 ? v * 1000 : v));
    if (typeof v !== 'string') return null;
    let m = v.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/);
    if (m) return /(Z|[+-]\d{2}:?\d{2})$/.test(v) ? fromDate(new Date(v)) : { day: m[1], hm: m[2] + ':' + m[3] };
    m = v.match(/^(\d{1,2}):(\d{2})(:\d{2})?$/);
    if (m && dayHint) return { day: dayHint, hm: pad(+m[1]) + ':' + m[2] };
    return null;
  }
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  function listOf(j, depth = 0) {   // la liste d'objets dans la réponse (directe, ou dans data / items / shifts…)
    if (Array.isArray(j)) return j.filter(isObj);
    if (!isObj(j) || depth > 2) return [];
    let best = [];
    Object.values(j).forEach(v => { const l = listOf(v, depth + 1); if (l.length > best.length) best = l; });
    return best;
  }
  const idOf = o => o && (o.id ?? o.recordId ?? o.record_id ?? o.uuid);
  function nameOf(o) {
    if (!isObj(o)) return null;
    const fn = o.firstname ?? o.first_name ?? o.firstName ?? o.prenom, ln = o.lastname ?? o.last_name ?? o.lastName;
    if (fn || ln) return [fn, ln].filter(Boolean).join(' ').trim();
    const n = o.displayName ?? o.display_name ?? o.full_name ?? o.fullname ?? o.fullName ?? o.name ?? o.title ?? o.label;
    return typeof n === 'string' ? n.trim() : null;
  }

  // ---------- Un shift Shyfter -> { jour, nom, debut, fin, livr } ----------
  const SKIP_KEY = /break|pause|lunch|created|updated|deleted|validated|published|clock|punch|pointage/i;
  function times(s) {
    const dayHint = [s.day, s.date, s.start_date, s.startDate].find(x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x));
    const c = [];
    const walk = (o, path, d) => Object.entries(o).forEach(([k, v]) => {
      const p = path ? path + '.' + k : k;
      if (SKIP_KEY.test(k)) return;
      if (isObj(v) && d < 2) return walk(v, p, d + 1);
      const t = parseDT(v, dayHint); if (t) c.push({ k: p.toLowerCase(), d, t });
    });
    walk(s, '', 0);
    c.sort((a, b) => a.d - b.d);
    const start = c.find(x => /start|begin|debut|^from$|\.from$/.test(x.k)), end = c.find(x => /end|stop|finish|until|(^|\.)fin|(^|\.)to$/.test(x.k));
    return start && end ? { start: start.t, end: end.t } : null;
  }
  function person(s) {
    for (const [k, v] of Object.entries(s)) {
      if (!/user|employee|staff|member|worker|person/i.test(k) || /categor|created|updated|validated/i.test(k)) continue;
      if (isObj(v)) { const n = nameOf(v) || names.users[idOf(v)]; if (n) return n; }
      else if (v != null && names.users[v]) return names.users[v];
    }
    return null;
  }
  // « Livraison » ? true / false (autre poste) / null (pas d'info de poste dans le shift)
  function livr(s) {
    const found = [];
    const add = (map, v) => { if (isObj(v)) { const n = nameOf(v) || map[idOf(v)]; if (n) found.push(n); } else if (typeof v === 'string' && isNaN(v)) found.push(v); else if (v != null && map[v]) found.push(map[v]); };
    for (const [k, v] of Object.entries(s)) {
      const map = /skill/i.test(k) ? names.skills : /section/i.test(k) ? names.sections : /categor/i.test(k) ? names['user-categories'] : /function|position|role|poste|task|area|department|job/i.test(k) ? {} : null;
      if (!map) { if (typeof v === 'string' && /livr/i.test(v)) return true; continue; }
      (Array.isArray(v) ? v : [v]).forEach(x => add(map, x));
    }
    return found.length ? found.some(n => /livr/i.test(n)) : null;
  }
  // Nom du poste (section / compétence) : « Livraison », « Desk », « Cuisine »… (sert à reconnaître les desks)
  function posteOf(s) {
    for (const [k, v] of Object.entries(s)) {
      const map = /skill/i.test(k) ? names.skills : /section/i.test(k) ? names.sections : /function|position|role|poste|task|area|job/i.test(k) ? {} : null;
      if (!map) continue;
      for (const x of (Array.isArray(v) ? v : [v])) {
        const n = isObj(x) ? nameOf(x) || map[idOf(x)] : typeof x === 'string' && isNaN(x) ? x : x != null ? map[x] : null;
        if (n) return String(n).slice(0, 40);
      }
    }
    return null;
  }
  // Congé, maladie, indisponibilité, repos… : Shyfter les met aussi dans les « shifts », ce n'est pas du travail
  const OFF = /absen|day_?off|leave|cong[eé]|holiday|vacation|sick|malad|unavail|indispo|hr_?code|repos|time_?off|r[eé]cup/i;
  const TYPEK = /^(type|kind|nature|shift_?type|shyft_?type|category)$/i;
  const empty = v => v == null || v === false || v === 0 || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);
  function isOff(s) {
    for (const [k, v] of Object.entries(s)) {
      if (empty(v)) continue;
      if (OFF.test(k)) return true;
      if (TYPEK.test(k) && OFF.test(typeof v === 'string' ? v : nameOf(v) || '')) return true;
    }
    return false;
  }
  const gone = s => s.deleted || s.is_deleted || s.deleted_at || s.cancelled || /delet|cancel|annul/i.test(String(s.status || ''));

  // ---------- Écoute des réponses de la page ----------
  // ---------- Bon shop ? Le compte de Loïc voit Wavre ET Waterloo : on n'envoie que Wavre ----------
  const shopName = v => isObj(v) ? nameOf(v) || names.departments[idOf(v)] || null : v == null ? null : names.departments[v] || (typeof v === 'string' && isNaN(v) ? v : null);
  // false = autre shop (Waterloo…), true = Wavre, null = on ne sait pas (le serveur vérifie alors les noms)
  const isWavre = n => !n ? null : /wavre/i.test(n) ? true : /waterloo/i.test(n) || Object.values(names.departments).some(x => /wavre/i.test(x)) ? false : null;
  function reqShop(url, h) {   // le shop demandé par la page (paramètre ou en-tête « department »)
    let v = null;
    try { new URL(url, location.href).searchParams.forEach((x, k) => { if (/depart|shop/i.test(k) && v == null) v = x; }); } catch (e) {}
    Object.entries(h || {}).forEach(([k, x]) => { if (/depart|shop/i.test(k) && v == null) v = x; });
    return v;
  }
  function shiftShop(s) {
    for (const [k, v] of Object.entries(s)) if (/depart|shop|establishment/i.test(k) && !/user|employee/i.test(k) && !empty(v)) { const n = shopName(v); if (n) return n; }
    return null;
  }
  function handle(url, text, own, h) {
    let path; try { path = new URL(url, location.href).pathname; } catch (e) { return; }
    const m = path.match(API); if (!m) return;
    let j; try { j = JSON.parse(text); } catch (e) { return; }
    const kind = m[1], list = listOf(j);
    report[path] = shape(list[0] || j, 0);
    if (kind === 'shifts') { weeks[url] = { at: Date.now(), shifts: list, shop: reqShop(url, h) }; plan(); }
    else { list.forEach(o => { const id = idOf(o), n = nameOf(o); if (id != null && n) names[kind][id] = n; }); if (Object.keys(weeks).length) plan(); }
  }
  const open = XMLHttpRequest.prototype.open, setH = XMLHttpRequest.prototype.setRequestHeader, send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) { this.__sd = { method: String(method || 'GET').toUpperCase(), url: String(url), h: {} }; return open.apply(this, arguments); };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (this.__sd) this.__sd.h[k] = v; return setH.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    const r = this.__sd;
    if (r) {
      if (!this.__sdOwn && r.method === 'GET' && /\/shifts(\?|$)/.test(r.url.split('#')[0])) tpl = { url: r.url, h: r.h, wc: this.withCredentials };
      this.addEventListener('load', () => { if (this.status < 300 && (this.responseType === '' || this.responseType === 'text')) handle(r.url, this.responseText, this.__sdOwn, r.h); });
    }
    return send.apply(this, arguments);
  };
  const f0 = window.fetch;
  window.fetch = function (input, init) {
    return f0.apply(this, arguments).then(res => {
      try {
        const u = typeof input === 'string' ? input : input.url;
        if (res.ok && API.test(new URL(u, location.href).pathname)) res.clone().text().then(t => handle(u, t, false, (() => { const o = {}; try { new Headers((init && init.headers) || (typeof input !== 'string' && input.headers) || {}).forEach((v, k) => { o[k] = v; }); } catch (e) {} return o; })())).catch(() => {});
      } catch (e) {}
      return res;
    });
  };

  // ---------- Toutes les 10 min : on refait la requête de la page pour cette semaine et la suivante ----------
  const datesIn = u => (u.match(/\d{4}-\d{2}-\d{2}/g) || []);
  const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
  const shiftUrl = (u, n) => u.replace(/\d{4}-\d{2}-\d{2}/g, s => addDays(s, n));
  function replay() {
    if (!tpl) return false;
    const ds = datesIn(tpl.url).sort(); if (!ds.length) { get(tpl.url); return true; }
    const today = ymd(new Date()), span = (Date.parse(ds[ds.length - 1]) - Date.parse(ds[0])) / 864e5;
    const back = Math.floor((Date.parse(today) - Date.parse(ds[0])) / (7 * 864e5)) * 7;
    get(shiftUrl(tpl.url, back));
    if (span <= 8) get(shiftUrl(tpl.url, back + 7));   // vue semaine : aussi la semaine prochaine
    return true;
  }
  function get(url) {
    const x = new XMLHttpRequest(); x.__sdOwn = true;
    open.call(x, 'GET', url); x.__sd = { method: 'GET', url, h: {} };
    Object.entries(tpl.h || {}).forEach(([k, v]) => { try { setH.call(x, k, v); } catch (e) {} });
    x.withCredentials = !!tpl.wc;
    x.addEventListener('load', () => { if (x.status < 300) handle(url, x.responseText, true, tpl.h); else show('Shyfter refuse la lecture (' + x.status + ') : recharge la page', false); });
    send.call(x);
  }

  // ---------- Envoi à Sushi Drive ----------
  let planT = 0, lastSig = '', lastAt = 0, busy = false;
  const plan = () => { clearTimeout(planT); planT = setTimeout(sync, 2500); };
  function build() {
    const days = {}; let raw = 0, ok = 0, livrT = 0, livrF = 0, off = 0, otherShop = 0, skippedWeeks = 0;
    for (const [url, w] of Object.entries(weeks)) {
      if (Date.now() - w.at > 25 * 60000) continue;   // lue il y a longtemps (semaine plus rafraîchie) : pas renvoyée
      if (isWavre(shopName(w.shop)) === false) { otherShop += w.shifts.length; continue; }   // la page affiche Waterloo
      const parsed = [];
      for (const s of w.shifts) {
        if (gone(s)) continue; raw++;
        if (isOff(s)) { off++; continue; }
        if (isWavre(shiftShop(s)) === false) { otherShop++; continue; }
        const t = times(s), nom = person(s); if (!t || !nom) continue;
        const l = livr(s); parsed.push({ jour: t.start.day, nom, debut: t.start.hm, fin: t.end.hm, livr: l, poste: posteOf(s) });
      }
      ok += parsed.length;
      const yes = parsed.filter(p => p.livr === true).length, no = parsed.filter(p => p.livr === false).length;
      livrT += yes; livrF += no;
      // page filtrée sur un autre poste (cuisine…) ou semaine vide : on n'y touche pas, sinon on effacerait les livreurs
      if (!parsed.length || (!yes && no && !parsed.some(p => p.livr === null))) { skippedWeeks++; continue; }
      const ds = datesIn(url).sort();
      let span = ds.length ? Math.round((Date.parse(ds[ds.length - 1]) - Date.parse(ds[0])) / 864e5) : -1;
      const list = span >= 0 && span <= 21 ? Array.from({ length: span + 1 }, (_, i) => addDays(ds[0], i)) : [...new Set(parsed.map(p => p.jour))];
      list.forEach(d => { days[d] = days[d] || []; });
      // si Shyfter dit le poste des vrais shifts (Livraison), ce qui n'a pas de poste (indispo, congé…) est ignoré
      // livreurs + autres postes nommés (le serveur ne garde que les desks, la cuisine est jetée)
      parsed.filter(p => (p.livr === true || (p.livr === false && p.poste) || (!yes && p.livr === null)) && days[p.jour])
        .forEach(p => days[p.jour].push({ nom: p.nom, debut: p.debut, fin: p.fin, livr: p.livr, poste: p.poste }));
    }
    const today = ymd(new Date());
    Object.keys(days).forEach(d => { if (d < addDays(today, -1) || d > addDays(today, 35)) delete days[d]; });
    return { days, raw, ok, livrT, livrF, off, otherShop, skippedWeeks };
  }
  async function sync(force) {
    if (busy) return; busy = true;
    try {
      let code = clean(localStorage.getItem(KEY));
      if (!code) { code = clean(prompt('Sushi Drive : colle le code d\'équipe ou le lien d\'installation (une seule fois sur cet ordinateur)')); if (code) localStorage.setItem(KEY, code); }
      if (!code) return show('code d\'équipe manquant (double-clic)', false);
      const b = build();
      if (b.raw && !b.ok) return show('format Shyfter non reconnu : Maj+clic ici et envoie le rapport à Claude', false);
      if (!Object.keys(b.days).length && b.otherShop) return show('Shyfter affiche un autre shop (Waterloo ?) : rien envoyé, choisis Wavre', false);
      if (!Object.keys(b.days).length) return show(b.skippedWeeks ? 'aucun livreur sur la vue affichée (filtre ?) : rien envoyé' : 'ouvre l\'onglet Horaires', !b.skippedWeeks);
      const sig = JSON.stringify(b.days);
      if (!force && sig === lastSig && Date.now() - lastAt < EVERY) return show(okMsg(b));
      const res = await f0(SUPABASE + '/rest/v1/rpc/planning_sync', { method: 'POST',
        headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json', 'x-team-code': code },
        body: JSON.stringify({ p_days: b.days }) });
      if (!res.ok) { const t = await res.text(); throw new Error(/code equipe/.test(t) ? 'code d\'équipe refusé : double-clic ici pour le corriger' : /autre shop/.test(t) ? 'horaire d\'un autre shop (Waterloo ?) : choisis Wavre dans Shyfter' : 'erreur ' + res.status); }
      lastSig = sig; lastAt = Date.now(); LOG('envoyé', b); show(okMsg(b));
    } catch (e) { console.warn('[Sushi Drive · Shyfter]', e); show('pas envoyé (' + (e.message || e) + ')', false); }
    finally { busy = false; }
  }
  const okMsg = b => { const n = Object.values(b.days).reduce((a, l) => a + l.filter(x => x.livr !== false).length, 0), j = Object.keys(b.days).length;
    return n + ' shift' + (n > 1 ? 's' : '') + ' livreur · ' + j + ' jour' + (j > 1 ? 's' : '') + ' · ' + new Date().toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }); };
  const clean = v => { v = String(v || '').trim().replace(/^["'\s]+|["'\s]+$/g, ''); const m = v.match(/code=([^&#\s]+)/); if (m) v = m[1]; try { v = decodeURIComponent(v); } catch (e) {} return v.trim(); };

  // ---------- Rapport de dépannage (forme des données, SANS noms, e-mails ni téléphones) ----------
  const isDate = s => /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?/.test(s) || /^\d{1,2}:\d{2}(:\d{2})?$/.test(s);
  function shape(v, d) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return v.length ? [shape(v[0], d + 1), '… ' + v.length] : [];
    if (isObj(v)) { if (d > 4) return '{…}'; const o = {}; Object.keys(v).slice(0, 60).forEach(k => { o[k] = shape(v[k], d + 1); }); return o; }
    if (typeof v === 'string') return isDate(v) ? v : /livr/i.test(v) ? 'texte « livr… »' : 'texte(' + v.length + ')';
    return typeof v;
  }
  // Les différentes sortes de « shifts » reçues (clés remplies, heures, poste, gardé ou non) : sans nom ni texte libre
  function variants() {
    const v = {};
    Object.values(weeks).forEach(w => w.shifts.forEach(s => {
      const keys = Object.keys(s).filter(k => !empty(s[k])).sort().join(','), e = v[keys] = v[keys] || { n: 0, exemples: [], forme: shape(s, 0), valeurs: {} };
      e.n++;
      Object.entries(s).forEach(([k, x]) => { if (/type|kind|status|state|nature|categor|source/i.test(k) && typeof x === 'string' && x.length <= 25) e.valeurs[k] = x; });
      if (e.exemples.length < 4) { const t = times(s); e.exemples.push((t ? t.start.hm + '-' + t.end.hm : '?') + ' livr=' + livr(s) + (isOff(s) ? ' conge' : '') + (gone(s) ? ' supprime' : '')); }
    }));
    return Object.values(v).sort((a, b) => b.n - a.n).slice(0, 12);
  }
  async function copyReport() {
    const b = build();
    const rep = JSON.stringify({ script: '1.3', reponses: report, shops: Object.values(names.departments), lu: { shifts: b.raw, compris: b.ok, livraison: b.livrT, autre_poste: b.livrF, conges_indispos: b.off, semaines_ignorees: b.skippedWeeks, autre_shop: b.otherShop }, variantes: variants(), requete_modele: tpl ? tpl.url.replace(/([?&][^=]*(token|key|auth)[^=]*=)[^&]+/gi, '$1…') : null }, null, 1);
    try { await navigator.clipboard.writeText(rep); show('rapport copié : colle-le à Claude'); } catch (e) { console.log(rep); show('rapport dans la console (F12)'); }
  }

  // ---------- Badge (comme celui de GeoLoc) ----------
  let badge, label;
  function show(txt, ok = true) {
    if (!document.body) return;
    if (!badge) {
      badge = document.createElement('div');
      badge.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:2147483647;display:flex;align-items:center;gap:6px;padding:5px 10px 5px 6px;border-radius:999px;font:600 12px -apple-system,Segoe UI,sans-serif;color:#fff;background:#3d5a45;box-shadow:0 2px 10px rgba(27,31,26,.3);cursor:pointer';
      const mark = document.createElement('i'); mark.style.cssText = 'flex:none;width:14px;height:14px;border-radius:50%;border:3px solid #fff;box-sizing:border-box;background:#a9c79c';
      label = document.createElement('span'); badge.append(mark, label); document.body.appendChild(badge);
      badge.onclick = e => { if (e.shiftKey) return copyReport(); lastSig = ''; if (!replay()) sync(true); };   // la relecture déclenche l'envoi
      badge.ondblclick = () => { const c = clean(prompt('Sushi Drive : colle le code d\'équipe ou le lien d\'installation')); if (c) { localStorage.setItem(KEY, c); lastSig = ''; sync(true); } };
    }
    label.textContent = 'Sushi Drive · ' + txt;
    badge.title = 'Horaire Shyfter -> Sushi Drive (lecture seule)\nClic : renvoyer maintenant · Double-clic : code d\'équipe · Maj+clic : rapport de dépannage';
    badge.style.background = ok ? '#3d5a45' : '#d93b3b';
  }
  document.addEventListener('DOMContentLoaded', () => show('en attente de l\'horaire…'));
  setInterval(() => { if (!replay()) sync(); }, EVERY);   // la relecture déclenche l'envoi (si l'horaire a changé, ou toutes les 10 min)
  LOG('script 1.3 chargé');
})();
