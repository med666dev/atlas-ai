(function () {
  const S = window.SITE;
  const ICONS = {
    film:'<path d="M4 5h16v14H4z"/><path d="M4 9h16M4 15h16M8 5v14M16 5v14"/>',
    music:'<circle cx="8" cy="17" r="3"/><circle cx="18" cy="15" r="3"/><path d="M11 17V6l10-2v11"/>',
    palette:'<circle cx="12" cy="12" r="9"/><circle cx="9" cy="9" r="1.3"/><circle cx="15" cy="9" r="1.3"/><circle cx="9.5" cy="15" r="1.3"/>',
    pen:'<path d="M15 4l5 5-9.5 9.5L5 20l1.5-5.5L15 4Z"/>',
    share:'<circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="6" r="2.6"/><circle cx="18" cy="18" r="2.6"/><path d="M8.4 10.8 15.6 7.2M8.4 13.2l7.2 3.6"/>',
    code:'<path d="M8.5 8 4 12l4.5 4M15.5 8 20 12l-4.5 4M13.5 5l-3 14"/>',
    globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 3 2.6 15 0 18M12 3c-2.6 3-2.6 15 0 18"/>',
    chart:'<path d="M4 20V4M4 20h16"/><path d="M8 17v-5M12.5 17V8M17 17v-8"/>',
    target:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
    spark:'<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.2 6.2l2.8 2.8M15 15l2.8 2.8M17.8 6.2 15 9M9 15l-2.8 2.8"/>'
  };
  const $ = (s, r) => (r || document).querySelector(s);
  const el = (t, c, h) => { const n = document.createElement(t); if (c) n.className = c; if (h != null) n.innerHTML = h; return n; };

  document.querySelectorAll('[data-brand]').forEach(n => n.textContent = S.BRAND);
  document.querySelectorAll('[data-tagline]').forEach(n => n.textContent = S.TAGLINE);
  document.title = S.BRAND + ' — Dix agents, dix specialites';

  const grid = $('#agentGrid');
  S.AGENTS.forEach(a => {
    const card = el('button', 'card');
    card.type = 'button';
    card.style.setProperty('--c', a.color);
    card.innerHTML =
      '<div class="card-top">' +
        '<span class="card-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[a.icon] || ICONS.spark) + '</svg></span>' +
        '<span class="card-tag">' + a.tag + '</span>' +
      '</div>' +
      '<h3>' + a.name + '</h3>' +
      '<p>' + a.short + '</p>' +
      '<span class="card-go">Ouvrir l\'agent <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M13 6l6 6-6 6"/></svg></span>';
    card.addEventListener('click', () => openAgent(a));
    grid.appendChild(card);
  });

  const drawer = $('#drawer');
  const panel = $('.panel', drawer);
  const messages = $('#messages');
  const input = $('#input');
  const form = $('#composer');
  const foot = $('#panelFoot');
  let current = null;
  let history = [];
  let busy = false;

  const KEY_STORE = 'atlas_api_key';
  const getKey = () => { try { return localStorage.getItem(KEY_STORE) || ''; } catch (e) { return ''; } };
  const setKey = k => { try { k ? localStorage.setItem(KEY_STORE, k) : localStorage.removeItem(KEY_STORE); } catch (e) {} };

  const keybar = $('#keybar'), keyInput = $('#keyInput'), keyStatus = $('#keyStatus');
  $('#keyBtn').addEventListener('click', () => {
    keybar.hidden = !keybar.hidden;
    if (!keybar.hidden) { keyInput.value = getKey(); keyInput.focus(); }
  });
  $('#keySave').addEventListener('click', () => {
    const v = keyInput.value.trim();
    setKey(v);
    keyStatus.textContent = v ? 'Clé enregistrée dans ce navigateur. Elle est envoyée au serveur du site pour faire la requête.' : 'Clé supprimée.';
    if (v) setTimeout(() => { keybar.hidden = true; }, 900);
  });
  if (getKey()) keyStatus.textContent = 'Une clé est déjà enregistrée sur cet appareil.';

  function openAgent(a) {
    stopAllAudio();
    current = a; history = []; busy = false;
    $('#panelTitle').textContent = a.name;
    $('#panelTag').textContent = a.tag;
    panel.style.setProperty('--c', a.color);
    $('#panelDot').style.background = a.color;
    messages.innerHTML = '';
    addMsg('bot', a.short + '\n\nDis-moi ce dont tu as besoin et je m\'en occupe.');
    foot.textContent = '';
    drawer.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    setTimeout(() => input.focus(), 240);
  }
  function closeDrawer() {
    drawer.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }
  drawer.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeDrawer));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });


  function mdInline(s) {
    return s
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }
  function mdToHtml(text) {
    const esc = String(text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const lines = esc.split('\n');
    let out = '', listType = null, olCount = 0;
    const closeList = () => {
      if (listType) { out += listType === 'ol' ? '</ol>' : '</ul>'; listType = null; }
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].replace(/\s+$/, '');
      if (line.trim() === '') {
        // keep a list open when the next non-blank line is also a list item
        if (listType) {
          const next = lines.slice(i + 1).find(l => l.trim() !== '');
          const stillList = next && /^\s*(?:[-*•]|\d+[.)])\s+/.test(next);
          if (stillList) continue;
        }
        closeList();
        out += '<div class="md-gap"></div>';
        continue;
      }
      const h = line.match(/^\s*#{1,6}\s+(.*)$/);
      if (h) { closeList(); olCount = 0; out += '<div class="md-h">' + mdInline(h[1]) + '</div>'; continue; }
      const ul = line.match(/^\s*[-*•]\s+(.*)$/);
      if (ul) {
        if (listType !== 'ul') { closeList(); out += '<ul>'; listType = 'ul'; }
        out += '<li>' + mdInline(ul[1]) + '</li>'; continue;
      }
      const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ol) {
        if (listType !== 'ol') { closeList(); out += '<ol start="' + (olCount + 1) + '">'; listType = 'ol'; }
        olCount++;
        out += '<li>' + mdInline(ol[1]) + '</li>'; continue;
      }
      closeList();
      out += '<div>' + mdInline(line) + '</div>';
    }
    closeList();
    return out;
  }

  function copyText(t) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(t).catch(() => fallbackCopy(t));
        return;
      }
    } catch (e) {}
    fallbackCopy(t);
  }
  function fallbackCopy(t) {
    const ta = document.createElement('textarea');
    ta.value = t; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove();
  }

  const ICON_SPEAK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4h3l4 3.5v-11L7 10H4Z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6M18 6.6a7.6 7.6 0 0 1 0 10.8"/></svg>';
  const ICON_STOP = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>';
  const ICON_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v10M8.5 10.5 12 14l3.5-3.5M5 19h14"/></svg>';

  let activeReset = null;       // remet a l'arret la reponse en cours de lecture
  const objectUrls = [];        // blobs audio a liberer quand on change d'agent
  function stopAllAudio() {
    if (activeReset) { activeReset(); activeReset = null; }
    while (objectUrls.length) { try { URL.revokeObjectURL(objectUrls.pop()); } catch (e) {} }
  }

  function addMsg(role, text) {
    const m = el('div', 'msg ' + role);
    if (role === 'bot') {
      const body = el('div', 'msg-body');
      body.innerHTML = mdToHtml(text);
      m.appendChild(body);
      const actions = el('div', 'msg-actions');
      const btn = el('button', 'copy-btn');
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Copier la réponse');
      btn.textContent = 'Copier';
      btn.addEventListener('click', () => {
        copyText(body.innerText.trim());
        btn.textContent = 'Copié';
        btn.classList.add('copied');
        setTimeout(() => { btn.textContent = 'Copier'; btn.classList.remove('copied'); }, 1500);
      });
      actions.appendChild(btn);

      // --- ecouter / telecharger la reponse ---
      const speak = el('button', 'act-btn');
      speak.type = 'button';
      speak.setAttribute('aria-label', 'Écouter la réponse');
      speak.innerHTML = ICON_SPEAK + '<span>Écouter</span>';

      const dl = el('button', 'act-btn');
      dl.type = 'button';
      dl.setAttribute('aria-label', "Télécharger l'audio de la réponse");
      dl.innerHTML = ICON_DOWN + '<span>Télécharger</span>';

      const note = el('p', 'act-note');
      note.hidden = true;

      actions.appendChild(speak);
      actions.appendChild(dl);
      m.appendChild(actions);
      m.appendChild(note);

      let audio = null, audioUrl = '', dlName = 'atlas-reply.wav', state = 'idle';

      function paint() {
        speak.disabled = state === 'loading';
        speak.classList.toggle('on', state === 'playing');
        speak.classList.toggle('loading', state === 'loading');
        if (state === 'loading') speak.innerHTML = '<span class="act-dot" aria-hidden="true"></span><span>…</span>';
        else if (state === 'playing') speak.innerHTML = ICON_STOP + '<span>Stop</span>';
        else speak.innerHTML = ICON_SPEAK + '<span>Écouter</span>';
      }
      function say(msg) { note.textContent = msg; note.hidden = false; }

      async function ensureAudio() {
        if (audioUrl) return audioUrl;
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: body.innerText.trim(), agentId: current ? current.id : undefined, apiKey: getKey() || undefined })
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data.error === 'LIMIT') {
            say(data.message || "Limite gratuite atteinte pour aujourd'hui.");
            foot.textContent = 'Limite gratuite atteinte : ta propre clé enlève la limite.';
            keybar.hidden = false; keyInput.focus();
          } else if (data.error === 'NO_KEY') {
            say("Le site n'a pas de clé audio côté serveur. Mets ta clé en haut à droite.");
            keybar.hidden = false; keyInput.focus();
          } else {
            say('Audio indisponible pour le moment. Le texte reste là.');
          }
          return '';
        }
        const blob = await res.blob();
        if (!blob.size) { say('Audio vide, réessaie.'); return ''; }
        audioUrl = URL.createObjectURL(blob);
        objectUrls.push(audioUrl);
        const isMp3 = (blob.type || '').indexOf('mpeg') !== -1;
        dlName = isMp3 ? 'atlas-reply.mp3' : 'atlas-reply.wav';
        dl.querySelector('span').textContent = isMp3 ? 'MP3' : 'WAV';
        if (res.headers.get('X-TTS-Truncated') === '1') say('Audio : le début de la réponse seulement (réponse longue).');
        if (!audio) audio = new Audio();
        audio.addEventListener('ended', () => { state = 'idle'; paint(); activeReset = null; });
        audio.addEventListener('error', () => { state = 'idle'; paint(); say('Lecture impossible sur cet appareil.'); });
        audio.src = audioUrl;
        return audioUrl;
      }

      speak.addEventListener('click', async () => {
        if (state === 'loading') return;
        if (state === 'playing') { if (audio) audio.pause(); state = 'idle'; paint(); activeReset = null; return; }
        if (activeReset) { activeReset(); activeReset = null; }
        // Sur iPhone, un son ne peut demarrer que dans le geste de l'utilisateur :
        // on cree l'element et on le lance tout de suite, avant la requete reseau.
        if (!audio) { audio = new Audio(); audio.preload = 'auto'; }
        try { audio.play().catch(() => {}); } catch (e) {}
        state = 'loading'; paint();
        try {
          const u = await ensureAudio();
          if (!u) { state = 'idle'; paint(); return; }
          audio.currentTime = 0;
          const res = await Promise.race([
            audio.play().then(() => 'ok').catch(() => 'blocked'),
            new Promise(r => setTimeout(() => r('lent'), 5000))
          ]);
          if (res === 'blocked') {
            state = 'idle'; paint();
            say('Le navigateur a bloqué la lecture. Touche encore une fois.');
            return;
          }
          state = 'playing'; paint();
          activeReset = () => { try { if (audio) audio.pause(); } catch (e) {} state = 'idle'; paint(); };
        } catch (e) {
          state = 'idle'; paint();
          say('Lecture impossible sur cet appareil.');
        }
      });

      dl.addEventListener('click', async () => {
        if (!audioUrl) {
          dl.disabled = true;
          let u = '';
          try { u = await ensureAudio(); } catch (e) { u = ''; }
          dl.disabled = false;
          if (!u) return;
        }
        const a = document.createElement('a');
        a.href = audioUrl;
        a.download = dlName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      });
    } else {
      m.textContent = text;
    }
    messages.appendChild(m);
    messages.scrollTop = messages.scrollHeight;
    return m;
  }

  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 140) + 'px';
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || busy || !current) return;
    busy = true;
    input.value = ''; input.style.height = 'auto';
    addMsg('user', text);
    history.push({ role: 'user', content: text });
    const typing = addMsg('bot typing', '...');
    foot.textContent = '';

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: current.id, messages: history, apiKey: getKey() || undefined })
      });
      const data = await res.json().catch(() => ({}));
      typing.remove();

      if (!res.ok) {
        if (data.error === 'LIMIT') {
          addMsg('sys', data.message || 'Limite gratuite atteinte pour aujourd\'hui. Reviens demain, ou mets ta propre clé.');
          foot.textContent = 'Limite gratuite atteinte : ta propre clé enlève la limite.';
          keybar.hidden = false;
          keyInput.focus();
        } else if (data.error === 'NO_KEY') {
          addMsg('sys', 'Le site n\'a pas de clé côté serveur pour le moment. Clique sur la clé en haut à droite et colle la tienne : elle est gardée dans ton navigateur et envoyée au serveur du site pour faire la requête.');
          foot.textContent = 'Sans clé, les agents ne peuvent pas générer de réponse.';
          keybar.hidden = false;
          keyInput.focus();
        } else {
          addMsg('sys', 'Erreur : ' + (data.error || ('HTTP ' + res.status)));
        }
        busy = false;
        return;
      }
      const reply = (data.reply || '').trim() || '(réponse vide)';
      addMsg('bot', reply);
      history.push({ role: 'assistant', content: reply });
    } catch (err) {
      typing.remove();
      addMsg('sys', 'Connexion impossible. Le serveur tourne-t-il ? (node server.js)');
    }
    busy = false;
  });
})();
