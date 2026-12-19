# ATLAS AI — site de 10 agents

Site complet, prêt à lancer : 10 agents spécialisés, chacun avec son prompt,
une interface de chat, et un petit serveur Node qui garde la clé API côté serveur.

## 1. Lancer en local

```bash
cd site
cp .env.example .env     # puis ouvre .env et colle ta clé
node server.js
```

Ouvre http://localhost:3000

Sans clé API, le site s'affiche normalement mais les agents répondent
« il faut une clé API ». C'est voulu : rien ne casse, rien ne fuit.

Chaque visiteur peut aussi coller sa propre clé Gemini dans le panneau de chat
(bouton en forme de clé, en haut à droite). Elle reste dans son navigateur
(localStorage) et n'est envoyée qu'au serveur du site.

## 2. Trouver une clé sans payer

Trois options ont un vrai palier gratuit, sans carte bancaire.
Dans `.env`, tu changes `LLM_BASE_URL` et `LLM_MODEL` en même temps que la clé.

### Google AI Studio (Gemini) — le plus simple
1. Va sur https://aistudio.google.com/apikey et crée une clé (compte Google, pas de carte).
2. Dans `.env` :
```
OPENAI_API_KEY=ta_cle_google
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
LLM_MODEL=gemini-3.5-flash-lite
```

### Groq — très rapide, palier gratuit
1. https://console.groq.com/keys
2. Dans `.env` :
```
OPENAI_API_KEY=ta_cle_groq
LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_MODEL=llama-3.3-70b-versatile
```

### OpenRouter — modèles gratuits
1. https://openrouter.ai/keys
2. Dans `.env` :
```
OPENAI_API_KEY=ta_cle_openrouter
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_MODEL=meta-llama/llama-3.3-70b-instruct:free
```

Les noms de modèles changent souvent. Si un modèle renvoie une erreur,
ouvre la page du fournisseur et prends le nom exact du modèle gratuit du moment.

Le serveur parle le format OpenAI (`/chat/completions`), donc la plupart des
fournisseurs fonctionnent en changeant seulement ces deux lignes.

## 3. Mettre le site en ligne (gratuit)

Le site a besoin d'un petit serveur Node (pour cacher la clé). Options gratuites :
Render, Railway, Vercel, Fly.io. Tu pousses le dossier, tu ajoutes les variables
d'environnement (`OPENAI_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`), et c'est en ligne.

Ne mets jamais la clé dans `app.js` ni dans le HTML : elle serait visible par
n'importe qui. C'est exactement pour ça que le serveur existe.

## 4. Changer le nom, les agents, les textes

Tout est dans `agents.js` :
- `BRAND` : le nom du site (il se met à jour partout).
- `TAGLINE` : la phrase sous le titre.
- `AGENTS` : la liste. Pour chaque agent : `name`, `tag`, `short`, `color`, `icon`, `system`.
  - `system` est le prompt : c'est là que tu décides comment l'agent parle.
  - `icon` : film, music, palette, pen, share, code, globe, chart, target, spark.

Pour ajouter un agent, copie un bloc et change l'`id`.

## 5. Fichiers

- `index.html` — la page
- `styles.css` — le design
- `app.js` — la grille et le chat
- `agents.js` — la configuration (à modifier en premier)
- `server.js` — serveur + proxy API
- `.env.example` — modèle de configuration
