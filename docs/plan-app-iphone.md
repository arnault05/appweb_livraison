# Plan : app iPhone Sushi Drive (position en arrière-plan)

> Statut : **plan seulement**, rien n'est codé. À lancer après la session de janvier.
> Décisions prises : livreurs surtout sur **iPhone** · compte Apple Developer **au nom d'Arnault** · Android plus tard.

## 1. Pourquoi une app

Sur iPhone, une app web (même installée sur l'écran d'accueil) est **mise en pause dès qu'elle n'est plus à l'écran**.
Donc aujourd'hui, quand le livreur est dans Waze :

| Fonction | Aujourd'hui | Avec l'app |
|---|---|---|
| Heure d'arrivée chez le client (desk) | figée jusqu'à la réouverture de l'app | mise à jour en continu |
| Temps de retour au shop | idem | en continu |
| « Arrivé au shop » | détecté seulement à l'ouverture de l'app | détecté seul en arrivant au parking |

C'est la **seule** raison de faire l'app. Tout le reste (écrans, desk, GeoLoc) ne change pas.

## 2. Principe technique

- **Capacitor** : la même app web (`v2/index.html`) dans une coque d'app iPhone. Pas de réécriture.
- Module **@capacitor-community/background-geolocation** (gratuit, MIT) :
  - iOS : mode d'arrière-plan « location » + autorisation **« Lorsque l'app est active »** suffit
    (le suivi lancé app ouverte continue en arrière-plan, avec la pastille bleue en haut de l'écran).
    → **Pas besoin de l'autorisation « Toujours »** (plus simple et mieux accepté par les livreurs).
  - mise à jour tous les ~100 m (batterie).
- Dans le code web : si l'app tourne dans Capacitor → on utilise le module natif ; sinon → comportement actuel.
  Une seule base de code, l'app web continue de marcher pour ceux qui n'ont pas l'app.
- **Chargement** : l'app ouvre l'adresse GitHub Pages (`/v2/`) → les corrections web arrivent sans republier l'app.
  Point à tester : le mode hors ligne (service worker dans l'app iPhone). Si ça coince → on embarque les fichiers dans l'app.

### Ce que fait le suivi en arrière-plan

| Moment | Action (calcul sur le téléphone) | Envoyé à la base |
|---|---|---|
| En tournée | heure d'arrivée à la commande en cours (max 1×/45 s, seulement si ±1 min) | `est_eta` |
| Retour au shop | temps de retour recalculé | `retour_eta` / `retour_min` |
| À < 120 m du shop | arrivée détectée | « arrivé » (efface le retour, archive les livrées) |
| Hors service / déconnecté | **suivi arrêté** | rien |

## 3. Vie privée (inchangé, à garder absolument)

- La **position ne quitte jamais le téléphone** : seules l'heure d'arrivée et « arrivé » sont envoyées.
- Suivi **seulement pendant le service**, arrêt à la déconnexion ou en fin de service.
- Texte d'autorisation iPhone :
  « Sushi Drive utilise ta position pendant ton service pour prévenir la desk de ton heure d'arrivée. Ta position n'est jamais envoyée ni enregistrée. »
- Prévenir les livreurs par écrit (1 phrase dans le tuto) : obligation d'information employeur en Belgique.
- Une politique de confidentialité courte (page dans le repo) : exigée par Apple.

## 4. Distribution sur les iPhone

| Étape | Comment | Limite |
|---|---|---|
| **Test** (2-3 livreurs) | TestFlight « interne » : chaque livreur ajouté dans App Store Connect avec son identifiant Apple | pas de vérification Apple ; version valable 90 jours |
| **Toute l'équipe** | **App « non listée »** (Unlisted) : prévue par Apple pour employés/franchisés, installée via un lien privé, introuvable dans l'App Store | 1 vérification Apple (quelques jours), pas d'expiration |

## 5. Qui fait quoi

### Arnault (≈ 2 h en tout, hors attente)
1. Créer le **compte Apple Developer** (individuel, 99 $/an) sur developer.apple.com. Validation : 1-2 jours.
   - Le nom affiché comme vendeur sera « Arnault Lambillotte ». Passage en société possible plus tard (numéro D-U-N-S).
2. Installer **Xcode** sur le Mac (gratuit, App Store, ~15 Go d'espace disque).
3. Récupérer le projet, ouvrir dans Xcode, se connecter avec le compte Apple, cliquer « Archive » → « Distribute » (je guide pas à pas).
4. Récolter les identifiants Apple des livreurs testeurs.

### Claude
1. Projet Capacitor dans `app/` (config, icône, écran de démarrage, textes d'autorisation).
2. Pont « position native » dans `v2-test/index.html` (+ test en simulateur de trajets avec Playwright côté web).
3. Arrêt du suivi hors service / déconnexion.
4. Page politique de confidentialité + phrase dans le tuto livreur.
5. Guide pas à pas Xcode / TestFlight / app non listée.

## 6. Étapes et durée

| # | Étape | Durée |
|---|---|---|
| 0 | Compte Apple + Xcode (Arnault) | 1-2 jours d'attente |
| 1 | Projet Capacitor + pont position | 1-2 jours |
| 2 | 1re version sur ton iPhone (câble, sans TestFlight) | ½ journée |
| 3 | Test réel 1 service (toi) : batterie, précision, arrivée au shop | 1 service |
| 4 | TestFlight interne : 2-3 livreurs, 1 semaine | 1 semaine |
| 5 | App non listée pour toute l'équipe | quelques jours (vérification Apple) |

## 7. Risques

| Risque | Parade |
|---|---|
| Batterie | mise à jour tous les ~100 m, arrêt hors service ; mesurer pendant l'étape 3 |
| Livreur refuse la position | l'app marche quand même comme aujourd'hui (mise à jour à l'ouverture) |
| Refus Apple pour l'app non listée | rester sur TestFlight (republier tous les 90 jours, 10 min) |
| Hors ligne dans l'app | embarquer les fichiers dans l'app au lieu de charger GitHub Pages |
| iOS coupe le suivi après un long arrêt | relancé à chaque ouverture de l'app (comme aujourd'hui) |

## 8. Avant de lancer (checklist)

- [ ] Session de janvier terminée
- [ ] Compte Apple Developer actif
- [ ] Xcode installé sur le Mac
- [ ] Loïc d'accord (information des livreurs)
- [ ] 2-3 livreurs testeurs volontaires
