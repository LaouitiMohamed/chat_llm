# Chatbot LLM Local avec Docker

Application de chatbot web conteneurisee avec Docker, connectee a des modeles de langage locaux (LLM) executes sur votre machine via LM Studio et Ollama.

Ce projet fournit une base claire et reutilisable pour tester des conversations avec un LLM local, sans dependre d'un fournisseur cloud.

## Description du projet

Le depot propose une architecture simple et professionnelle:

- Un frontend web leger pour interagir avec le chatbot
- Un backend Node.js pour recevoir les messages et appeler le moteur LLM
- Une execution standardisee via Docker Compose
- Une configuration centralisee par variables d'environnement

Important:

- Aucun modele LLM n'est inclus dans ce depot
- Vous devez installer et configurer votre propre moteur LLM local (ex: Ollama)

## Fonctionnalites

- Interface de chat web accessible depuis un navigateur
- Integration avec des endpoints LLM locaux compatibles
- Gestion des conversations via API backend
- Deploiement simplifie avec Docker Compose
- Configuration flexible via fichier d'exemple d'environnement
- Structure de projet adaptee a un usage demo, prototype ou portfolio

## Architecture

Le projet est organise en trois couches:

- Frontend: interface utilisateur (HTML/CSS/JS)
- Backend: API Node.js/Express, routage des requetes vers le LLM local
- Moteur LLM local: Ollama ou LM Studio (installe hors depot)

Composants principaux:

- `server.js`: logique serveur et integration LLM
- `public/`: interface utilisateur web
- `Dockerfile`: image applicative
- `docker-compose.yml`: orchestration locale
- `docker-compose.vm.yml`: variante de deploiement VM
- `.env.example`: variables d'environnement d'exemple

## Fonctionnement de l'application

Lorsqu'un utilisateur envoie un message:

1. Le frontend transmet la requete au backend via HTTP.
2. Le backend valide l'entree et prepare le prompt.
3. Le backend appelle le moteur LLM local configure.
4. Le moteur LLM genere une reponse.
5. Le backend normalise et renvoie la reponse au frontend.
6. Le frontend affiche la reponse dans l'interface de chat.

Cette separation permet de changer de moteur local sans modifier l'UI.

## Installation (Docker Compose)

Prerequis:

- Docker
- Docker Compose
- LM Studio installe et operationnel sur `192.168.1.13:1234`
- Ollama installe et operationnel sur `192.168.1.210:11434`
- Au moins un modele present dans chaque moteur que vous voulez afficher

Etapes:

1. Cloner le depot.
2. Configurer l'environnement a partir de `.env.example` (voir section suivante).
3. Demarrer l'application:

```bash
docker compose up --build
```

Option VM:

```bash
docker compose -f docker-compose.vm.yml up --build
```

Arret:

```bash
docker compose down
```

## Configuration via .env.example uniquement

La configuration doit etre faite uniquement a partir de `.env.example`.

Procedure:

1. Copier `.env.example` vers `.env` en local.
2. Adapter les valeurs selon votre environnement (host, ports, URL du moteur local, nom de modele, etc.).
3. Conserver `.env` hors versionning.

Bonnes pratiques:

- Ne jamais publier de secrets dans le depot
- Ne conserver que des valeurs d'exemple dans `.env.example`
- Ne pas partager de tokens, mots de passe ou cles API

## Guide d'utilisation

1. Lancer LM Studio et Ollama.
2. Verifier que les modeles souhaites sont disponibles dans chaque moteur.
3. Lancer les conteneurs avec Docker Compose.
4. Ouvrir l'application dans votre navigateur.
5. Envoyer une question dans le chat.
6. Lire la reponse generee par le modele local.

## Securite et bonnes pratiques

- Ne jamais commiter de fichier `.env` reel
- Ne jamais exposer de secrets dans les logs
- Ne pas inclure de modeles LLM dans le depot Git
- Valider les entrees utilisateur cote serveur
- Limiter l'exposition reseau des services au strict necessaire
- Mettre a jour regulierement dependances et images Docker
- Superviser la consommation CPU/RAM selon le modele utilise

## Technologies utilisees

- Node.js
- Express
- HTML/CSS/JavaScript
- Docker
- Docker Compose
- LM Studio et Ollama (configures localement par l'utilisateur)

## Licence

MIT
