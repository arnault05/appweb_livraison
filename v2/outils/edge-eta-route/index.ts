// Supabase Edge Function « eta-route » : temps de trajet AVEC TRAFIC (Google Routes API) pour l'heure de retour des livreurs.
// - La clé Google reste ici (secret GOOGLE_MAPS_KEY), jamais dans l'app.
// - Chaque appel passe d'abord par route_quota_take (code d'équipe + plafonds jour / mois + compteur).
// - Pas de clé, plafond atteint ou erreur Google -> { fallback } : l'app calcule alors avec OpenStreetMap (OSRM).
// - Les points (position du livreur, adresses, shop) ne sont ni enregistrés ni journalisés.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-team-code, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const J = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return J({ error: "POST" }, 405);
  const key = Deno.env.get("GOOGLE_MAPS_KEY");
  if (!key) return J({ fallback: "no_key" });
  const base = Deno.env.get("SUPABASE_URL")!, srv = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  try {
    const body = await req.json().catch(() => ({}));
    const pts = Array.isArray(body.pts) ? body.pts : [];
    // 2 à 12 points [lon, lat] en Belgique et autour (au plus 10 arrêts intermédiaires)
    const okPt = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "number" && isFinite(x))
      && (p[1] as number) > 49 && (p[1] as number) < 52 && (p[0] as number) > 2 && (p[0] as number) < 7;
    if (pts.length < 2 || pts.length > 12 || !pts.every(okPt)) return J({ fallback: "points" });

    // code d'équipe + plafonds + compteur (avec les en-têtes de l'app : clé publique + x-team-code)
    const q = await fetch(base + "/rest/v1/rpc/route_quota_take", {
      method: "POST",
      headers: { apikey: req.headers.get("apikey") || "", Authorization: req.headers.get("authorization") || "",
        "x-team-code": req.headers.get("x-team-code") || "", "Content-Type": "application/json" },
      body: "{}",
    });
    if (!q.ok) return J({ fallback: "code" }, 403);
    const qa = await q.json();
    if (!qa.ok) return J({ fallback: qa.reason || "plafond" });

    const ll = (p: number[]) => ({ location: { latLng: { latitude: p[1], longitude: p[0] } } });
    const g = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": body.detail === true
        ? "routes.duration,routes.distanceMeters,routes.legs.duration,routes.polyline.encodedPolyline" : "routes.duration" },
      body: JSON.stringify({
        origin: ll(pts[0]), destination: ll(pts[pts.length - 1]), intermediates: pts.slice(1, -1).map(ll),
        travelMode: "DRIVE", routingPreference: "TRAFFIC_AWARE", languageCode: "fr-BE", units: "METRIC",
      }),
    });
    const gj = await g.json().catch(() => ({}));
    const sec = gj?.routes?.[0]?.duration ? parseFloat(String(gj.routes[0].duration)) : NaN;
    const report = (ok: boolean, err: string | null) => fetch(base + "/rest/v1/rpc/route_report", {
      method: "POST",
      headers: { apikey: srv, Authorization: "Bearer " + srv, "Content-Type": "application/json" },
      body: JSON.stringify({ p_ok: ok, p_err: err }),
    }).catch(() => {});
    if (!g.ok || !(sec > 0)) {
      await report(false, (gj?.error ? (gj.error.status || g.status) + " : " + (gj.error.message || "") : "HTTP " + g.status).slice(0, 200));
      return J({ fallback: "google" });
    }
    await report(true, null);
    const min = (s: unknown) => Math.round(parseFloat(String(s)) / 6) / 10, r0 = gj.routes[0];
    // detail (écran PC de la desk) : minutes par étape, km et tracé à dessiner sur la carte
    return J(body.detail === true
      ? { min: min(r0.duration), src: "google", legs: (r0.legs || []).map((l: { duration?: string }) => min(l.duration)),
        km: Math.round((r0.distanceMeters || 0) / 100) / 10, poly: r0.polyline?.encodedPolyline || null }
      : { min: min(r0.duration), src: "google" });
  } catch (_e) {
    return J({ fallback: "erreur" });
  }
});
