# Idées gardées pour plus tard

## Suggestions de tournées (desk)
Objectif : proposer des regroupements (ex. 3 commandes à Chaumont-Gistoux ensemble, celle de Wavre seule),
la desk garde le dernier mot (« Utiliser » ou ignorer).

Règles proposées (à ajuster avec les vraies données) :
- 3 commandes max par tournée (4 si très proches) ;
- écart max de 20 min entre les heures prévues d'une même tournée ;
- ~3 km max entre deux adresses d'une même tournée ;
- différées pas suggérées avant 30 min de leur heure ;
- adresse douteuse (« ! ») jamais suggérée tant qu'elle n'est pas corrigée.

Données collectées en attendant : table `public.tour_log` (depuis le 14/12/2026), une ligne par commande envoyée :
commune, zone ~1 km, heure prévue, différée, n° de tournée et ordre, heure d'arrivée / d'envoi / de livraison,
nb de commandes en attente et de livreurs au shop au moment de l'envoi. Aucune donnée client.
À analyser avant de coder : taille des tournées, communes regroupées ensemble, écarts d'heures acceptés par les desks.

### Retour de Loïc (14/12/2026) — ce que les suggestions doivent prendre en compte
- **La cuisine** : l'app ne sait pas quand une commande sera prête. Un regroupement « rentable en trajet » ne vaut rien
  si la cuisine ne peut pas sortir les commandes à temps. → Il faut un signal « prête » (ou au moins le temps depuis l'arrivée).
- **Les exceptions humaines** : client pressé, oubli à aller rapporter, cuisine qui ralentit… La desk fait parfois exprès
  des groupements « pas logiques ». → Suggestions = aide, jamais obligatoires ; ignorer doit coûter 0 effort.
- **Le bon critère n'est pas la distance mais le retard total** : passer d'abord par une commande « sur le chemin » même si
  une autre, loin, est déjà en retard — on retarde à peine la lointaine et on évite un gros retard à celle du chemin.
  → Optimiser la somme des retards (et le pire retard), pas les km.
- Tout ce que Loïc explique aux desks quand il les forme au dispatch = les règles à écrire noir sur blanc avant de coder.
