-- ============================================================
-- Tournée v2 : installation Supabase
-- A coller UNE FOIS dans Supabase > SQL Editor > New query > Run.
-- Remplacer CODE_EQUIPE (une seule fois, étape 1) par le code d'équipe.
-- ============================================================

-- 1. Code d'équipe : toute requête doit envoyer l'en-tête x-team-code avec la bonne valeur.
--    (Depuis déc. 2026 en prod : le code est lu dans private.config (k = 'team_code') et l'admin peut le changer
--     depuis Réglages → Sécurité (rpc admin_team_code_rotate). Le code admin exige aussi le code d'équipe et se
--     bloque 15 min après 10 essais ratés. Le webhook n8n des tickets vérifie le code via rpc/team_ok.)
--    (geoloc_sync, déc. 2026 : deux commandes au même numéro le même soir — ex. une commande programmée la veille —
--     sont gardées séparément : autre client ET autre adresse = autre commande, ext_id « …-111-2 ».)
create or replace function public.team_ok() returns boolean
language sql stable as $$
  select coalesce(current_setting('request.headers', true)::json->>'x-team-code', '') = 'CODE_EQUIPE'
$$;

-- 2. Liste des noms de l'équipe (rôle livreur ou desk)
create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  role text not null default 'livreur' check (role in ('livreur', 'desk')),
  unique (nom, role),
  created_at timestamptz not null default now()
);

-- 3. Livraisons de la soirée
create table if not exists public.deliveries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cree_par text,
  livreur text,
  sac int,
  statut text not null default 'a_attribuer'
    check (statut in ('a_attribuer', 'attribuee', 'livree', 'archivee')),
  livree_at timestamptz,
  nom text, telephone text, canal text default 'direct',
  numero text, appartement text, rue text, code_postal text, ville text,
  paiement text default 'inconnu', montant numeric, monnaie text,
  notes text, commande text, confiance text default 'haute'
);

-- 4. Sécurité : sans le code d'équipe, on ne voit et ne modifie rien.
alter table public.staff enable row level security;
alter table public.deliveries enable row level security;

drop policy if exists staff_team on public.staff;
create policy staff_team on public.staff for all to anon
  using (public.team_ok()) with check (public.team_ok());

drop policy if exists deliveries_team on public.deliveries;
create policy deliveries_team on public.deliveries for all to anon
  using (public.team_ok()) with check (public.team_ok());

-- 5. Effacement automatique : chaque nuit vers 4-5 h du matin, toutes les livraisons sont supprimées.
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'purge_livraisons';
select cron.schedule('purge_livraisons', '0 3 * * *',
  $$delete from public.deliveries where created_at < now() - interval '6 hours'$$);

-- 6. Tournées et retour au shop (ajouté ensuite)
alter table public.deliveries add column if not exists tournee int;
alter table public.staff add column if not exists retour_eta timestamptz;
alter table public.staff add column if not exists retour_min int;
alter table public.staff add column if not exists retour_at timestamptz;
select cron.schedule('reset_retours', '5 3 * * *',
  $$update public.staff set retour_eta = null, retour_min = null, retour_at = null$$);

