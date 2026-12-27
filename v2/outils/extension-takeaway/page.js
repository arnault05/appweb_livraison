// Sushi Drive · Takeaway — tourne DANS la page Takeaway : recopie (sans rien changer) les réponses JSON que la page reçoit
// et les passe à content.js. Aucune requête de la page n'est modifiée ni bloquée.
// Depuis la 0.6 : la liste des commandes (GET api/orders, déjà demandée par la page au chargement) est redemandée toutes les minutes,
// à l'identique, avec la session déjà ouverte dans la page. Lecture seule : jamais rien d'autre qu'un GET sur cette liste.
// Les identifiants de session restent dans la page : ils ne sont ni enregistrés, ni passés à content.js, ni envoyés ailleurs que chez Takeaway.
(function () {
  if (window.__sdTk) return; window.__sdTk = 1;
  const AUTH = /openid-connect|\/token\b|\/secrets\b/i;   // réponses de connexion : jamais recopiées
  const post = (kind, url, data) => { try { if (AUTH.test(String(url || ''))) return; window.postMessage({ __sdtk: 1, kind, url: String(url || ''), data }, location.origin); } catch (e) {} };
  const parse = t => {
    if (typeof t !== 'string' || t.length < 2 || t.length > 3e6) return null;
    const s = t.trim(), c = s[0]; if (c !== '{' && c !== '[') return null;
    try { return JSON.parse(s); } catch (e) { return null; }
  };
  let wsEvent = () => {};
  // Messages binaires (MQTT, utilisé par Takeaway pour annoncer les commandes) : on sort le JSON des paquets « PUBLISH »
  function mqtt(url, buf) {
    const b = new Uint8Array(buf); let i = 0, n = 0;
    while (i < b.length && n++ < 50) {
      const type = b[i] >> 4; let len = 0, mul = 1, j = i + 1, c;
      do { c = b[j++]; if (c === undefined) return; len += (c & 127) * mul; mul *= 128; } while (c & 128 && mul <= 2097152);
      if (j + len > b.length) return;   // pas du MQTT, ou paquet coupé : la relecture de la liste s'en charge
      if (type === 3) {
        const t = new TextDecoder().decode(b.subarray(j, j + len)), k = t.search(/[{[]/), d = k < 0 ? null : parse(t.slice(k));
        if (d) post('mqtt', url, d); wsEvent(!!d);
      }
      i = j + len;
    }
  }
  // fetch
  const of = window.fetch;
  if (of) window.fetch = function () {
    const p = of.apply(this, arguments);
    p.then(r => { try { if (!/json|text\/plain/i.test(r.headers.get('content-type') || '')) return;
      r.clone().text().then(t => { const d = parse(t); if (d) post('fetch', r.url, d); }).catch(() => {}); } catch (e) {} }).catch(() => {});
    return p;
  };
  // XMLHttpRequest
  const X = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  if (X) {
    const oo = X.open, os = X.send, oh = X.setRequestHeader;
    X.open = function (m, u) { try { this.__sdUrl = u; this.__sdM = String(m || 'GET').toUpperCase(); this.__sdH = {}; } catch (e) {} return oo.apply(this, arguments); };
    X.setRequestHeader = function (k, v) { try { if (this.__sdH) this.__sdH[k] = v; } catch (e) {} return oh.apply(this, arguments); };
    X.send = function () {
      try { this.addEventListener('load', () => { try {
        let d = null;
        if (this.responseType === 'json') d = this.response;
        else if (!this.responseType || this.responseType === 'text') d = parse(this.responseText);
        learn(this, d);
        if (d && typeof d === 'object') post('xhr', this.responseURL || this.__sdUrl, d);
      } catch (e) {} }); } catch (e) {}
      return os.apply(this, arguments);
    };

    // ---- relire la liste des commandes toutes les minutes ----
    const EVERY = 60000, MIN_GAP = 30000;
    const abs = u => { try { return new URL(u, location.href); } catch (e) { return null; } };
    const isList = u => u && u.protocol === 'https:' && u.hostname === 'live-orders-api.takeaway.com' && /^\/api\/orders\/?$/.test(u.pathname);
    const authKey = h => Object.keys(h || {}).find(k => /^authorization$/i.test(k));
    let tpl = null, token = '', listAt = 0, pauseUntil = 0, errs = 0, refused = '', running = false;
    const st = { relues: 0, echecs: 0, dernier: 0, ws: 0, ws_cmd: 0, lu: 0 };   // compteurs pour le dépannage (aucune donnée client)
    const state = () => post('sd-etat', '', { modele: !!tpl, relues: st.relues, echecs: st.echecs, dernier: st.dernier, suite: errs, lu: st.lu, ws: st.ws, ws_cmd: st.ws_cmd });
    function learn(x, d) {   // retient la demande de la page (adresse + en-têtes) et la session en cours
      const u = abs(x.responseURL || x.__sdUrl); if (!u || x.status < 200 || x.status > 299) return;
      if (d && typeof d.access_token === 'string' && /openid-connect\/token/.test(u.pathname)) {   // la page a renouvelé sa session
        const k = tpl && authKey(tpl.h); if (k && token && tpl.h[k] === 'Bearer ' + token) tpl.h[k] = 'Bearer ' + d.access_token;
        token = d.access_token; return;
      }
      if (u.hostname !== 'live-orders-api.takeaway.com') return;
      const k = authKey(x.__sdH);
      if (isList(u) && x.__sdM === 'GET' && Array.isArray(d)) { tpl = { url: u.href, h: Object.assign({}, x.__sdH), wc: x.withCredentials }; listAt = st.lu = Date.now(); errs = 0; pauseUntil = 0; state(); }
      else if (k && tpl && authKey(tpl.h)) tpl.h[authKey(tpl.h)] = x.__sdH[k];   // session la plus récente utilisée par la page
    }
    function reread() {
      if (!tpl || running || Date.now() < pauseUntil) return;
      const k = authKey(tpl.h), au = k ? tpl.h[k] : '';
      if (refused && refused === au && Date.now() - st.refusedAt < 300000) return;   // session refusée : on attend que la page la renouvelle
      running = true; listAt = Date.now();
      const x = new XMLHttpRequest();
      const end = ok => { if (!running) return; running = false; st.dernier = x.status || 0;
        if (ok) { st.relues++; errs = 0; refused = ''; st.lu = Date.now(); }
        else { st.echecs++; errs++; if (x.status === 401 || x.status === 403) { refused = au; st.refusedAt = Date.now(); } else pauseUntil = Date.now() + Math.min(600000, EVERY * Math.pow(2, errs)); }
        state(); };
      try {
        oo.call(x, 'GET', tpl.url, true); Object.keys(tpl.h).forEach(h => { try { oh.call(x, h, tpl.h[h]); } catch (e) {} });
        x.withCredentials = !!tpl.wc; x.timeout = 20000;
        x.onload = () => { const d = x.status === 200 ? parse(x.responseText) : null; if (Array.isArray(d)) post('relire', tpl.url, d); end(Array.isArray(d)); };
        x.onerror = x.ontimeout = x.onabort = () => end(false);
        os.call(x);
      } catch (e) { end(false); }
    }
    setInterval(() => { if (Date.now() - listAt >= EVERY - 5000) reread(); }, 10000);
    let soonT = 0;
    wsEvent = isOrder => { st.ws++; if (isOrder) st.ws_cmd++;   // Takeaway annonce quelque chose : on relit la liste tout de suite (au plus 1 fois / 30 s)
      if (!soonT) soonT = setTimeout(() => { soonT = 0; reread(); }, Math.max(2000, listAt + MIN_GAP - Date.now())); };
  }
  // WebSocket (commandes en direct) : SignalR (séparateur \x1e) et socket.io (« 42[...] ») compris
  const OW = window.WebSocket;
  if (OW) {
    const W = function (url, prot) {
      const ws = prot === undefined ? new OW(url) : new OW(url, prot);
      try { ws.addEventListener('message', e => {
        if (e.data instanceof ArrayBuffer) { try { mqtt(url, e.data); } catch (err) {} return; }
        if (e.data instanceof Blob) { if (e.data.size < 3e6) e.data.arrayBuffer().then(a => mqtt(url, a)).catch(() => {}); return; }
        if (typeof e.data !== 'string') return;
        e.data.split('\x1e').forEach(part => { const d = parse(part.replace(/^\d+/, '')); if (d) post('ws', url, d); }); }); } catch (e) {}
      return ws;
    };
    W.prototype = OW.prototype; ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(k => { try { W[k] = OW[k]; } catch (e) {} });
    window.WebSocket = W;
  }
  // EventSource
  const OE = window.EventSource;
  if (OE) {
    const E = function (url, cfg) {
      const es = new OE(url, cfg);
      try { es.addEventListener('message', e => { const d = parse(e.data); if (d) post('sse', url, d); }); } catch (e) {}
      return es;
    };
    E.prototype = OE.prototype; window.EventSource = E;
  }
})();
