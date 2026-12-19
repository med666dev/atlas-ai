/**
 * Petit serveur Node sans dependance.
 * Sert le site statique et proxifie les appels au modele.
 * La cle API reste sur le serveur, jamais dans le navigateur.
 *
 *   cp .env.example .env      puis mets ta cle dedans
 *   node server.js
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

// --- lecture simple du .env ---
(function loadEnv() {
  const p = path.join(__dirname, '.env');
  if (!fs.existsSync(p)) return;
  fs.readFileSync(p, 'utf8').split('\n').forEach(line => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
})();

const PORT = process.env.PORT || 3000;
const KEY = process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || '';
const BASE = process.env.LLM_BASE_URL || 'https://api.openai.com/v1';
const MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';

// Limites quotidiennes anti-quota (modifiables par variables d'environnement).
const LIMIT_VISITOR = Number(process.env.LIMIT_VISITOR || 30);
const LIMIT_GLOBAL = Number(process.env.LIMIT_GLOBAL || 200);
const usage = { day: '', byIp: new Map(), global: 0 };

const agents = {};
try {
  const src = fs.readFileSync(path.join(__dirname, 'agents.js'), 'utf8');
  const sandbox = { window: {} };
  new Function('window', src)(sandbox.window);
  (sandbox.window.SITE.AGENTS || []).forEach(a => { agents[a.id] = a; });
} catch (e) { console.error('agents.js illisible:', e.message); }

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon'
};

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function serveStatic(req, res) {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/' || p === '') p = '/index.html';
  const file = path.join(__dirname, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(__dirname)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

async function handleChat(req, res) {
  let body = '';
  req.on('data', c => { body += c; if (body.length > 1e6) req.destroy(); });
  req.on('end', async () => {
    let payload;
    try { payload = JSON.parse(body || '{}'); } catch { return sendJson(res, 400, { error: 'JSON invalide' }); }

    const agent = agents[payload.agentId];
    if (!agent) return sendJson(res, 400, { error: 'Agent inconnu' });

    const history = Array.isArray(payload.messages) ? payload.messages.slice(-20) : [];
    if (!history.length) return sendJson(res, 400, { error: 'Message vide' });

    // Cle du visiteur si son navigateur en envoie une, sinon cle du serveur.
    const bodyKey = typeof payload.apiKey === 'string' ? payload.apiKey.trim() : '';
    const key = bodyKey || KEY;
    if (!key) return sendJson(res, 503, { error: 'NO_KEY' });

    // Limites quotidiennes (compteurs en memoire, remis a zero a minuit heure du serveur).
    // Une cle personnelle n'est pas limitee ; seule la cle du serveur est comptee.
    if (!bodyKey) {
      const now = new Date();
      const day = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate();
      if (usage.day !== day) { usage.day = day; usage.byIp = new Map(); usage.global = 0; }
      // Sans IP identifiable, on ne compte que la limite globale : jamais de seau commun.
      const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      const used = ip ? (usage.byIp.get(ip) || 0) : 0;
      if (ip && used >= LIMIT_VISITOR) {
        return sendJson(res, 429, { error: 'LIMIT', message: 'Tu as utilisé tes ' + LIMIT_VISITOR + ' messages gratuits pour aujourd\'hui. Reviens demain, ou mets ta propre clé (bouton en haut à droite) pour continuer tout de suite.' });
      }
      if (usage.global >= LIMIT_GLOBAL) {
        return sendJson(res, 429, { error: 'LIMIT', message: 'Le site a atteint sa limite gratuite pour aujourd\'hui. Reviens demain, ou mets ta propre clé (bouton en haut à droite) pour continuer tout de suite.' });
      }
      if (ip) usage.byIp.set(ip, used + 1);
      usage.global += 1;
    }

    const messages = [{ role: 'system', content: agent.system }].concat(
      history.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 8000) }))
    );

    try {
      const r = await fetch(BASE.replace(/\/$/, '') + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({ model: MODEL, messages, temperature: 0.7, max_tokens: 1200 })
      });
      const data = await r.json();
      if (!r.ok) {
        const msg = (data && data.error && data.error.message) || ('Erreur API ' + r.status);
        return sendJson(res, 502, { error: msg });
      }
      const reply = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      return sendJson(res, 200, { reply: reply || '' });
    } catch (e) {
      return sendJson(res, 502, { error: 'Appel au modele impossible: ' + e.message });
    }
  });
}

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/api/chat')) return handleChat(req, res);
  if (req.method === 'GET') return serveStatic(req, res);
  res.writeHead(405); res.end('Method not allowed');
}).listen(PORT, () => {
  console.log('Site sur http://localhost:' + PORT);
  console.log(KEY ? 'Cle API detectee — les agents repondent.' : 'Pas de cle API — les agents afficheront le message de configuration.');
});