-- 7. Profil admin (remplacer CODE_ADMIN). Seul l'admin peut supprimer / renommer un profil.
create schema if not exists private;
create table if not exists private.config (k text primary key, v text not null);
insert into private.config values ('admin_code', 'CODE_ADMIN') on conflict (k) do update set v = excluded.v;
revoke all on schema private from anon, authenticated;
create or replace function public.admin_ok(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.team_ok() and exists (select 1 from private.config where k = 'admin_code' and v = p_code) $$;
revoke delete, update on public.staff from anon;
grant update (retour_eta, retour_min, retour_at) on public.staff to anon;
-- + fonctions admin_check, admin_delete_staff, admin_update_staff, admin_reset_soiree (voir migration « admin_profiles »)

-- 8. Stats : journal anonyme public.stats_log (rempli par le déclencheur trg_log_livraison) + vue public.stats_soirees.
--    Aucune donnée client n'y est copiée. Voir la migration « stats_livreurs ».

-- 9. Notifications : table public.push_subs + fonctions get_vapid_public, save_push_sub, push_config, push_targets, push_drop
--    et fonction serveur « notify » (Supabase Edge Function). Les clés VAPID sont dans private.config (jamais dans ce dépôt).

-- 10. Historique : colonnes commande, ville, sac ajoutées à public.stats_log (migration « historique_commandes »). Toujours sans nom, rue ni téléphone.

-- 11. Idées & retours : table public.feedback (envoi par l équipe, lecture réservée à l admin via admin_feedback / admin_feedback_delete).

-- 12. Estimation du retour : deliveries.lat/lon (coordonnées de l adresse, effacées chaque nuit) ; staff.est_eta/est_at (heure estimée, jamais la position du livreur).

-- 13. Crédits IA : table public.ai_usage (date + nombre de tokens par ticket lu, rien d'autre), remplie par n8n via log_ai_usage.
--     Lecture réservée à l'admin : admin_ai_usage (consommation, coût estimé) et admin_set_credit (solde de départ, stocké dans private.config).

-- 14. GeoLoc : colonnes deliveries.source / ext_id / heure_prevue + fonction public.geoloc_sync(p_orders jsonb)
--     appelée par le script v2/outils/geoloc-livro.user.js (installé sur l'ordinateur du shop). Ajoute les commandes en « à attribuer », ne supprime rien.

-- 15. Livreurs en service : staff.service_at (heure à laquelle le livreur a ouvert Livro pendant ce service).
--     L'app ne montre à la desk que les livreurs connectés au service en cours (remise à zéro à 15 h et à 23 h). Effacé chaque nuit.
alter table public.staff add column if not exists service_at timestamptz;
grant update (service_at) on public.staff to anon;
select cron.schedule('reset_service', '6 3 * * *', $$update public.staff set service_at = null$$);

-- 16. Tournées sauvegardées (desk) : deliveries.lot = n° de la tournée préparée sans livreur ; sac = ordre de livraison.
alter table public.deliveries add column if not exists lot int;

-- Adresses « 9201-/ Rue … » (bug Sushi Shop : bâtiment + appartement collés).
-- geoloc_sync met le nombre brut dans num_colle, retire le faux n° et la position GeoLoc (fausse) ;
-- l'app cherche le bon découpage sur la carte et remplit numero / appartement / num_statut ('ok', 'doute' ou 'main').
-- Aussi « 42002 b » (sans « / ») : num_colle « 42002b » -> propositions « 42B appt 002 », « 420B appt 02 ».
-- Seuil : seulement 1000 et plus. « 123 / Chaussée … » (moins de 1000) = vrai n° : on enlève juste le « / »
-- (migration « geoloc_slash_moins_de_1000_vrai_numero »). L'app teste aussi le n° entier sur la carte en premier.
-- num_statut 'main' = adresse corrigée à la main par la desk : geoloc_sync ne l'écrase plus (seule l'heure suit).
alter table public.deliveries add column if not exists num_colle text, add column if not exists num_statut text;
grant select (num_colle, num_statut), insert (num_colle, num_statut), update (num_colle, num_statut) on public.deliveries to anon;
-- (nouvelle version de public.geoloc_sync appliquée par migration « geoloc_numero_colle »)

-- geoloc_sync retire aussi les commandes « à attribuer » (sans livreur ni tournée prête) qui ne sont plus dans la liste
-- GeoLoc depuis plus de 5 min (livrées / annulées / gérées en caisse). Migration « geoloc_sync_remove_gone ».
-- Depuis « geoloc_sync_supprime_apres_1_min » : marquée « hors GeoLoc » au 1er envoi où elle manque, supprimée 1 min après
-- si toujours absente, sauf si elle a un livreur ou est dans une tournée en attente (lot). Les commandes ajoutées à la main restent.

-- La desk peut retirer un livreur du service en cours (il a ouvert l'app mais ne travaille pas) : staff.off_at.
alter table public.staff add column if not exists off_at timestamptz;
grant select (off_at), update (off_at) on public.staff to anon;

-- Alerte de panne GeoLoc : geoloc_sync note l'heure de chaque envoi du Mac (public.geoloc_status.last_at).
-- La desk voit une alerte rouge si rien n'est arrivé depuis plus de 7 min pendant le service. Migration « geoloc_heartbeat ».
create table if not exists public.geoloc_status (id int primary key default 1 check (id = 1), last_at timestamptz, en_attente int);
alter table public.geoloc_status enable row level security;
create policy geoloc_status_read on public.geoloc_status for select to anon using (public.team_ok());
grant select on public.geoloc_status to anon;

-- N° et boîte collés, format élargi (« 9201-/ Rue … » ET « 1215 / Rue … ») + choix proposés quand on n'est pas sûr.
-- num_options = les 2 découpages à proposer (« 1/215,12/15 »), rempli par l'app ; la desk ou le livreur touche le bon.
alter table public.deliveries add column if not exists num_options text;
grant select (num_options), insert (num_options), update (num_options) on public.deliveries to anon;
-- (nouvelle version de public.geoloc_sync appliquée par migration « geoloc_numero_colle_slash_options » :
--  détection sur « numero + rue » avec ^\d{2,}\s*-?\s*/\s*[^\d\s] ; num_options remis à zéro si le brut change)

-- Journal des regroupements (public.tour_log) : à chaque envoi d'une commande à un livreur, on note la commune, la zone
-- (position arrondie ~1 km), l'heure prévue, différée ou non, l'ordre dans la tournée, l'heure d'envoi et de livraison,
-- le nb de commandes en attente et de livreurs au shop à ce moment-là. AUCUNE donnée client (ni nom, ni rue, ni numéro, ni tél.).
-- Pas d'accès depuis l'app (RLS sans politique) ; effacé après 180 jours. Migration « tour_log_regroupements ».

-- Commandes qui quittent la liste « en attente » de GeoLoc (mises en départ sur le PC avant d'être attribuées dans l'app) :
-- elles ne sont PLUS supprimées ; geoloc_sync remplit deliveries.geoloc_gone_at et l'app affiche « hors GeoLoc ».
-- La desk l'attribue ou la supprime. Migration « geoloc_keep_gone_orders ».
alter table public.deliveries add column if not exists geoloc_gone_at timestamptz;
grant select (geoloc_gone_at), update (geoloc_gone_at) on public.deliveries to anon;

-- ---- Retour au shop automatique (les livreurs oublient « Je suis au shop ») ----
-- Chaque minute (pg_cron « auto_retour_shop », schedule '* * * * *') :
--  1. retour annoncé dont l'heure d'arrivée est passée de 5 min -> arrivé (retour effacé) ;
--  2. heure de retour estimée (staff.est_eta) atteinte -> le livreur passe « Au shop » : sa tournée en cours est clôturée
--     (archivée : tout de suite si tout est coché « Livré », sinon 5 min après l'heure estimée ;
--     livree_at = heure estimée pour les commandes non cochées, hors ponctualité),
--     estimation effacée, service_at = maintenant. Seulement si l'estimation date d'après l'envoi de la tournée ;
--  3. tournée entièrement livrée sans retour annoncé -> livraisons archivées (gardées dans les stats) quand le livreur
--     devrait être rentré : le plus tard entre dernière livraison + 25 min et son estimation + 5 min (au plus 90 min).
-- Voir les migrations « auto_retour_shop » et « auto_retour_marge_5min » (fonction public.auto_retour_shop, non appelable depuis l'app).

-- Profil admin en 4 onglets (Stats, Personnel, Alertes, Réglages). Migration « admin_reglages_alertes » :
-- public.app_settings (1 ligne, lecture équipe) : plages de service pour les alertes, délai GeoLoc, distance « au shop » ;
-- public.alert_log (pannes GeoLoc, gardées 90 jours, lecture via admin_alerts) ; cron « check_alerts » toutes les 2 min :
-- GeoLoc muet pendant une plage -> notification push à tous les téléphones admin (push_subs.livreur = '@admin'), puis « rétabli ».
-- La base appelle la fonction notify avec un secret (private.config alert_secret) ; RPC admin : admin_settings_set, admin_alerts,
-- admin_push_sub, admin_push_test, admin_tour_log (journal des tournées sans nom ni adresse, pour la ponctualité).

-- ---- Horaire des livreurs (en attendant l'API Shyfter) ----
-- Chargé depuis les captures de l'horaire. S'il y a des lignes pour aujourd'hui, seuls les livreurs prévus
-- apparaissent pour la desk, de « debut » à « fin » ; ouvrir l'app ne suffit plus. La desk peut ajouter quelqu'un.
-- Sans ligne pour aujourd'hui : comportement d'avant (disponible en ouvrant l'app). Purge après 7 jours.
create table if not exists public.planning (
  id bigint generated always as identity primary key,
  jour date not null, nom text not null, debut time not null, fin time not null
);
create index if not exists planning_jour on public.planning (jour);
alter table public.planning enable row level security;
create policy planning_read on public.planning for select to anon using (team_ok());
grant select on public.planning to anon;
select cron.schedule('purge_planning', '20 3 * * *', $$delete from public.planning where jour < current_date - 7$$);
-- Connexions de l'équipe (admin seulement) : 1re ouverture de l'app du jour et dernière activité, par personne et rôle.
-- Aucune lecture pour l'équipe : écriture via ping(), lecture via admin_presence(code admin).
create table if not exists public.presence (
  nom text not null, role text not null,
  premier_at timestamptz not null default now(), vu_at timestamptz not null default now(),
  primary key (nom, role)
);
alter table public.presence enable row level security;
revoke all on public.presence from anon, authenticated;

create or replace function public.ping(p_nom text, p_role text) returns void
language plpgsql security definer set search_path to '' as $$
declare today date := (now() at time zone 'Europe/Brussels')::date;
begin
  if not public.team_ok() then return; end if;
  if not exists (select 1 from public.staff where nom = p_nom and role = p_role) then return; end if;
  insert into public.presence (nom, role, premier_at, vu_at) values (p_nom, p_role, now(), now())
  on conflict (nom, role) do update set vu_at = now(),
    premier_at = case when (public.presence.premier_at at time zone 'Europe/Brussels')::date < today then now() else public.presence.premier_at end;
end $$;
revoke all on function public.ping(text, text) from public;
grant execute on function public.ping(text, text) to anon;

create or replace function public.admin_presence(p_code text) returns setof public.presence
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.admin_ok(p_code) then raise exception 'code admin invalide'; end if;
  return query select * from public.presence order by vu_at desc;
end $$;
revoke all on function public.admin_presence(text) from public;
grant execute on function public.admin_presence(text) to anon;

-- Ville tapée par le client avec un caractère parasite (« $Wavre ») : public.clean_ville garde de la 1re à la dernière lettre ;
-- geoloc_sync l'applique à chaque commande reçue. Migration « geoloc_ville_nettoyee ».

-- Livreur qui prend lui-même une tournée préparée par la desk (« Tournées prêtes ») : RPC public.take_lot(p_lot, p_nom, p_tour, p_base),
-- atomique (un seul livreur l'obtient, les autres reçoivent 0) ; les commandes sans numéro repartent dans « à attribuer ».
-- Migration « livreur_prend_tournee_prete ».

-- Estimations de retour calées sur les vrais retours. Migration « estimations_calees_sur_vrais_retours » :
-- app_settings.eta_k (facteur × trajet OSRM, départ 1.0 au lieu de +20 % +1 min), eta_stop (min par commande à livrer, départ 3), eta_n ;
-- public.eta_log (livreur, osrm_min, stops, actual_min : AUCUNE donnée client, effacé après 60 jours), rempli par l'app à chaque
-- arrivée au shop vue en direct par le GPS (RPC eta_log_add) ; cron « eta_calibrate » 04:10 : médianes des 21 derniers jours
-- (dès 15 mesures), bornées (facteur 0,7–1,5 ; 1–8 min par arrêt).

-- Horaire Shyfter automatique (script v2/outils/shyfter-sushidrive.user.js, onglet Shyfter ouvert sur le Mac, comme GeoLoc).
-- RPC public.planning_sync(p_days jsonb) : chaque jour reçu remplace l'horaire de ce jour ; seuls nom + heures des shifts
-- « Livraison » (ou, poste inconnu, des personnes qui ont un compte livreur) sont gardés. public.nom_key = nom sans accents/majuscules.
-- app_settings.shyfter_at / shyfter_n : dernière synchro (affichée dans Admin > Réglages). Migration « planning_sync_shyfter ».

-- planning_sync v2 : ne garde que les shifts de 15 min à 12 h (les congés / indispos Shyfter arrivent en 00:00-23:59).
-- Script Shyfter 1.1 : ignore aussi congés / maladie / indisponibilités et, si Shyfter donne le poste, tout ce qui n'est pas « Livraison ».

-- planning_sync v3 : garde « mauvais shop ». Si au moins 4 personnes sont reçues et que plus de la moitié n'ont pas de compte
-- Sushi Drive (staff), l'envoi est refusé ('autre shop') : c'est sans doute l'horaire de Waterloo (le compte Shyfter voit les 2 shops).
-- Script Shyfter 1.2 : lit aussi les « departments » de Shyfter et n'envoie rien quand la page ou le shift est d'un autre shop que Wavre.

-- Alerte Shyfter : app_settings.shyfter_silence_h (défaut 48, réglable 1-336 dans Réglages). check_alerts (cron) ouvre une alerte
-- 'shyfter' dans alert_log + notification admin si plus aucun horaire reçu depuis N h pendant un service ; « Shyfter rétabli » au retour.
-- planning_sync v4 : si au moins un shift reçu est marqué Livraison, ceux sans poste (indispo, congé, manager) sont ignorés.

-- Horaire de l'équipe (bouton calendrier à côté du profil) : planning.role ('livreur' | 'desk') + planning.poste.
-- planning_sync v5 : garde aussi les desks (poste desk/caisse/accueil… ou personne avec un compte desk) ; cuisine et autres postes jetés.
-- « Au shop » / « Arrivent » ne lisent que role = 'livreur'. Script Shyfter 1.3 : envoie le nom du poste.

-- app_settings.drv_prendre (défaut false) : les livreurs voient-ils « Tournées prêtes » / « À attribuer » sur leur téléphone ?
-- Coupé : ils ne voient que leur tournée et se mettent les commandes sur le PC du shop (mode desk). Interrupteur dans Réglages.

-- Estimations réglables par l'admin (Réglages > Estimations de retour) : eta_auto (calage de nuit on/off), eta_k, eta_stop,
-- eta_marge_min (ajoutée à chaque estimation, livreur + desk + « Je rentre »), retour_marge_min (« Au shop » auto, 5 min par défaut,
-- utilisée par auto_retour_shop). eta_calibrate ne touche plus eta_k / eta_stop quand eta_auto = false.

-- Google Maps (trafic en direct) pour les heures de retour : Edge Function « eta-route » (source : v2/outils/edge-eta-route/index.ts),
-- secret GOOGLE_MAPS_KEY. route_quota_take (code d'équipe + plafonds gmaps_cap_day 250 / gmaps_cap_month 4800 + compteur route_usage),
-- route_report (service_role : dernier succès / erreur), admin_route_usage (compteur pour l'admin). Sans clé / au plafond / erreur :
-- l'app calcule avec OSRM. Calcul seulement aux moments clés (départ du shop, après chaque livraison, « Je rentre », retard).
-- eta_log.src = 'google' | 'osrm' : le facteur trajet n'est calé (et appliqué) que sur OSRM.
-- planning_sync v7 (migration « planning_sync_vrais_shifts_desks_wavre ») : seuls les vrais shifts passent (livr = true, ou poste desk) ;
-- sans poste = indispo / dispo / congé, jamais un shift. Desk acceptée seulement si la personne a un compte desk Wavre
-- (public.nom_cle = nom_key sans emoji ni symbole) ; un envoi sans desk de Wavre (Shyfter sur Waterloo) ne touche pas aux desks déjà là.
-- planning_sync v8 (« planning_sync_controle_shop_par_jour ») : contrôle « autre shop » aussi jour par jour pour les livreurs :
-- si la plupart des livreurs d'un jour n'ont pas de compte Wavre, ce jour n'est pas remplacé. Créer les comptes des nouveaux livreurs.
-- staff.tel (migration « staff_numero_telephone ») : GSM encodé par chacun dans Profil → Mon numéro (format +32… ou 04…, chiffres seuls).
-- La desk touche un livreur pour voir son numéro + Appeler ; le livreur a un bouton téléphone (en haut) vers la desk en service (horaire Shyfter).
-- Code pointage des livreurs (migration « codes_pointage_livreurs ») : table public.staff_codes (RLS, aucun accès direct).
-- code_caisse_set(nom, code) depuis le profil du livreur ; code_caisse_a(nom) = déjà encodé ? ; codes_caisse() lu seulement par l'écran desk
-- (fiche du livreur + Profil → Codes pointage des livreurs). Jamais chargé sur le téléphone d'un livreur.

-- « Je viens au shop » (début de service, renfort…) : heure d'arrivée annoncée par le livreur, visible par la desk dans « Arrivent ».
alter table public.staff add column if not exists vient_eta timestamptz, add column if not exists vient_at timestamptz;
grant select (vient_eta, vient_at), update (vient_eta, vient_at) on public.staff to anon;

-- ===== Takeaway (lecture seule, extension du PC du shop) : tables takeaway_orders / takeaway_diag / takeaway_status, deliveries.tk_annulee,
-- fonctions takeaway_apply / takeaway_find / takeaway_sync / takeaway_diag_add, trigger takeaway_on_delivery, cron purge_takeaway.
-- Migration complète : takeaway_lecture_v1 (voir l'historique des migrations Supabase).
-- 16. Takeaway v0.2 (migration « takeaway_v02_passee_at ») : takeaway_orders.passee_at (heure de la commande chez Takeaway) ; lien ±2 h autour de passee_at ; paiement de l'extension 0.1 ignoré.
-- 17. Notification admin Takeaway (migration « takeaway_notif_admin ») : app_settings.tk_notif (Réglages), takeaway_notify : nouvelle commande (commune, montant, paiement, heure ; jamais nom/rue/téléphone) puis « liée à GeoLoc ».
-- 18. Lien par code (migration « takeaway_lien_code ») : la caisse met la référence Takeaway devant le nom du client (deliveries.nom) ; tk_code_of(nom) = takeaway_orders.commande -> lien sûr, prioritaire, et n°/boîte de Takeaway appliqués (sauf n° choisi à la main par la desk).
-- 19. Numéro relais Takeaway (migration « takeaway_tel_code ») : takeaway_orders.tel_code + deliveries.tel_code (code à taper après l'appel) ; bouton livreur tel:numéro,code. Extension 0.3.
-- 20. Ventes Takeaway (migration « takeaway_ventes ») : tk_ventes_cmd + tk_ventes_lignes (produits, catégories, options, prix, heure ; aussi les retraits). Aucune donnée client, gardé sans limite, admin seulement (RLS, rien pour anon). Extension 0.4.
