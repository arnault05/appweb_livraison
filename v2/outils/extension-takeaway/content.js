// Sushi Drive · Takeaway — extension du PC du shop (lecture seule : rien n'est jamais modifié ni envoyé à Takeaway).
// 1. page.js recopie les données que la page Takeaway reçoit déjà (commandes) ;
// 2. ici, on en tire pour chaque livraison : adresse (rue, n°, boîte), position, téléphone, remarque, paiement, montant, annulation ;
// 3. on les envoie à Sushi Drive (takeaway_sync), qui complète la commande GeoLoc correspondante.
// 0.6 : la liste est relue toutes les minutes (voir page.js) ; une commande d'hier ou de plus de 12 h part SANS adresse, téléphone ni remarque.
// 0.7 : l'heure de la dernière lecture réussie est envoyée (alerte seulement si la lecture ne marche plus) ;
// si la liste n'est plus lisible depuis 5 min, la page se recharge toute seule (voir « Rechargement de secours »).
// 0.8 : point en bas à gauche de la page des commandes. Vert = liste vraiment lue il y a moins de 2 min 30 et envoyée ; gris = pas (encore) lue ; étiquette rouge = souci.
// Découverte : tant que la lecture n'est pas réglée, on envoie aussi la FORME des données (noms des champs, valeurs masquées
// ici sur le PC : aucun nom, téléphone ni adresse ne part dans ce journal) pour pouvoir écrire la lecture exacte.
(function () {
  'use strict';
  const VERSION = '0.8';
  const HOSTS = /(^|\.)(takeaway|justeattakeaway)\.com$/i;
  if (!HOSTS.test(location.hostname)) return;
  if (window.__sdTkContent) return; window.__sdTkContent = true;
  const TOP = window === window.top;
  const LOG = (...a) => console.log('[Sushi Drive · Takeaway]', ...a);
  LOG(VERSION, 'actif sur', location.hostname, TOP ? '(page)' : '(cadre)');

  const SUPABASE = 'https://leqxkzbbnmgbvsehwxax.supabase.co';
  const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxlcXhremJibm1nYnZzZWh3eGF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMjY2NDQsImV4cCI6MjExMTYwMjY0NH0.l0tbnGSgR9H3I33MtTRu3-HOiN-T3CnPpEgnPlqxoWY'; // clé publique
  const KEY = 'sd_team_code';

  // ---- page.js dans la page (avant ses premières requêtes) ----
  (function inject(n) {
    const root = document.head || document.documentElement;
    if (!root) { if (n < 200) setTimeout(() => inject(n + 1), 5); return; }
    try { const s = document.createElement('script'); s.src = chrome.runtime.getURL('page.js'); s.onload = () => s.remove(); root.appendChild(s); }
    catch (e) { LOG('injection impossible', e); }
  })(0);

  // ---- code d'équipe : demandé une fois, gardé dans l'extension (pas dans la page Takeaway) ----
  const clean = v => { v = String(v || '').trim().replace(/^["'\s]+|["'\s]+$/g, ''); const m = v.match(/code=([^&#\s]+)/); if (m) v = m[1]; try { v = decodeURIComponent(v); } catch (e) {} return v.trim(); };
  let code = '';
  const store = chrome.storage && chrome.storage.local;
  const ready = new Promise(res => { try { store.get(KEY, o => { code = clean(o && o[KEY]); res(); }); } catch (e) { res(); } });
  function askCode() { const c = clean(prompt('Sushi Drive · Takeaway : colle le code d\'équipe ou le lien d\'installation (une seule fois)'));
    if (c) { code = c; try { store.set({ [KEY]: c }); } catch (e) {} } return c; }

  // ---- badge (comme celui de GeoLoc) ----
  let badge = null, label = null, mark = null, envoiOk = false, souci = '';
  const LISTE = TOP && location.hostname === 'live-orders.takeaway.com';   // ailleurs (connexion, cadres) : rien quand tout va bien
  function show(txt, ok = true) {
    envoiOk = ok; souci = ok ? '' : txt;
    if (ok && !LISTE) { if (badge) badge.style.display = 'none'; return; }
    if (!badge) {
      if (!document.body) return;
      badge = document.createElement('div');
      badge.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:2147483647;display:flex;align-items:center;gap:6px;padding:5px 10px 5px 6px;border-radius:999px;font:600 12px -apple-system,Segoe UI,sans-serif;color:#fff;background:#3d5a45;box-shadow:0 2px 10px rgba(27,31,26,.3);cursor:pointer';
      mark = document.createElement('i'); mark.style.cssText = 'flex:none;width:14px;height:14px;border-radius:50%;border:3px solid #fff;box-sizing:border-box;background:#a9c79c';
      label = document.createElement('span'); badge.append(mark, label); document.body.appendChild(badge);
      badge.onclick = () => { lastSig = ''; flush(true); };
      badge.ondblclick = () => { if (askCode()) { lastSig = ''; flush(true); } };
    }
    if (ok) return point();
    mark.style.display = label.style.display = 'block'; badge.style.width = badge.style.height = 'auto'; badge.style.padding = '5px 10px 5px 6px'; badge.style.border = '0'; badge.style.boxSizing = 'content-box';
    label.textContent = 'Takeaway · ' + txt;
    badge.title = 'Sushi Drive · Takeaway ' + VERSION + ' · ' + txt + '\nClic : renvoyer maintenant. Double-clic : changer le code d\'équipe.';
    badge.style.background = '#d93b3b'; badge.style.display = 'flex';
  }
  // Le point ne se fie qu'à « lu » (dernière lecture réussie de la liste) : une page ouverte mais déconnectée ne peut pas rester verte
  const FRAIS = 150000, JAMAIS = 180000, lisible = () => lu > 0 && Date.now() - lu < FRAIS;
  function point() {
    if (!badge) return; const v = lisible() && envoiOk;
    mark.style.display = label.style.display = 'none'; badge.style.width = badge.style.height = '14px'; badge.style.padding = '0'; badge.style.boxSizing = 'border-box'; badge.style.border = '2px solid #fff';
    badge.style.background = v ? '#2fa84f' : '#9a9a9a'; badge.style.display = 'flex'; badge.dataset.etat = v ? 'vert' : 'gris';
    badge.title = 'Sushi Drive · Takeaway ' + VERSION + ' · ' + (v ? 'commandes lues' : 'commandes pas lues pour le moment') + (lu ? ' · dernière lecture ' + new Date(lu).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }) : '') + '\nClic : renvoyer maintenant. Double-clic : changer le code d\'équipe.';
  }
  if (LISTE) setInterval(() => {   // à part de l'envoi : le point change même si un envoi reste bloqué
    if (souci) return; if (!lu && Date.now() - T0 > JAMAIS) show('commandes pas lues : connecte-toi ou recharge la page (F5)', false); else point(); }, 5000);

  // ===================== Découverte : forme des données, valeurs masquées =====================
  const KEEP = /^(true|false|cash|online|paid|unpaid|card|ideal|bancontact|paypal|payconiq|creditcard|delivery|pickup|takeaway|asap|eur|new|pending|accepted|confirmed|rejected|declined|cancell?ed|canceled|delivered|completed|ready|preparing|in_?delivery|on_?the_?way|picked_?up|kitchen|open|closed)$/i;
  function mask(v) {
    if (typeof v === 'string') {
      if (KEEP.test(v) || /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(v)) return v;   // valeurs « techniques » (PAID, CASH_ON_DELIVERY…)
      if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(v)) return 'date-iso';
      return 's:' + v.slice(0, 40).replace(/[0-9]/g, '9').replace(/[^\s9.,:/+\-@#()]/g, 'a');
    }
    if (typeof v === 'number') return Number.isInteger(v) ? (Math.abs(v) < 1000 ? v : 'int' + String(Math.abs(v)).length) : (Math.abs(v) < 1000 ? Math.round(v * 100) / 100 : 'num');
    return v;
  }
  function shape(x, d) {
    if (d > 9) return '…';
    if (Array.isArray(x)) return x.length ? [shape(x[0], d + 1)].concat(x.length > 1 ? [shape(x[1], d + 1), '…' + x.length] : []) : [];
    if (x && typeof x === 'object') { const o = {}; Object.keys(x).slice(0, 80).forEach(k => { o[String(k).slice(0, 60)] = shape(x[k], d + 1); }); return o; }
    return mask(x);
  }
  const keysOf = s => JSON.stringify(s, (k, v) => (v && typeof v === 'object') ? v : typeof v);
  const pathOf = u => { try { const x = new URL(u, location.href); return x.host + x.pathname.replace(/[0-9a-f]{8,}(-[0-9a-f]{4,})*/gi, ':id').replace(/\d{2,}/g, ':n'); } catch (e) { return String(u).slice(0, 120); } };
  const seen = new Set(), diagQ = [];
  let diagSent = 0;
  function diag(kind, url, data) {
    if (diagSent > 400) return;
    const sh = shape(data, 0), p = pathOf(url), sig = kind + p + keysOf(sh);
    if (seen.has(sig)) return; seen.add(sig);
    diagQ.push({ kind, path: p, shape: sh }); diagSent++;
  }
  function domDiag(out) {   // déjà masqué (libellés exacts + valeurs masquées) : envoyé tel quel
    const sig = 'dom' + JSON.stringify(out.map(x => x.l || typeof x.v));
    if (seen.has(sig) || diagSent > 400) return; seen.add(sig); diagQ.push({ kind: 'dom', path: pathOf(location.href), shape: out }); diagSent++;
  }
  // repères dans l'écran : libellés (« Adresse », « Téléphone »…) + forme masquée du texte qui suit
  // seulement des libellés EXACTS (jamais une vraie adresse ou un nom : « Rue Haute » ne correspond pas)
  const LBL = /^(adresse( de livraison)?|delivery address|address|adres|bezorgadres|t[ée]l[ée]phone|t[ée]l\.?|phone( number)?|gsm|telefoon(nummer)?|remarques?|opmerking(en)?|commentaires?|comments?|notes?|instructions?|paiement|payment( method)?|mode de paiement|betaling|betaalmethode|total|totaal|sous-total|subtotal|prix|price|frais de livraison|delivery fee|bezorgkosten|pourboire|tip|fooi|livraison|delivery|bezorging|à emporter|pickup|afhalen|bo[iî]te|bus|n[°o]|num[ée]ro|commande|order|bestelling|heure|time|tijd|client|klant|customer|esp[eè]ces|cash|contant|en ligne|online|pay[ée]e?|betaald|paid|annul[ée]e?|cancell?ed|geannuleerd|nouvelle|new|nieuw|confirm[ée]e?|confirmed|bevestigd)\s*:?$/i;
  function domScan() {
    if (!document.body) return;
    const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n, prevLbl = null;
    while ((n = w.nextNode()) && out.length < 150) {
      const t = n.nodeValue.replace(/\s+/g, ' ').trim(); if (!t) continue;
      if (t.length <= 30 && LBL.test(t)) { prevLbl = t; out.push({ l: t, c: String(n.parentElement && n.parentElement.className || '').replace(/[^\w -]/g, '').slice(0, 60) }); }
      else if (prevLbl) { out.push({ v: mask(t) }); prevLbl = null; }
    }
    if (out.length) domDiag(out);
  }

  // ===================== Lecture des commandes (règles générales, affinées après la découverte) =====================
  const nk = k => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
  const F = {
    id: ['id', 'orderid', 'uuid', 'orderuuid', 'orderkey', 'guid'],
    ref: ['publicreference', 'reference', 'ordernumber', 'ordercode', 'displayid', 'friendlyid', 'shortcode', 'ordernr', 'publicid', 'referencenumber', 'orderreference', 'code', 'number'],
    street: ['street', 'streetname', 'straat', 'straatnaam', 'rue', 'address1', 'addressline1', 'line1', 'streetaddress'],
    house: ['housenumber', 'streetnumber', 'huisnummer', 'houseno', 'housenr', 'number', 'nr', 'numero'],
    box: ['box', 'bus', 'boite', 'housenumberaddition', 'addition', 'housenumbersuffix', 'apartment', 'apartmentnumber', 'flat', 'suffix', 'toevoeging'],
    cp: ['postcode', 'postalcode', 'zipcode', 'zip', 'postcodeid'],
    city: ['city', 'town', 'locality', 'place', 'plaats', 'woonplaats', 'ville', 'municipality', 'cityname'],
    lat: ['lat', 'latitude'], lon: ['lng', 'lon', 'long', 'longitude'],
    phone: ['phone', 'phonenumber', 'telephone', 'telephonenumber', 'mobile', 'mobilenumber', 'mobilephone', 'customerphone', 'customerphonenumber', 'tel', 'phoneno', 'telefoon', 'telefoonnummer'],
    note: ['remarks', 'remark', 'note', 'notes', 'comment', 'comments', 'customernote', 'customerremarks', 'customercomment', 'deliverynote', 'deliveryremarks', 'deliveryinstructions', 'instructions', 'driverinstructions', 'opmerking', 'opmerkingen', 'extrainfo', 'additionalinfo', 'addressremarks'],
    pay: ['paymentmethod', 'paymenttype', 'paymentmethodtype', 'payment', 'paymentoption', 'paytype', 'paidwith', 'paymentmethodname', 'betaalmethode'],
    paid: ['ispaid', 'paid', 'alreadypaid', 'prepaid', 'paidonline', 'onlinepaid', 'ispaidonline'],
    total: ['total', 'totalprice', 'totalamount', 'ordertotal', 'grandtotal', 'totaltopay', 'totalinclvat', 'totalwithvat', 'amounttopay', 'totalcents', 'totalpricecents', 'amount', 'price'],
    status: ['status', 'state', 'orderstatus', 'orderstate'],
    time: ['requestedtime', 'requesteddeliverytime', 'deliverytime', 'expecteddeliverytime', 'duetime', 'requestedfor', 'plannedtime', 'requestedat', 'deliverat', 'deliveryat', 'promisedtime'],
    type: ['deliverytype', 'ordertype', 'fulfillmenttype', 'fulfilmenttype', 'servicetype', 'fulfillmentmethod']
  };
  const SKIP = /restaurant|store|shop|vendor|merchant|partner|branch|courier|driver|rider/i;   // adresses qui ne sont pas celles du client
  const ITEMS = /^(items|products|lines|orderlines|orderitems|basket|cart|products)$/;
  function own(o, list) {
    for (const k of Object.keys(o)) { const v = o[k]; if (list.includes(nk(k)) && v !== null && v !== undefined && v !== '') return { k, v }; }
    return null;
  }
  // cherche dans l'objet et ses sous-objets (pas ceux du restaurant / livreur)
  function deep(o, list, depth = 3, filt) {
    const q = [[o, 0]];
    while (q.length) { const [x, d] = q.shift();
      if (!filt || filt(x)) { const r = own(x, list); if (r && (typeof r.v !== 'object' || list === F.pay || list === F.total || list === F.time)) return r; }
      if (d >= depth) continue;
      for (const k of Object.keys(x)) { const v = x[k]; if (v && typeof v === 'object' && !Array.isArray(v) && !SKIP.test(k)) q.push([v, d + 1]); }
    }
    return null;
  }
  const isAddr = x => !!own(x, F.street);
  const str = v => (v === null || v === undefined) ? null : String(typeof v === 'object' ? (v.value ?? v.name ?? v.text ?? '') : v).replace(/\s+/g, ' ').trim() || null;
  function money(r) {
    if (!r) return null; let v = r.v, k = nk(r.k);
    if (v && typeof v === 'object') { const a = own(v, ['amount', 'value', 'total', 'cents', 'amountcents', 'centamount']); if (!a) return null; if (/cent/.test(nk(a.k))) k += 'cents'; v = a.v; }
    let n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^\d,.-]/g, '').replace(',', '.'));
    if (!isFinite(n)) return null;
    if (/cent/.test(k) || (Number.isInteger(n) && n >= 1000)) n = n / 100;   // montants en centimes
    return n > 0 && n < 1000 ? Math.round(n * 100) / 100 : null;
  }
  function payOf(o) {
    const p = deep(o, F.pay, 2), pd = deep(o, F.paid, 2);
    const t = p ? (typeof p.v === 'object' ? String(p.v.method || p.v.type || p.v.name || '') : String(p.v)) : '';
    if (/cash|contant|esp[eè]ce|bar(geld)?|on_?delivery|at_?door/i.test(t)) return 'especes';
    if (/online|ideal|bancontact|paypal|card|credit|visa|master|apple|google|payconiq|sofort|klarna|voucher|paid|prepaid/i.test(t)) return 'paye';
    if (pd && (pd.v === true || /^(true|yes|1)$/i.test(String(pd.v)))) return 'paye';
    return null;
  }
  const hhmm = v => { if (!v) return null; const s = String(v);
    if (/^\d{1,2}:\d{2}/.test(s)) return s.slice(0, 5);
    const d = new Date(s); return isNaN(d) ? null : d.toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Brussels' }); };
  const phoneOf = v => { let t = String(v || '').replace(/[^\d+]/g, ''); if (t.startsWith('00')) t = '+' + t.slice(2); return /^\+?\d{8,15}$/.test(t) ? t : null; };
  // « 12 bus 3 », « 12/3 », « 12-3 », « 12 bte 3 » -> n° 12, boîte 3
  function splitHouse(h) {
    const s = String(h || '').trim(); if (!s) return {};
    const m = s.match(/^(\d{1,4}\s?[a-zA-Z]?)\s*(?:[/-]|\b(?:bte|bt|bus|bo[iî]te|b)\b\.?)\s*([\w-]{1,6})$/i);
    return m ? { numero: m[1].replace(/\s/g, ''), boite: m[2] } : { numero: s.slice(0, 20) };
  }
  // adresse en une ligne : « Rue Haute 12 bus 3, 1300 Wavre »
  function parseLine(s) {
    s = String(s || ''); const cpm = s.match(/\b(\d{4})\s+([A-Za-zÀ-ÿ' -]+)\s*$/);
    const head = (cpm ? s.slice(0, cpm.index) : s).replace(/[,\s]+$/, '');
    const m = head.match(/^(.*?[A-Za-zÀ-ÿ'.])\s+(\d{1,4}.*)$/) || head.match(/^(\d{1,4}\S*)\s+(.+)$/);
    let rue = head, h = null;
    if (m) { if (/^\d/.test(m[1])) { h = m[1]; rue = m[2]; } else { rue = m[1]; h = m[2]; } }
    return Object.assign({ rue: rue.trim() || null, code_postal: cpm ? cpm[1] : null, ville: cpm ? cpm[2].trim() : null }, splitHouse(h));
  }
  function addressOf(o) {
    // objet adresse (le plus proche, hors restaurant)
    let a = null; const q = [[o, 0]];
    while (q.length && !a) { const [x, d] = q.shift(); if (isAddr(x) && x !== o) a = x; else if (isAddr(x) && d === 0 && own(x, F.cp)) a = x;
      if (d < 3) for (const k of Object.keys(x)) { const v = x[k]; if (v && typeof v === 'object' && !Array.isArray(v) && !SKIP.test(k)) q.push([v, d + 1]); } }
    if (a) {
      const st = own(a, F.street), hs = own(a, F.house), bx = own(a, F.box), cp = own(a, F.cp), ci = own(a, F.city);
      let r = { rue: str(st && st.v), code_postal: str(cp && cp.v), ville: str(ci && ci.v) };
      if (hs) Object.assign(r, splitHouse(str(hs.v))); else if (r.rue) { const p = parseLine(r.rue); if (p.numero) Object.assign(r, { rue: p.rue, numero: p.numero, boite: p.boite }); }
      if (bx && str(bx.v)) r.boite = str(bx.v).slice(0, 20);
      const la = deep(a, F.lat, 2), lo = deep(a, F.lon, 2);
      if (la && lo && Math.abs(+la.v - 50.5) < 2 && Math.abs(+lo.v - 4.5) < 3) { r.lat = +la.v; r.lon = +lo.v; }
      if (r.code_postal) r.code_postal = (String(r.code_postal).match(/\d{4}/) || [r.code_postal])[0];
      return r;
    }
    const line = deep(o, ['address', 'fulladdress', 'deliveryaddress', 'formattedaddress', 'addresstext', 'customeraddress'], 2);
    return line && typeof line.v === 'string' ? parseLine(line.v) : null;
  }
  function orderOf(o) {
    const keys = Object.keys(o).map(nk);
    const signal = keys.some(k => F.total.includes(k) || ITEMS.test(k) || k === 'customer' || F.pay.includes(k) || F.paid.includes(k));
    if (!signal) return null;
    const idr = own(o, F.id), ref = own(o, F.ref.filter(k => k !== 'number' || !isAddr(o)));
    if (!idr && !ref) return null;
    const ty = deep(o, F.type, 2); if (ty && /pick|collect|afhaal|emporter|takeout|self/i.test(String(ty.v))) return { skip: true };
    const ad = addressOf(o), ph = deep(o, F.phone, 3), nt = deep(o, F.note, 3);
    if (!ad && !ph) return null;
    const st = own(o, F.status), tm = deep(o, F.time, 2);
    return Object.assign({}, ad || {}, {
      tk_id: String((idr || ref).v).slice(0, 80), commande: ref ? String(ref.v).slice(0, 30) : null,
      heure: tm ? hhmm(typeof tm.v === 'object' ? (tm.v.from || tm.v.start || tm.v.time || '') : tm.v) : null,
      telephone: ph ? phoneOf(ph.v) : null, remarque: nt ? (str(nt.v) || '').slice(0, 500) || null : null,
      paiement: payOf(o), montant: money(deep(o, F.total, 1)),
      annulee: !!(st && /cancel|annul|reject|refus|declin/i.test(String(typeof st.v === 'object' ? JSON.stringify(st.v) : st.v)))
    });
  }
  // ===================== Lecture exacte : live-orders.takeaway.com (api/orders), vue le 20/12 =====================
  // { id, status, public_reference, delivery_type, placed_date, requested_time, restaurant_estimated_delivery_time, remarks,
  //   payment: { method: online|cash…, pays_with }, customer_total, customer: { street, street_number, postcode, city, phone_number, display_phone_number, phone_masking_code } }
  // Le nom du client n'est jamais lu.
  const isJet = x => x && typeof x === 'object' && 'public_reference' in x && x.customer && typeof x.customer === 'object' && ('delivery_type' in x || 'payment' in x);
  // ce qui est vendu (pour les stats de ventes / promos) : produits, options, prix. Jamais le client ni les remarques.
  const nb = v => { const n = Number(v); return isFinite(n) ? Math.round(n * 100) / 100 : null; };
  const ventesOf = (x, paiement, tot) => ({ sous_total: nb(x.subtotal), frais: nb(x.delivery_fee), remises: nb(x.discounts_total), total: tot ?? null, paiement,
    produits: (Array.isArray(x.products) ? x.products : []).slice(0, 100).map(p => ({ code: str(p.code), nom: str(p.name), cat: str(p.category_name),
      qte: Number.isInteger(p.quantity) ? p.quantity : 1, pu: nb(p.amount), total: nb(p.total_amount),
      options: (Array.isArray(p.specifications) ? p.specifications : []).slice(0, 30).map(o => ({ nom: str(o.name), prix: nb(o.amount) })) })) });
  function jetOrder(x) {
    const c = x.customer || {}, pm = x.payment || {};
    const meth = String(pm.method || x.payment_type || '').toLowerCase();
    const paiement = /cash|contant|esp/.test(meth) ? 'especes' : /online|paid|card|ideal|bancontact|paypal|payconiq|apple|google/.test(meth) ? 'paye' : null;
    const tot = [x.customer_total, x.restaurant_total, x.subtotal].map(Number).find(n => isFinite(n) && n > 0);
    // retrait au shop : seulement pour les ventes (aucune adresse ni téléphone envoyé)
    if (x.delivery_type && x.delivery_type !== 'delivery') return { tk_id: String(x.id ?? x.public_reference).slice(0, 80), commande: str(x.public_reference), retrait: true,
      passee_at: str(x.placed_date || x.created_at), annulee: /cancel|reject|declin|refus|annul/i.test(String(x.status || '')), ventes: ventesOf(x, paiement, tot) };
    let remarque = str(x.remarks);
    const pw = Number(pm.pays_with);
    if (paiement === 'especes' && isFinite(pw) && pw > 0 && tot && pw > tot) remarque = (remarque ? remarque + ' · ' : '') + 'Paie avec ' + String(Math.round(pw * 100) / 100).replace('.', ',') + ' €';
    return Object.assign({ rue: str(c.street), code_postal: str(c.postcode) && (String(c.postcode).match(/\d{4}/) || [str(c.postcode)])[0], ville: str(c.city) }, splitHouse(str(c.street_number)), {
      tk_id: String(x.id ?? x.public_reference).slice(0, 80), commande: str(x.public_reference),
      heure: hhmm(x.requested_time || x.restaurant_estimated_delivery_time || x.delivery_service_delivery_time),
      passee_at: str(x.placed_date || x.created_at),
      telephone: phoneOf(c.display_phone_number) || phoneOf(c.phone_number),
      tel_code: (String(c.phone_masking_code || '').replace(/\D/g, '') || null),   // numéro relais : code à taper après l'appel
      remarque: remarque ? remarque.slice(0, 500) : null, paiement, montant: tot ? Math.round(tot * 100) / 100 : null,
      annulee: /cancel|reject|declin|refus|annul/i.test(String(x.status || '')), ventes: ventesOf(x, paiement, tot ? Math.round(tot * 100) / 100 : null)
    });
  }
  // Moment de référence d'une commande : le plus tard entre passée et demandée (une commande passée hier pour ce soir n'est pas « vieille »)
  const refOf = x => { const t = [x.placed_date, x.created_at, x.requested_time, x.restaurant_estimated_delivery_time, x.delivery_service_delivery_time].map(v => v ? Date.parse(v) : NaN).filter(isFinite); return t.length ? Math.max(...t) : null; };
  // Vieille = plus de 12 h, ou d'avant 3 h du matin (heure où Sushi Drive efface les données des clients) : on ne renvoie plus rien sur le client
  function cutoff(now = Date.now()) { const b = new Date(now); b.setHours(3, 0, 0, 0); if (+b > now) b.setDate(b.getDate() - 1); return Math.max(+b, now - 12 * 3600e3); }
  const SANS_CLIENT = ['tk_id', 'commande', 'passee_at', 'retrait', 'annulee', 'ventes'];   // de quoi tenir les stats de ventes, rien d'autre
  const orders = new Map();   // tk_id -> commande (36 h max)
  function scan(x, d, strict) {   // strict : seulement les vraies commandes Takeaway (messages en direct)
    if (d > 8 || !x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.slice(0, 300).forEach(v => scan(v, d + 1, strict)); return; }
    const j = isJet(x); if (j) jetSeen = true;
    const o = j ? jetOrder(x) : strict ? null : orderOf(x);
    if (o && !o.skip) { const prev = orders.get(o.tk_id) || {}; const m = Object.assign({}, prev); Object.keys(o).forEach(k => { if (o[k] !== null && o[k] !== undefined) m[k] = o[k]; });
      m.annulee = !!(prev.annulee || o.annulee); m._at = Date.now(); m._ref = Math.max(prev._ref || 0, (j && refOf(x)) || 0) || Date.now(); orders.set(o.tk_id, m); return; }
    if (o && o.skip) return;
    Object.keys(x).forEach(k => scan(x[k], d + 1, strict));
  }

  let nMsg = 0, jetSeen = false, etat = null, etatAt = 0, lu = 0;   // lu : dernière lecture réussie de la liste
  // Compteurs de la relecture (combien de fois, combien d'échecs) : 10 min après l'ouverture puis toutes les heures, pour le dépannage
  function etatDiag() { if (!etat || !TOP) return; etatAt = Date.now();
    const o = {}; ['modele', 'relues', 'echecs', 'dernier', 'suite', 'ws', 'ws_cmd'].forEach(k => { o[k] = typeof etat[k] === 'boolean' ? etat[k] : Number(etat[k]) || 0; });
    diagQ.push({ kind: 'etat', path: 'extension ' + VERSION, shape: o }); }
  setTimeout(etatDiag, 600000); setInterval(etatDiag, 3600000);
  window.addEventListener('message', e => {
    if (e.source !== window || !e.data || e.data.__sdtk !== 1) return;
    if (e.data.kind === 'sd-etat') { etat = e.data.data || {}; if (+etat.lu > lu) { lu = +etat.lu; sauve(); } return; }
    nMsg++;
    try { scan(e.data.data, 0, e.data.kind === 'mqtt' || e.data.kind === 'relire'); } catch (err) { LOG('lecture', err); }
    if (e.data.kind === 'relire' || e.data.kind === 'mqtt') setTimeout(() => flush(false), 300);   // nouveauté : envoyée tout de suite
    if (!jetSeen) try { diag(e.data.kind, e.data.url, e.data.data); } catch (err) {}   // journal de découverte : seulement tant qu'on ne reconnaît pas les commandes
  });

  // ===================== Envoi =====================
  async function rpc(fn, body) {
    const r = await fetch(SUPABASE + '/rest/v1/rpc/' + fn, { method: 'POST',
      headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json', 'x-team-code': code }, body: JSON.stringify(body) });
    if (!r.ok) { const t = await r.text(); throw new Error(/code equipe/.test(t) ? 'code d\'équipe refusé (double-clic ici)' : 'erreur ' + r.status); }
    return r.json();
  }
  const T0 = Date.now(), SIGNE = 120000;
  let lastSig = '', lastAt = 0, busy = false, lastOut = null;
  async function flush(force) {
    if (busy) return; busy = true;
    try {
      await ready;
      if (!code) { if (TOP) show('code d\'équipe manquant (double-clic)', false); return; }
      if (diagQ.length) await rpc('takeaway_diag_add', { p_items: diagQ.splice(0, 30) });
      const cut = cutoff();
      for (const [k, v] of orders) if (v._ref < Date.now() - 36 * 3600e3 || v._at < Date.now() - 12 * 3600e3) orders.delete(k);
      const list = [...orders.values()].sort((a, b) => b._at - a._at).slice(0, 150).map(o => {
        if (o._ref < cut) { const c = {}; SANS_CLIENT.forEach(k => { if (o[k] !== undefined) c[k] = o[k]; }); return c; }
        const c = Object.assign({}, o); delete c._at; delete c._ref; return c; });
      const sig = JSON.stringify(list), now = Date.now();
      // la page principale envoie au moins toutes les 2 min, même sans commande : signe de vie + ancienneté de la dernière lecture, pour l'alerte
      if ((list.length || TOP) && (list.length || lu || now - T0 > 60000) && (force || !lastAt || sig !== lastSig || now - lastAt > SIGNE)) {
        lastOut = await rpc('takeaway_sync', { p_orders: list, p_version: VERSION, p_lu_s: lu ? Math.max(0, Math.round((now - lu) / 1000)) : null }); lastSig = sig; lastAt = now;
      }
      const t = new Date().toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' });
      if (TOP || list.length) show(list.length ? list.length + ' commande' + (list.length > 1 ? 's' : '') + (lastOut && lastOut.liees ? ' · ' + lastOut.liees + ' liée' + (lastOut.liees > 1 ? 's' : '') : '') + ' · ' + t
        : (nMsg ? 'en écoute · ' + t : 'en attente de la page · ' + t));
      if (LISTE && !lu && now - T0 > JAMAIS) show('commandes pas lues : connecte-toi ou recharge la page (F5)', false);
      if (TOP && (muet() || (etat && etat.suite >= 5))) show('commandes plus lues : recharge la page (F5)', false);
    } catch (e) { LOG('envoi', e); if (TOP) show('pas envoyé (' + (e.message || e) + ')', false); }
    finally { busy = false; }
  }

  // ===================== Rechargement de secours (F5 automatique) =====================
  // Seulement sur la page des commandes, si elle a déjà été lue dans cet onglet et ne l'est plus depuis 5 min (2 min 30 + PANNE), et si personne ne s'en sert
  // (ni souris ni clavier depuis 2 min). Au plus une fois toutes les 10 min, et 3 fois de suite sans succès : ensuite on attend quelqu'un (badge rouge + alerte).
  const PANNE = 150000, CALME = 120000, ECART = 600000, ESSAIS = 3, OUBLI = 3 * 3600e3, TIC = 15000;
  const MEM = 'sdTkRecharge';   // { lu, at, n } : garde le fil après le rechargement (cet onglet seulement, aucune donnée client)
  const mem = () => { try { return JSON.parse(sessionStorage.getItem(MEM)) || {}; } catch (e) { return {}; } };
  const garde = o => { try { sessionStorage.setItem(MEM, JSON.stringify(o)); return mem().at === o.at; } catch (e) { return false; } };
  function sauve() { const m = mem(); garde({ lu, at: m.at || 0, n: 0 }); }   // lecture réussie : le compteur d'essais repart à zéro
  let touche = 0, malDepuis = 0, tic = 0;
  const muet = () => !!malDepuis && Date.now() - malDepuis >= PANNE;
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'].forEach(t => window.addEventListener(t, e => { if (e.isTrusted) touche = Date.now(); }, { capture: true, passive: true }));
  function secours() {
    const now = Date.now(), m = mem();
    if (now - tic > 180000) malDepuis = 0; tic = now;   // PC sorti de veille : on laisse d'abord la relecture se refaire
    if (!m.lu || now - lu < 150000) { malDepuis = 0; return; }   // jamais lue dans cet onglet (connexion, autre page) ou lecture en ordre
    if (!malDepuis) malDepuis = now;
    if (!muet() || navigator.onLine === false || now - touche < CALME || now - (m.at || 0) < ECART) return;
    const n = now - (m.at || 0) > OUBLI ? 0 : m.n || 0; if (n >= ESSAIS) return;
    if (garde({ lu: m.lu, at: now, n: n + 1 })) { LOG('liste plus lue : la page se recharge'); location.reload(); }   // sans mémoire possible : jamais, pour ne pas tourner en boucle
  }
  if (TOP && location.hostname === 'live-orders.takeaway.com') setInterval(secours, TIC);

  ready.then(() => { if (!code && TOP) askCode(); });
  setInterval(() => flush(false), 15000);
  setInterval(() => { if (!jetSeen) try { domScan(); } catch (e) {} }, 60000);
  setTimeout(() => { if (!jetSeen) try { domScan(); } catch (e) {} flush(true); }, 8000);
})();
