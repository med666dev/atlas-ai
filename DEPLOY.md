# Mettre le site en ligne (gratuit, ~10 minutes)

Le site a besoin d'un petit serveur Node pour cacher la clé API.
Le plus simple et gratuit : GitHub + Render.

## Étape 1 — GitHub (5 min)

1. Crée un compte sur https://github.com si tu n'en as pas.
2. Clique sur **New repository**. Nom : `atlas-ai`. Coche **Public**. Crée.
3. Sur la page du dépôt vide, clique **uploading an existing file**.
4. Dézippe `atlas-ai-site.zip` sur ton ordinateur, ouvre le dossier `site`,
   et glisse **tous les fichiers** dans la page GitHub (index.html, styles.css,
   app.js, agents.js, server.js, package.json, render.yaml, README.md, DEPLOY.md,
   et `.env.example`).
5. Clique **Commit changes**.

Important : `.env` ne doit JAMAIS être sur GitHub. Seul `.env.example` y va.

## Étape 2 — une clé gratuite (3 min)

1. Va sur https://aistudio.google.com/apikey
2. **Create API key** → copie la clé (elle commence souvent par `AIza...`).
3. Garde-la de côté, tu la colles à l'étape 3.

## Étape 3 — Render (3 min)

1. Va sur https://render.com et clique **Get Started** → connecte-toi avec GitHub.
2. **New +** → **Web Service** → choisis ton dépôt `atlas-ai` → **Connect**.
3. Render lit `render.yaml` tout seul. Vérifie :
   - Runtime : **Node**
   - Build Command : `npm install`
   - Start Command : `node server.js`
   - Instance Type : **Free**
4. Dans **Environment Variables**, ajoute :
   - `OPENAI_API_KEY` = ta clé Google
   - `LLM_BASE_URL` = `https://generativelanguage.googleapis.com/v1beta/openai/`
   - `LLM_MODEL` = `gemini-3.5-flash-lite`
   - (audio, optionnel) `TTS_MODEL` = `gemini-3.8-flash-tts`, `TTS_VOICE` = `Kore`
     (voir https://ai.google.dev/gemini-api/docs/speech-generation pour les voix
     et le nom du modèle TTS du moment)
5. **Create Web Service**. Attends 2–3 minutes.
6. Tu obtiens une adresse du type `https://atlas-ai-xxxx.onrender.com` — c'est ton site.

## À savoir

- Chaque visiteur peut coller sa propre clé Gemini dans le panneau de chat
  (bouton en forme de clé). Elle reste dans son navigateur et ne touche pas
  ton quota. Sans clé personnelle, le site utilise celle du serveur.

- Le plan gratuit de Render met le site en veille après 15 min sans visite.
  La première visite après une veille met ~30 secondes à répondre. C'est normal.
- Si tu changes le nom du site, modifie `BRAND` dans `agents.js` : tout se met à jour.
- Pour changer un agent (son comportement), modifie son champ `system` dans `agents.js`.
- Chaque réponse a un bouton **Écouter** (lecture / stop) et un bouton
  **Télécharger** le fichier audio (WAV). L'audio passe par `/api/tts`, qui
  utilise la même clé et compte dans la même limite que le texte. Si l'audio
  échoue, la réponse reste lisible et un petit message s'affiche.
- Si un modèle renvoie une erreur, le nom a peut-être changé : prends le nom
  exact du modèle gratuit du moment sur le site du fournisseur, et change
  seulement `LLM_MODEL` dans Render.
