# Tournée : outil perso de livraison

Web app mobile (iPhone, écran d'accueil) : je photographie les tickets avant de partir, l'IA lit nom, adresse, téléphone et paiement, puis chaque fiche propose des boutons en 1 tap : Waze, Plans, Appeler, SMS, Copier l'adresse, Livré.

## Architecture
- `index.html` : une seule page, sans dépendances. Les photos sont compressées sur le téléphone (environ 1600 px) avant l'envoi.
- Back : workflow n8n Cloud « Sushi - lecture tickets livraison » (webhook `POST /webhook/sushi-ticket`) → vérification d'un code d'accès → Claude vision → JSON.
- Aucune clé API dans ce dépôt. Le code d'accès n'est pas dans le code : il est saisi une fois et reste sur le téléphone.

## Données clients
- n8n : sauvegarde des exécutions désactivée (réussies, en erreur, manuelles).
- Téléphone : les fiches sont gardées dans le stockage local (pour survivre au passage dans Waze), puis effacées automatiquement après 6 h, ou avec le bouton « Fin de tournée ».
- Pas de base de données, pas de logs.

## Installation sur iPhone
1. Ouvrir `https://arnault05.github.io/appweb_livraison/#code=<CODE>` dans Safari.
2. Partager → « Sur l'écran d'accueil ».
