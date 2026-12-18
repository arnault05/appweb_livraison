// Sushi Drive · Takeaway — tourne DANS la page Takeaway : recopie (sans rien changer) les réponses JSON que la page reçoit
// et les passe à content.js. Aucune requête n'est modifiée, bloquée ni envoyée par ce fichier.
(function () {
  if (window.__sdTk) return; window.__sdTk = 1;
  const post = (kind, url, data) => { try { window.postMessage({ __sdtk: 1, kind, url: String(url || ''), data }, '*'); } catch (e) {} };
  const parse = t => {
    if (typeof t !== 'string' || t.length < 2 || t.length > 3e6) return null;
    const s = t.trim(), c = s[0]; if (c !== '{' && c !== '[') return null;
    try { return JSON.parse(s); } catch (e) { return null; }
  };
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
    const oo = X.open, os = X.send;
    X.open = function (m, u) { try { this.__sdUrl = u; } catch (e) {} return oo.apply(this, arguments); };
    X.send = function () {
      try { this.addEventListener('load', () => { try {
        let d = null;
        if (this.responseType === 'json') d = this.response;
        else if (!this.responseType || this.responseType === 'text') d = parse(this.responseText);
        if (d && typeof d === 'object') post('xhr', this.responseURL || this.__sdUrl, d);
      } catch (e) {} }); } catch (e) {}
      return os.apply(this, arguments);
    };
  }
  // WebSocket (commandes en direct) : SignalR (séparateur \x1e) et socket.io (« 42[...] ») compris
  const OW = window.WebSocket;
  if (OW) {
    const W = function (url, prot) {
      const ws = prot === undefined ? new OW(url) : new OW(url, prot);
      try { ws.addEventListener('message', e => { if (typeof e.data !== 'string') return;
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
