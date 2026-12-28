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

### RÈGLE N° 1 (27/12/2026) : le moins de retard cumulé possible
**On additionne les minutes de retard de toutes les commandes et on choisit la proposition où le total est le plus petit.**
La commande la plus en retard n'est PAS prioritaire d'office : foncer chez elle peut en mettre d'autres en retard.
Une commande déjà en retard peut prendre 2 min de plus si ça permet d'en livrer une autre à l'heure.

Exemple (départ 18:00 ; A prévue 18:15, sur le chemin, à 10 min ; B prévue 18:05, au bout, à 20 min ; 2 min par remise) :

| Ordre | A (18:15) | B (18:05) | Retard cumulé | Clients en retard |
|---|---|---|---|---|
| A puis B (le bon) | 18:10, à l'heure | 18:22, 17 min | **17 min** | 1 |
| B puis A | 18:32, 17 min | 18:20, 15 min | 32 min | 2 |

Pour le calcul :
- retard d'une commande = max(0, heure d'arrivée estimée - heure prévue) ; livrer en avance ne rapporte rien ;
- compter TOUTES les commandes : celles de la tournée, celles qui restent au shop et celles que le livreur prendra à son retour
  (une longue tournée peut coûter plus de retard à celles qui attendent) ;
- la même règle sert à l'ordre des arrêts, au regroupement (ensemble ou séparées) et au choix du livreur ;
- à total égal : le moins de clients en retard, puis le plus petit « pire retard », puis le trajet le plus court.

Fonctionnement voulu : la desk indique seulement quelles commandes sont prêtes, l'app propose les tournées (livreur + ordre),
la desk valide ou ignore. L'ordre se calcule (temps de trajet + heures prévues) : l'IA peut servir à expliquer ou à apprendre
les habitudes, pas à deviner le calcul.

À demander à Loïc avant de coder :
- une seule commande avec 40 min de retard, est-ce mieux que deux avec 20 min ? (même total) Y a-t-il un maximum à ne jamais dépasser ?
- à partir de combien de minutes un client est-il « en retard » ? (les stats de l'app comptent à partir de 10 min)
- qui touche « prête », la cuisine ou la desk ?
À faire avant de la montrer aux desks : rejouer la règle sur les tournées déjà collectées et comparer avec ce que les desks ont fait.

### Retour de Loïc (14/12/2026) — ce que les suggestions doivent prendre en compte
- **La cuisine** : l'app ne sait pas quand une commande sera prête. Un regroupement « rentable en trajet » ne vaut rien
  si la cuisine ne peut pas sortir les commandes à temps. → Il faut un signal « prête » (ou au moins le temps depuis l'arrivée).
- **Les exceptions humaines** : client pressé, oubli à aller rapporter, cuisine qui ralentit… La desk fait parfois exprès
  des groupements « pas logiques ». → Suggestions = aide, jamais obligatoires ; ignorer doit coûter 0 effort.
- **Le bon critère n'est pas la distance mais le retard total** : passer d'abord par une commande « sur le chemin » même si
  une autre, loin, est déjà en retard — on retarde à peine la lointaine et on évite un gros retard à celle du chemin.
  → Optimiser la somme des retards, pas les km (devenu la règle n° 1 ci-dessus).
- Tout ce que Loïc explique aux desks quand il les forme au dispatch = les règles à écrire noir sur blanc avant de coder.

## Km et essence : règles décidées (28/12/2026)

- À l'essai sur la vraie app pour trois comptes livreurs (`app_settings.km_comptes` ; `null` = ouvert à tous).
- Km comptés : au plus ceux des livraisons + 10 %. À revoir après l'essai.
- Voiture perso : photo du compteur obligatoire au départ et à la fin. Plein : photo obligatoire.
- Un livreur ne peut jamais prendre plus que son solde, compté au centième de litre (la base refuse).
- But : remplacer à terme l'app Sushi Shop KM. Reste à faire avant : solde de départ de chacun, onglet admin sur la vraie app.
