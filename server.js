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

// --- audio : lecture des reponses par Gemini TTS ---
// Meme cle que le chat, memes compteurs de limite. Le modele et la voix se changent par variables d'environnement.
const TTS_MODEL = process.env.TTS_MODEL || 'gemini-3.8-flash-tts';
const TTS_FALLBACK_MODEL = process.env.TTS_FALLBACK_MODEL || 'gemini-3.1-flash-tts-preview';
const TTS_VOICE = process.env.TTS_VOICE || 'Kore';
const TTS_MAX_CHARS = Math.max(200, Number(process.env.TTS_MAX_CHARS || 3000));
// Le TTS n'existe pas sur l'endpoint compatible OpenAI : on appelle l'API Gemini native, en v1beta.
const GEMINI_BASE = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';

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

// --- limites quotidiennes (compteurs en memoire, remis a zero a minuit heure du serveur) ---
// kind = 'chat' ou 'audio' : seuls les mots des messages changent.
function reserveQuota(req, kind) {
  const now = new Date();
  const day = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate();
  if (usage.day !== day) { usage.day = day; usage.byIp = new Map(); usage.global = 0; }
  // Sans IP identifiable, on ne compte que la limite globale : jamais de seau commun.
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const used = ip ? (usage.byIp.get(ip) || 0) : 0;
  const words = kind === 'audio' ? 'requêtes gratuites (texte et audio)' : 'messages gratuits';
  if (ip && used >= LIMIT_VISITOR) {
    return { ok: false, message: 'Tu as utilisé tes ' + LIMIT_VISITOR + ' ' + words + ' pour aujourd\'hui. Reviens demain, ou mets ta propre clé (bouton en haut à droite) pour continuer tout de suite.' };
  }
  if (usage.global >= LIMIT_GLOBAL) {
    return { ok: false, message: 'Le site a atteint sa limite gratuite pour aujourd\'hui. Reviens demain, ou mets ta propre clé (bouton en haut à droite) pour continuer tout de suite.' };
  }
  if (ip) usage.byIp.set(ip, used + 1);
  usage.global += 1;
  // release : rendre le credit quand l'appel echoue et que rien n'a ete livre.
  return {
    ok: true,
    release() {
      if (ip) usage.byIp.set(ip, Math.max(0, (usage.byIp.get(ip) || 1) - 1));
      usage.global = Math.max(0, usage.global - 1);
    }
  };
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

    // Limites quotidiennes : une cle personnelle n'est pas limitee, seule la cle du serveur est comptee.
    if (!bodyKey) {
      const quota = reserveQuota(req, 'chat');
      if (!quota.ok) return sendJson(res, 429, { error: 'LIMIT', message: quota.message });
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

// --- WAV : l'API peut renvoyer un WAV complet ou du PCM brut, on sert toujours de l'audio lisible ---
function pcmToWav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

function toPlayableAudio(buf, mimeType) {
  const mime = String(mimeType || '').toLowerCase();
  const isRiff = buf.length > 12 && buf.slice(0, 4).toString('latin1') === 'RIFF';
  if (isRiff || mime.indexOf('wav') !== -1) return { buf: buf, mime: 'audio/wav' };
  if (mime.indexOf('mpeg') !== -1 || mime.indexOf('mp3') !== -1) return { buf: buf, mime: 'audio/mpeg' };
  const m = mime.match(/rate=(\d+)/);
  return { buf: pcmToWav(buf, m ? Number(m[1]) : 24000), mime: 'audio/wav' };
}

// Une reponse trop longue est coupee sur un mot : l'audio reste court et le texte reste entier.
function cutForAudio(text, max) {
  if (text.length <= max) return { text: text, truncated: false };
  let cut = text.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  if (sp > max * 0.6) cut = cut.slice(0, sp);
  return { text: cut.replace(/[\s,;:.!?]+$/, ''), truncated: true };
}

async function geminiTts(text, key) {
  const models = [TTS_MODEL];
  if (TTS_FALLBACK_MODEL && TTS_FALLBACK_MODEL !== TTS_MODEL) models.push(TTS_FALLBACK_MODEL);
  let lastErr = null;
  for (const model of models) {
    const r = await fetch(GEMINI_BASE.replace(/\/$/, '') + '/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } }
        }
      })
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = (data && data.error && data.error.message) || ('Erreur API ' + r.status);
      lastErr = Object.assign(new Error(msg), { status: r.status });
      if (r.status === 404) continue; // modele absent de cette cle : on essaie le modele de secours
      throw lastErr;
    }
    const cand = data && data.candidates && data.candidates[0];
    const parts = (cand && cand.content && cand.content.parts) || [];
    const inline = parts.map(p => p.inlineData || p.inline_data).find(x => x && x.data);
    if (!inline) {
      const why = (data && data.promptFeedback && data.promptFeedback.blockReason) || (cand && cand.finishReason);
      lastErr = Object.assign(new Error(why ? 'Audio refusé par le modèle (' + why + ')' : 'Réponse audio vide'), { status: 502 });
      continue;
    }
    const raw = Buffer.from(inline.data, 'base64');
    if (!raw.length) { lastErr = Object.assign(new Error('Réponse audio vide'), { status: 502 }); continue; }
    const audio = toPlayableAudio(raw, inline.mimeType);
    return { buf: audio.buf, mime: audio.mime, model: model };
  }
  throw lastErr || Object.assign(new Error('Audio indisponible'), { status: 502 });
}

async function handleTts(req, res) {
  let body = '';
  req.on('data', c => { body += c; if (body.length > 1e6) req.destroy(); });
  req.on('end', async () => {
    let payload;
    try { payload = JSON.parse(body || '{}'); } catch { return sendJson(res, 400, { error: 'JSON invalide' }); }

    const raw = typeof payload.text === 'string' ? payload.text : '';
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (!clean) return sendJson(res, 400, { error: 'Texte vide' });
    const cut = cutForAudio(clean, TTS_MAX_CHARS);

    // Meme cle que le chat : celle du visiteur si son navigateur en envoie une, sinon celle du serveur.
    const bodyKey = typeof payload.apiKey === 'string' ? payload.apiKey.trim() : '';
    const key = bodyKey || KEY;
    if (!key) return sendJson(res, 503, { error: 'NO_KEY' });

    // L'audio compte dans les memes limites que le texte : personne ne brule le quota en audio.
    let quota = null;
    if (!bodyKey) {
      quota = reserveQuota(req, 'audio');
      if (!quota.ok) return sendJson(res, 429, { error: 'LIMIT', message: quota.message });
    }

    try {
      const audio = await geminiTts(cut.text, key);
      res.writeHead(200, {
        'Content-Type': audio.mime,
        'Content-Length': audio.buf.length,
        'Content-Disposition': 'inline; filename="atlas-reply.wav"',
        'Cache-Control': 'no-store',
        'X-TTS-Model': audio.model,
        'X-TTS-Truncated': cut.truncated ? '1' : '0'
      });
      res.end(audio.buf);
    } catch (e) {
      if (quota) quota.release();
      const code = e.status === 429 ? 429 : 502;
      return sendJson(res, code, { error: 'TTS_FAILED', message: e.message || 'Audio indisponible.' });
    }
  });
}

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/api/tts')) return handleTts(req, res);
  if (req.method === 'POST' && req.url.startsWith('/api/chat')) return handleChat(req, res);
  if (req.method === 'GET') return serveStatic(req, res);
  res.writeHead(405); res.end('Method not allowed');
}).listen(PORT, () => {
  console.log('Site sur http://localhost:' + PORT);
  console.log(KEY ? 'Cle API detectee — les agents repondent.' : 'Pas de cle API — les agents afficheront le message de configuration.');
});
