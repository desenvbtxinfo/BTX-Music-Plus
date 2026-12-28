const $ = s => document.querySelector(s);
const audio = $('#audio');
const SRC = { local: 'Celular', gdrive: 'Google Drive', dropbox: 'Dropbox' };
const CLOUD = { gdrive: Drive, dropbox: Dropbox };

const ICONS = {
  gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M4.9 4.9 7 7m10 10 2.100 2.100M19.100 4.900 17 7M7 17l-2.100 2.100"/><circle cx="12" cy="12" r="7"/>',
  download:'<path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/>',
  home:'<path d="M3 11 12 3l9 8v10h-6v-6H9v6H3z"/>', search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  mic:'<path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3"/>',
  library:'<path d="M4 4v16M9 4v16M14 5l5 15"/>', cloud:'<path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18z"/>',
  play:'<path d="M7 4v16l13-8z" fill="currentColor"/>', pause:'<path d="M8 5v14M16 5v14" stroke-width="4"/>',
  next:'<path d="M5 5v14l11-7z" fill="currentColor"/><path d="M19 5v14"/>', prev:'<path d="M19 5v14L8 12z" fill="currentColor"/><path d="M5 5v14"/>',
  down:'<path d="m6 9 6 6 6-6"/>', queue:'<path d="M4 6h16M4 12h16M4 18h10"/>',
  star:'<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.600l6.200-.900z"/>',
  shuffle:'<path d="M3 6h4l10 12h4M3 18h4L17 6h4m-3-3 3 3-3 3m0 6 3 3-3 3"/>',
  repeat:'<path d="M17 3l4 4-4 4M3 12V9a2 2 0 0 1 2-2h16M7 21l-4-4 4-4m14-1v3a2 2 0 0 1-2 2H3"/>',
  more:'<path d="M12 5h.01M12 12h.01M12 19h.01" stroke-width="3.500"/>'
};
const svg = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const paintIcons = (root = document) => root.querySelectorAll('[data-icon]').forEach(e => {
  if (!e.querySelector('svg')) e.insertAdjacentHTML('afterbegin', svg(e.dataset.icon));
});
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

let tracks = new Map(), offline = new Set(), user = { favs: [], recent: [], playlists: [], albums: [] };
let sorting = false, replayed = false;
let tab = 'home', libFilter = 'songs', openList = null, query = '', srcFilter = 'all', limit = 150;
let queue = [], order = [], pos = -1, current = null, shuffle = false, repeat = 'off';
const dl = { url: '', percent: 0, status: '', busy: false, items: [] };
let objectUrl = null, playToken = 0, shown = [], failures = 0;
const covers = new Map();

const saveUser = () => DB.put('kv', user, 'user').catch(() => toast('Não foi possível salvar'));
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3500);
}
const formats = () => user.formats || DEFAULT_FORMATS;
const extension = t => String(t.file || '').split('.').pop().toLowerCase();
// Formato desligado só oculta. Músicas com link ou sem fonte continuam visíveis.
const shownFormat = t => !!(t.wish || t.url || formats().includes(extension(t)));
const allTracks = () => [...tracks.values()].filter(t => !t.wish && shownFormat(t)).sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
const byIds = ids => ids.map(i => tracks.get(i)).filter(t => t && shownFormat(t));
const isFav = id => user.favs.includes(id);

function coverUrl(t) {
  if (!t?.cover) return null;
  if (!covers.has(t.id)) covers.set(t.id, URL.createObjectURL(t.cover));
  return covers.get(t.id);
}
const hue = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const artStyle = t => coverUrl(t) ? `background-image:url('${coverUrl(t)}')` : `--h:${hue(t.album || t.title)}`;
const art = t => `<span class="art" style="${artStyle(t)}">${coverUrl(t) ? '' : '♪'}</span>`;
// Progresso na própria linha da música.
const rowProgress = t => restoring?.id === t.id ? `<div class="row-prog" data-prog="${esc(t.id)}"><progress max="100" value="${restoring.percent || 0}"></progress><small>Baixando ${restoring.percent || 0}%</small></div>`
  : pendingSaves.has(t.id) ? '<div class="row-prog"><small>Na fila para baixar</small></div>' : '';
const subtitle = t => [t.artist || 'Artista desconhecido', t.wish ? '⚠ falta o link' : t.offloaded ? '☁ só o link' : SRC[t.source], offline.has(t.id) && t.source !== 'local' ? 'offline' : ''].filter(Boolean).join(' • ');

// ---------- Telas ----------
function songList(list) {
  shown = list;
  if (!list.length) return '<p class="muted">Nenhuma música aqui ainda.</p>';
  return list.slice(0, limit).map((t, i) => `<div class="song-box"><div class="song ${current?.id === t.id ? 'current' : ''}">
    <button class="main" data-act="play" data-i="${i}">${art(t)}<span class="txt"><b>${esc(t.title)}</b><small>${esc(subtitle(t))}</small></span></button>
    <button class="ic star ${isFav(t.id) ? 'on' : ''}" data-act="fav" data-id="${esc(t.id)}" data-icon="star" aria-label="Favoritar" aria-pressed="${isFav(t.id)}"></button>
    ${t.offloaded && !pendingSaves.has(t.id) && restoring?.id !== t.id ? `<button class="ic" data-act="saveOne" data-id="${esc(t.id)}" data-icon="download" aria-label="Baixar para o celular"></button>` : ''}
    <button class="ic" data-act="menu" data-id="${esc(t.id)}" data-icon="more" aria-label="Opções"></button></div>${rowProgress(t)}</div>`).join('')
    + (list.length > limit ? '<div class="row-btns"><button class="btn" data-act="more">Mostrar mais</button></div>' : '');
}
const importButtons = () => Native
  ? '<div class="row-btns"><button class="btn primary" data-act="scan">Buscar músicas no celular</button><button class="btn" data-act="pickFiles">Importar arquivos</button></div>'
  : `<div class="row-btns"><button class="btn primary" data-act="pickFiles">Adicionar do celular</button>
  ${'webkitdirectory' in HTMLInputElement.prototype ? '<button class="btn" data-act="pickFolder">Escolher pasta</button>' : ''}</div>`;
const tiles = (list, removable) => `<div class="grid">${list.map(t => `<div class="tile-box"><button class="tile" data-act="playOne" data-id="${esc(t.id)}">${art(t)}<span class="txt"><b>${esc(t.title)}</b><small>${esc(t.artist || SRC[t.source])}</small></span></button>${removable ? `<button class="tile-x" data-act="addedMenu" data-id="${esc(t.id)}" aria-label="Apagar ${esc(t.title)}">✕</button>` : ''}</div>`).join('')}</div>`;
const recentlyAdded = () => {
  const dismissed = new Set(user.notRecent || []);
  return [...tracks.values()].filter(t => !t.wish && shownFormat(t) && !dismissed.has(t.id)).sort((a, b) => b.added - a.added);
};

const views = {
  home() {
    if (!tracks.size) return `<div class="empty"><h1>Sua música, em um só lugar</h1><p>Adicione músicas do celular ou conecte o Google Drive e o Dropbox.</p>
      ${importButtons()}<div class="row-btns"><button class="btn" data-act="goSources">Conectar nuvem</button></div></div>`;
    const recent = byIds(user.recent).slice(0, 12), added = recentlyAdded().slice(0, 12);
    const favs = byIds(user.favs);
    return `<div class="row-btns" style="margin-top:6px"><button class="btn primary" data-act="shuffleAll">Tocar aleatório</button><button class="btn" data-act="rankOpen">🏆 Mais ouvidas</button></div>
      ${recent.length ? '<h3>Ouvir de novo</h3>' + tiles(recent) : ''}${added.length ? `<div class="section-head"><h3>Adicionadas recentemente</h3><button class="btn small" data-act="clearAdded">Limpar tudo</button></div>${tiles(added, true)}` : ''}
      <h3>Favoritas</h3>${favs.length ? songList(favs.slice(0, 20)) : '<p class="muted">Toque na estrela de uma música para favoritar.</p>'}`;
  },
  search() {
    const chips = [['all', 'Tudo'], ...Object.entries(SRC)].map(([k, v]) => `<button class="chip ${srcFilter === k ? 'on' : ''}" data-act="src" data-id="${k}">${v}</button>`).join('');
    return `<h1>Buscar</h1><input class="field" id="q" type="search" placeholder="Música, artista ou álbum" value="${esc(query)}" autocomplete="off">
      <div class="chips">${chips}</div><div id="results">${results()}</div>`;
  },
  download() {
    const off = dl.busy ? 'disabled' : '';
    return `<h1>Baixar MP3</h1><div class="card">
      <input class="field" id="dlUrl" type="url" placeholder="Cole o link do vídeo ou da playlist" value="${esc(dl.url)}" autocomplete="off" autocapitalize="off" spellcheck="false">
      <div class="row-btns"><button class="btn" data-act="dlPaste">Colar link</button><button class="btn primary" data-act="addLink" ${dl.listing ? 'disabled' : ''}>${dl.listing ? 'Lendo o link…' : '➕ Adicionar à biblioteca'}</button></div>
      <button class="btn wide" data-act="dlNow" ${off}>⬇ Baixar para o celular</button>
      <p class="muted">Música ou playlist: já toca pela internet, sem baixar. Para salvar no celular, toque em ⬇ ou ★ na Biblioteca.</p></div>
      <div class="card"><progress id="dlBar" max="100" value="${dl.percent}"></progress>
      <p class="muted" id="dlPercent">${dl.percent}%</p><p id="dlStatus" role="status">${esc(dl.status || 'Pronto para baixar')}</p></div>
      <div class="row-btns">${dl.busy ? '<button class="btn" data-act="dlCancel">Cancelar download</button>' : ''}<button class="btn" data-act="dlUpdate" ${off}>Atualizar motor</button></div>
      ${itemList()}
      <p class="muted">Os arquivos vão para Música/BTX e entram na biblioteca. Playlists: até 100 músicas, uma de cada vez, e viram uma playlist na Biblioteca. Mantenha o app aberto durante o download. Baixe apenas conteúdo seu, de licença livre ou autorizado.</p>`;
  },
  library() {
    const chips = [['songs','Músicas'],['artists','Artistas'],['albums','Álbuns'],['playlists','Playlists'],['favs','Favoritas'],['offline','Offline']]
      .map(([k, v]) => `<button class="chip ${libFilter === k ? 'on' : ''}" data-act="lib" data-id="${k}">${v}</button>`).join('');
    let body;
    if (libFilter === 'songs') body = importButtons() + songList(allTracks());
    else if (libFilter === 'favs') body = songList(byIds(user.favs));
    else if (libFilter === 'offline') body = songList(allTracks().filter(t => offline.has(t.id) || t.device));
    else if (openCollection()) body = collectionView(openCollection());
    else {
      const groups = new Map();
      if (libFilter !== 'playlists') allTracks().forEach(t => {
        const k = (libFilter === 'artists' ? t.artist : t.album) || 'Desconhecido';
        if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t);
      });
      if (openList !== null && groups.has(openList)) {
        body = `<div class="row-btns"><button class="btn" data-act="back">← Voltar</button><button class="btn primary" data-act="playSeq">Tocar em sequência</button></div><h3>${esc(openList)}</h3>${songList(groups.get(openList))}`;
      } else if (libFilter === 'playlists') {
        body = '<div class="row-btns"><button class="btn primary" data-act="newList">Nova playlist</button><button class="btn" data-act="importList">Importar lista</button></div>' + collectionRows(user.playlists);
      } else {
        const mine = libFilter !== 'albums' ? '' : '<div class="row-btns"><button class="btn primary" data-act="newAlbum">Criar álbum</button></div><h3>Meus álbuns</h3>' +
          collectionRows(user.albums) + '<h3>Das informações das músicas</h3>';
        body = mine +
          ([...groups].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR')).map(([k, l]) => `<div class="song"><button class="main" data-act="open" data-id="${esc(k)}">${art(l[0] || { title: k })}<span class="txt"><b>${esc(k)}</b><small>${l.length} música(s)</small></span></button></div>`).join('') || '<p class="muted">Nada por aqui ainda.</p>');
      }
    }
    return `<h1>Biblioteca</h1><div class="chips">${chips}</div>${body}`;
  },
  config() {
    const total = f => [...tracks.values()].filter(t => !t.wish && !t.url && extension(t) === f).length;
    return `<div class="row-btns"><button class="btn" data-act="configBack">← Voltar</button></div><h1>Configurações</h1>
      <div class="card"><h3>Formatos reconhecidos</h3>
      <p class="muted">Desligar um formato oculta os arquivos, sem apagar nem tirar das playlists.</p>
      ${FORMATS.map(f => `<button class="opt switch" data-act="format" data-id="${f}" role="switch" aria-checked="${formats().includes(f)}"><span><b>.${f}</b> <small>${total(f)} arquivo(s)</small></span><i></i></button>`).join('')}</div>
      <div class="card"><h3>Modo economia</h3>
      <button class="opt switch" data-act="saveSpace" role="switch" aria-checked="${!!user.saveSpace}"><span><b>${user.saveSpace ? 'Ligado' : 'Desligado'}</b></span><i></i></button>
      <p class="muted">★ Com estrela: o arquivo não é apagado.<br>Sem estrela: depois de ouvir, o arquivo baixado pelo app é apagado e fica só o link. O que você baixou pelos botões ⬇ também é mantido. Arquivos sem link nunca são apagados.</p>
      ${Native ? '<div class="row-btns"><button class="btn" data-act="freeAll">Liberar as sem estrela agora</button></div>' : ''}
      <p class="muted">Ouvir de novo exige internet. Se o vídeo sair do ar, não dá para recuperar. Desinstalar o app apaga os links.</p></div>`;
  },
  podcasts: () => podcastsView(),
  ranking() {
    const plays = user.plays || {};
    const list = byIds(Object.keys(plays)).filter(t => plays[t.id] > 0).sort((a, b) => plays[b.id] - plays[a.id] || a.title.localeCompare(b.title, 'pt-BR')).slice(0, 50);
    if (!list.length) return '<div class="row-btns"><button class="btn" data-act="rankBack">← Voltar</button></div><h1>Mais ouvidas</h1><p class="muted">Ainda não há músicas no ranking. Uma música conta depois de 20 segundos tocando.</p>';
    return `<div class="row-btns"><button class="btn" data-act="rankBack">← Voltar</button><button class="btn primary" data-act="rankPlay">Tocar o ranking</button></div><h1>Mais ouvidas</h1>` +
      list.map((t, i) => `<div class="song"><button class="main" data-act="rankOne" data-i="${i}"><b style="width:30px;text-align:center;color:var(--ac)">${i + 1}º</b>${art(t)}<span class="txt"><b>${esc(t.title)}</b><small>${esc(t.artist || 'Artista desconhecido')} • ${plays[t.id]} ${plays[t.id] === 1 ? 'vez' : 'vezes'}</small></span></button></div>`).join('') +
      '<div class="row-btns"><button class="btn" data-act="rankReset">Zerar ranking</button></div>';
  },
  settings() {
    const count = s => [...tracks.values()].filter(t => t.source === s).length;
    const cloud = (s, key, label) => `<div class="card"><h3>${SRC[s]}</h3><p class="muted">${CLOUD[s].ready ? 'Conectado' : 'Desconectado'} • ${count(s)} música(s)</p>
      <input class="field" data-key="${key}" placeholder="${label}" value="${esc(Settings.get(key))}" autocapitalize="off" spellcheck="false">
      <div class="row-btns"><button class="btn primary" data-act="sync" data-id="${s}">${CLOUD[s].ready ? 'Sincronizar' : 'Conectar'}</button>
      ${CLOUD[s].ready || count(s) ? `<button class="btn" data-act="disconnect" data-id="${s}">Desconectar</button>` : ''}</div></div>`;
    return `<h1>Fontes de música</h1><div class="card"><h3>Celular</h3><p class="muted">${count('local')} música(s) do celular</p>${importButtons()}${Native && user.hidden?.length ? `<div class="row-btns"><button class="btn" data-act="restore">Restaurar removidas (${user.hidden.length})</button></div>` : ''}</div>
      ${Native ? `<div class="card"><h3>Google Drive</h3><p class="muted">No seletor de arquivos, abra o menu ☰, escolha Drive e marque as músicas. Elas são copiadas para o app e aparecem como "Celular".</p>
        <div class="row-btns"><button class="btn primary" data-act="pickFiles">Importar do Drive</button></div></div>` : cloud('gdrive', 'googleClientId', 'Client ID do Google')}
      ${cloud('dropbox', 'dropboxAppKey', 'App key do Dropbox')}
      <p class="muted">${Native ? '' : `Endereço para cadastrar no Google (origem): <b>${esc(location.origin)}</b><br>`}No Dropbox (Redirect URI): <b>${esc(Dropbox.redirectUri())}</b></p>`;
  }
};
function results() {
  const words = norm(query).split(/\s+/).filter(Boolean);
  const list = allTracks().filter(t => (srcFilter === 'all' || t.source === srcFilter) &&
    words.every(w => norm(`${t.title} ${t.artist} ${t.album} ${t.file}`).includes(w)));
  return `<p class="muted">${list.length} resultado(s)</p>` + songList(list);
}
function render() {
  $('#view').innerHTML = views[tab]();
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  paintIcons();
}

// ---------- Playlists e álbuns criados no app ----------
const collections = () => libFilter === 'playlists' ? user.playlists : libFilter === 'albums' ? user.albums : [];
const kind = () => libFilter === 'albums' ? 'álbum' : 'playlist';
// Playlists e álbuns próprios são abertos como "meu:<posição>".
const openCollection = () => String(openList).startsWith('meu:') ? collections()[+openList.slice(4)] : null;
const collectionRows = list => list.map((c, i) => {
  const songs = byIds(c.ids);
  return `<div class="song"><button class="main" data-act="open" data-id="meu:${i}">${art(songs[0] || { title: c.name })}<span class="txt"><b>${esc(c.name)}</b><small>${songs.length} música(s)</small></span></button></div>`;
}).join('') || '<p class="muted">Nada por aqui ainda.</p>';
const moveRow = (t, i, total, act) => `<div class="song"><span class="txt pad"><b>${i + 1}. ${esc(t.title)}</b><small>${esc(t.artist || SRC[t.source])}</small></span>
  <button class="ic arrow" data-act="${act}" data-i="${i}" data-d="-1" aria-label="Subir" ${i ? '' : 'disabled'}>▲</button>
  <button class="ic arrow" data-act="${act}" data-i="${i}" data-d="1" aria-label="Descer" ${i < total - 1 ? '' : 'disabled'}>▼</button></div>`;
function collectionView(c) {
  const songs = byIds(c.ids);
  const head = `<div class="row-btns"><button class="btn" data-act="back">← Voltar</button></div><h3>${esc(c.name)}</h3>`;
  if (sorting) return head + '<div class="row-btns"><button class="btn primary" data-act="sortToggle">Concluir ordem</button></div>' +
    songs.map((t, i) => moveRow(t, i, songs.length, 'moveSong')).join('');
  return head + `<div class="row-btns">${songs.length ? '<button class="btn primary" data-act="playSeq">Tocar em sequência</button>' : ''}
    <button class="btn" data-act="pickSongs">Adicionar músicas</button>${songs.length > 1 ? '<button class="btn" data-act="sortToggle">Ordenar</button>' : ''}
    <button class="btn" data-act="renameList">Renomear</button><button class="btn" data-act="delList">Excluir</button></div>${songList(songs)}`;
}
const swap = (list, i, j) => { [list[i], list[j]] = [list[j], list[i]]; };

function queueSheet() {
  // A fila passa a seguir a ordem mostrada, inclusive depois do modo aleatório.
  const items = order.slice(pos).map(q => tracks.get(queue[q])).filter(Boolean);
  sheet('<b>Fila: toque para ouvir, use as setas para ordenar</b>' + (items.slice(0, 100).map((t, i) => {
    if (!i) return `<div class="song current"><span class="txt pad"><b>▶ ${esc(t.title)}</b><small>Tocando agora</small></span></div>`;
    return `<div class="song"><button class="main" data-act="jump" data-i="${pos + i}"><span class="txt"><b>${esc(t.title)}</b><small>${esc(t.artist || SRC[t.source])}</small></span></button>
      <button class="ic arrow" data-act="moveQueue" data-i="${pos + i}" data-d="-1" aria-label="Subir" ${i > 1 ? '' : 'disabled'}>▲</button>
      <button class="ic arrow" data-act="moveQueue" data-i="${pos + i}" data-d="1" aria-label="Descer" ${i < Math.min(items.length, 100) - 1 ? '' : 'disabled'}>▼</button>
      <button class="ic arrow" data-act="dropQueue" data-i="${pos + i}" aria-label="Tirar da fila">✕</button></div>`;
  }).join('') || '<p class="muted">Fila vazia</p>'));
}

// ---------- Repetição e avanço ----------
const REPEAT = {
  off: ['', 'Repetição desligada'], once: ['1x', 'Repetir 1 vez'],
  one: ['∞', 'Repetir sempre esta música'], all: ['Fila', 'Repetir a fila']
};
function setRepeat(mode) {
  repeat = mode; replayed = false;
  $('#bRepeat').classList.toggle('on', mode !== 'off');
  $('#repeatBadge').textContent = REPEAT[mode][0];
  $('#repeatLabel').textContent = REPEAT[mode][1];
}
function seekBy(seconds) {
  if (!isFinite(audio.duration)) return;
  audio.currentTime = Math.min(Math.max(audio.currentTime + seconds, 0), audio.duration);
}

// ---------- Lista do download ----------
const ITEM_STATE = { waiting: 'Na fila', running: 'Baixando', done: '✔ Salva', exists: '↷ Já baixada', retry: 'Nova tentativa', error: '✖ Erro', cancelled: 'Não baixada' };
const itemRow = (i, n) => `<div class="dl-item ${i.state}" id="dli${n}"><b>${n + 1}. ${esc(i.title)}</b>
  <small>${ITEM_STATE[i.state]}${i.state === 'running' ? ' ' + i.percent + '%' : ''}</small>
  ${i.state === 'running' ? `<progress max="100" value="${i.percent}"></progress>` : ''}
  ${i.detail ? `<p>${esc(i.detail)}</p>` : ''}</div>`;
const itemList = () => {
  if (!dl.items.length) return '';
  return `<div class="card"><h3>Músicas da playlist</h3><p class="muted">${dl.items.length} no total</p>${dl.items.map(itemRow).join('')}</div>`;
};

// ---------- Importar lista de nomes ----------
const MAX_LINES = 200;
function parseLine(line) {
  const text = line.replace(/^\s*\d{1,3}[.)]\s+/, '').trim();
  const parts = text.split(/\s+[-–—]\s+/);
  return parts.length > 1 ? { artist: parts[0], title: parts.slice(1).join(' - ') } : { artist: '', title: text };
}
async function importText(name, text) {
  name = name.trim();
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (!name) return toast('Dê um nome à playlist');
  if (!lines.length) return toast('Cole pelo menos uma música');
  if (lines.some(l => /^https?:\/\//i.test(l))) return toast('Use nomes no formato Artista - Música, não links');
  if (lines.length > MAX_LINES) return toast(`Use até ${MAX_LINES} linhas por vez`);
  if (user.playlists.some(p => p.name === name)) return toast('Esse nome já existe');
  const library = allTracks(), ids = [];
  let found = 0;
  for (const [i, line] of lines.entries()) {
    const song = parseLine(line);
    // Só aproveita da biblioteca quando artista e título são iguais.
    const match = song.artist && library.find(t => norm(t.title) === norm(song.title) && norm(t.artist) === norm(song.artist));
    if (match) { found++; if (!ids.includes(match.id)) ids.push(match.id); continue; }
    const t = { id: `wish:${Date.now()}:${i}`, source: 'local', wish: true, file: 'link.mp3', size: 0, added: Date.now(),
      title: song.title, artist: song.artist, album: '' };
    await DB.put('tracks', t); tracks.set(t.id, t); ids.push(t.id);
  }
  user.playlists.push({ name, ids });
  await saveUser(); closeSheet();
  tab = 'library'; libFilter = 'playlists'; sorting = false; openList = 'meu:' + (user.playlists.length - 1);
  render(); toast(`${ids.length} música(s). ${found} já estavam na biblioteca`);
}
function wishSheet(t) {
  sheet(`<b>${esc(t.artist ? t.artist + ' - ' + t.title : t.title)}</b>
    <p class="muted">Escolha a fonte. Use conteúdo seu, de licença livre ou autorizado.</p>
    <input class="field" id="wishLink" type="url" placeholder="Cole o link desta música" autocomplete="off" autocapitalize="off">
    <p class="muted">Para episódios do Jovem Nerd, vale o link da página no jovemnerd.com.br.</p>
    <div class="row-btns">${Native ? '<button class="btn" data-act="wishPaste">Colar link</button>' : ''}<button class="btn primary" data-act="wishSave" data-id="${esc(t.id)}">Usar este link</button></div>` +
    opt('wishSearch', t.id, '🔎 Procurar no YouTube') + opt('wishPick', t.id, '🎵 Usar uma música da biblioteca') + opt('remove', t.id, 'Remover da lista'));
}
// Troca o item sem link por outra música, mantendo a posição nas listas.
async function replaceTrack(oldId, newId) {
  const swapId = ids => [...new Set(ids.map(x => x === oldId ? newId : x))];
  [...user.playlists, ...user.albums].forEach(p => p.ids = swapId(p.ids));
  user.favs = swapId(user.favs);
  await DB.del('tracks', oldId); tracks.delete(oldId); await saveUser();
  if (isFav(newId)) keepFav(tracks.get(newId));
}
async function useLink(t, url) {
  if (isSpotify(url)) return toast('O áudio do Spotify é protegido. Se for podcast, use o link do site do produtor');
  if (isJovemNerd(url)) {
    const found = await findOnPage(url);
    if (!tracks.has(t.id)) return;
    url = found.url; Native.rememberEpisode(url, t.title);
  }
  if (!url.startsWith('https://') || linkKind(url) === 'playlist') return toast('Cole o link de uma música, começando com https://');
  const key = linkKey(url);
  const same = [...tracks.values()].find(x => x.url && linkKey(x.url) === key);
  let chosen = t;
  if (same) { await replaceTrack(t.id, same.id); chosen = same; }
  else { Object.assign(t, { url, offloaded: true }); delete t.wish; await DB.put('tracks', t); if (isFav(t.id)) keepFav(t); }
  closeSheet();
  const c = openCollection(), list = c ? byIds(c.ids) : [chosen];
  playList(list, Math.max(list.indexOf(chosen), 0));
  render();
}
async function dropOrphans() {
  const used = new Set([...user.playlists, ...user.albums].flatMap(p => p.ids));
  for (const t of [...tracks.values()]) if (t.wish && !used.has(t.id)) await removeTrack(t.id, false);
}

// ---------- Links ----------
const isSpotify = url => /^(spotify:|https?:\/\/([a-z0-9-]+\.)?(spotify\.com|spotify\.link)([\/?]|$))/i.test(url);
function spotifySheet(url) {
  sheet(`<b>Link do Spotify reconhecido</b>
    <p class="muted">O áudio do Spotify tem proteção contra cópia (DRM). O BTX Music + não toca nem baixa esse áudio, e colar o link não traz a lista de músicas.</p>
    <p class="muted">Você pode criar a playlist com os nomes e escolher a fonte autorizada de cada música.</p>` +
    (/episode|\/show\//.test(url) ? '<p class="muted">Se for um podcast, procure em Podcasts: muitos são publicados também pelo próprio produtor.</p>' + opt('goPodcasts', '', '🎙 Procurar em Podcasts') : '') +
    opt('importList', '', '📝 Importar lista de nomes') +
    (url.startsWith('https://') ? opt('spotifyOpen', url, '↗ Abrir no Spotify') : ''));
}

function linkKind(url) {
  try {
    const u = new URL(url);
    if (!u.searchParams.get('list')) return u.pathname.startsWith('/playlist') || u.pathname.includes('/sets/') ? 'playlist' : 'video';
    return u.searchParams.get('v') || u.hostname === 'youtu.be' ? 'both' : 'playlist';
  } catch (e) { return 'video'; }
}

// ---------- Podcasts ----------
const SHOWS = [{ name: 'NerdCast', by: 'Jovem Nerd', url: 'https://api.jovemnerd.com.br/feed-nerdcast/' }];
const allShows = () => [...SHOWS, ...(user.podcasts || [])];
const pod = { show: null, items: [], q: '', limit: 50, loading: false, error: '', page: '', note: '', got: 0,
  sort: 'new', who: '', theme: '', prog: '', year: '' };
// Lista completa de episódios do site do Jovem Nerd, com convidados e temas. O feed RSS só traz os mais recentes.
const CATALOG = 'https://jovemnerd.com.br/wp-json/jovemnerd/v1/nerdcasts';
const CATALOG_PAGE = 50;
const isCatalog = show => show?.url === SHOWS[0].url;
const podJobs = new Map(), feedCache = new Map();
let podCount = 0;
const isDirect = url => /^https?:\/\/[^?#]+\.(mp3|m4a|aac|ogg|opus|wav|flac)([?#]|$)/i.test(url || '');
const isJovemNerd = url => /^https:\/\/(www\.)?jovemnerd\.com\.br\//i.test(url);
const secure = url => url.replace(/^http:/i, 'https:');
function fileOf(url) {
  const name = url.split(/[?#]/)[0].split('/').pop();
  try { return decodeURIComponent(name); } catch (e) { return name; }
}
function askPodcast(kind, url) {
  const request = ++podCount;
  return new Promise((ok, no) => {
    const timer = setTimeout(() => { podJobs.delete(request); no(new Error('Demorou demais para responder')); }, 90000);
    podJobs.set(request, { ok: r => { clearTimeout(timer); ok(r); }, no: e => { clearTimeout(timer); no(e); } });
    Native.podcast(request, kind, url);
  });
}
async function findOnPage(url) {
  // O botão de baixar do site já traz o MP3 no próprio endereço.
  try {
    const file = new URL(url).searchParams.get('file');
    if (file && file.startsWith('https://') && isDirect(file)) return { url: file, title: '' };
  } catch (e) {}
  toast('Procurando o áudio na página…');
  return askPodcast('page', url);
}
async function episodeTrack(item, show) {
  const t = await linkTrack(secure(item.url), item.title);
  if (show && !t.artist) { t.artist = show; await DB.put('tracks', t); }
  Native.rememberEpisode(t.url, t.title);
  return t;
}
async function episodeFromPage(url, save) {
  closeSheet();
  if (!isJovemNerd(url)) return toast('Cole o link da página do episódio no jovemnerd.com.br');
  let found;
  try { found = await findOnPage(url); }
  catch (e) { return toast(e.message); }
  const parts = (found.title || '').replace(/\s*[-|]\s*Jovem Nerd\s*$/i, '').split(' - ');
  const show = parts.length > 1 ? parts.pop() : 'Jovem Nerd';
  const t = await episodeTrack({ url: found.url, title: parts.join(' - ') }, show);
  pod.page = '';
  if (save) { if (t.offloaded) saveOne(t); else toast('Este episódio já está no celular'); }
  else playList([t]);
  render();
}
async function addShow(url) {
  if (!url.startsWith('https://')) return toast('Cole o endereço do feed, começando com https://');
  if (allShows().some(s => s.url === url)) return toast('Esse podcast já está na lista');
  const name = (prompt('Nome do podcast') || '').trim();
  if (!name) return;
  const show = { name, by: '', url };
  user.podcasts = [...(user.podcasts || []), show]; await saveUser(); openShow(show);
}
// Baixa a lista completa, página por página. Fica guardada no aparelho até tocar em Atualizar.
async function loadCatalog(onPage) {
  const items = [];
  for (let offset = 0; offset < 20000; offset += CATALOG_PAGE) {
    let result;
    try {
      result = await askPodcast('catalog', `${CATALOG}?per_page=${CATALOG_PAGE}&offset=${offset}&order=ASC&orderby=id`);
    } catch (e) {
      if (!items.length) throw e;
      return { items, note: `A lista parou em ${items.length} episódios (${e.message}). Toque em Atualizar para tentar de novo.` };
    }
    items.push(...result.items);
    onPage(items);
    if (result.received < CATALOG_PAGE) break;
  }
  if (!items.length) throw new Error('O site do Jovem Nerd não mandou nenhum episódio');
  await DB.put('kv', { at: Date.now(), items }, 'nerdcastCatalog').catch(() => {});
  return { items, note: '' };
}
// Junta a lista do site com os episódios do feed que ela ainda não trouxe.
function withRecent(items, recent) {
  const urls = new Set(items.map(i => secure(i.url))), titles = new Set(items.map(i => norm(i.title)));
  return [...items, ...recent.filter(i => !urls.has(secure(i.url)) && !titles.has(norm(i.title)))];
}
// O feed chega bem antes da lista completa: mostra os recentes (e os filtros) enquanto o resto baixa.
async function fetchShow(show, again, update) {
  if (!isCatalog(show)) return { items: (await askPodcast('feed', show.url)).items, note: '' };
  const saved = !again && await DB.get('kv', 'nerdcastCatalog').catch(() => null);
  if (saved?.items?.length) return { items: saved.items, note: '' };
  let recent = [], list = [], done = false;
  const partial = () => { if (!done) update(withRecent(list, recent), list.length); };
  const feed = askPodcast('feed', show.url).then(r => { recent = r.items; partial(); });
  feed.catch(() => {});
  try {
    const result = await loadCatalog(items => { list = items; partial(); });
    if (result.note) { await feed.catch(() => {}); result.items = withRecent(result.items, recent); }
    return result;
  } catch (e) {
    // Sem a lista do site, usa o feed: só os episódios recentes, com participantes e temas deduzidos.
    await feed;
    return { items: recent, note: `Não deu para baixar a lista completa do site do Jovem Nerd (${e.message}). Mostrando só os episódios do feed; participantes saem da descrição e temas do título.` };
  } finally { done = true; }
}
// Um carregamento por podcast: sair e voltar não começa o download de novo.
const showLoads = new Map();
function loadShow(show, again) {
  if (!again && showLoads.has(show.url)) return showLoads.get(show.url);
  const job = { items: [], got: 0 };
  const current = () => showLoads.get(show.url) === job && pod.show === show && pod.loading;
  // Ao atualizar, a lista que já estava na tela fica até a nova chegar inteira.
  const old = again && pod.show === show ? pod.items : [];
  job.items = old;
  showLoads.set(show.url, job);
  job.done = fetchShow(show, again, (items, got) => {
    job.got = got;
    if (!old.length) job.items = items;
    if (current()) { pod.items = job.items; pod.got = got; refreshPodcast(); }
  }).then(result => {
    if (showLoads.get(show.url) !== job) return;
    showLoads.delete(show.url); feedCache.set(show.url, result);
    if (pod.show === show) { Object.assign(pod, result, { loading: false, error: '' }); refreshPodcast(); }
  }).catch(e => {
    if (showLoads.get(show.url) !== job) return;
    showLoads.delete(show.url);
    if (pod.show === show) { pod.error = e.message; pod.loading = false; refreshPodcast(); }
  });
  return job;
}
function openShow(show, again) {
  if (!show) return;
  const saved = !again && !showLoads.has(show.url) && feedCache.get(show.url);
  const keep = again && pod.show === show;
  const job = saved ? null : loadShow(show, again);
  Object.assign(pod, { show, items: (saved || job).items, note: saved?.note || '', got: job?.got || 0,
    limit: 50, error: '', loading: !saved });
  if (!keep) Object.assign(pod, { q: '', sort: 'new', who: '', theme: '', prog: '', year: '' });
  render(); scrollTo(0, 0);
}
// Atualiza resultados e opções sem redesenhar os campos, para não fechar o teclado de quem está digitando.
function refreshPodcast() {
  if (tab !== 'podcasts' || !$('#podResults')) return;
  const next = document.createElement('div');
  next.innerHTML = podFilters();
  for (const el of next.querySelectorAll('datalist, select')) {
    const old = document.getElementById(el.id);
    if (old && old !== document.activeElement && old.innerHTML !== el.innerHTML) { old.innerHTML = el.innerHTML; if (el.tagName === 'SELECT') old.value = el.id === 'podSort' ? pod.sort : pod.prog; }
  }
  refreshList();
}
function episodeInfo(item) {
  const date = new Date(item.date), text = String(item.duration || '');
  const seconds = /^\d+$/.test(text) ? +text : 0;
  return [isNaN(date) ? '' : date.toLocaleDateString('pt-BR'),
    seconds ? `${Math.round(seconds / 60)} min` : text.includes(':') ? text : ''].filter(Boolean).join(' • ');
}
const yearOf = item => { const d = new Date(item.date); return isNaN(d) ? '' : String(d.getFullYear()); };
const timeOf = item => { const d = new Date(item.date); return isNaN(d) ? 0 : d.getTime(); };
// Quantos episódios há para cada participante, tema, programa e ano, do mais comum para o menos comum.
function facet(get) {
  const count = new Map();
  for (const item of pod.items) for (const v of new Set(get(item))) if (v) count.set(v, (count.get(v) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
}
const FACETS = {
  prog: { label: 'Programa', get: item => [item.show] },
  who: { label: 'Participante', get: item => item.people || [] },
  theme: { label: 'Tema', get: item => item.themes || [] },
  year: { label: 'Ano', get: item => [yearOf(item)] }
};
const SORTS = { new: 'Mais recentes', old: 'Mais antigos', plays: 'Mais ouvidos por você', popular: 'Populares no Jovem Nerd' };
function podFilters() {
  // No NerdCast os filtros aparecem na hora; as opções entram conforme os episódios chegam.
  const catalog = isCatalog(pod.show);
  if (!catalog && !pod.items.length) return '';
  const hasPopular = pod.items.some(item => item.popular);
  const sorts = Object.entries(SORTS).filter(([k]) => k !== 'popular' || hasPopular);
  const select = (id, label, options, value) => `<label class="pick"><small>${label}</small><select id="${id}">${options.map(([v, text]) =>
    `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
  // Caixa de combinação: dá para digitar parte do nome ou escolher na lista que abre.
  const combo = (key, label, list) => `<label class="pick"><small>${label}</small><input class="combo" id="pod_${key}" type="search" list="list_${key}"
    value="${esc(pod[key])}" placeholder="Todos" autocomplete="off" autocapitalize="off"><datalist id="list_${key}">${list.map(([v, n]) =>
    `<option value="${esc(v)}" label="${n} episódio(s)">${esc(v)} (${n})</option>`).join('')}</datalist></label>`;
  const parts = [select('podSort', 'Ordem', sorts, pod.sort)];
  for (const [key, f] of Object.entries(FACETS)) {
    const list = facet(f.get);
    if (key === 'year') list.sort((a, b) => a[0].localeCompare(b[0]));
    if (!catalog && list.length < 2 && !pod[key]) continue;
    parts.push(key === 'prog' ? select('pod_prog', f.label, [['', 'Todos'], ...list.map(([v, n]) => [v, `${v} (${n})`])], pod.prog)
      : combo(key, f.label, list));
  }
  return `<div class="picks">${parts.join('')}</div><div class="row-btns"><button class="btn small" data-act="podClear">Limpar filtros</button></div>`;
}
function podRows() {
  const status = !pod.loading ? '' : `<p class="muted">Carregando ${isCatalog(pod.show) ? 'a lista completa' : 'episódios'}…${pod.got ? ` ${pod.got} até agora.` : ''}</p>`;
  if (pod.loading && !pod.items.length) return status;
  if (pod.error) return `<p class="muted reason">${esc(pod.error)}</p><div class="row-btns"><button class="btn" data-act="podReload">↻ Tentar de novo</button></div>`;
  const words = norm(pod.q).split(/\s+/).filter(Boolean);
  const saved = new Map([...tracks.values()].filter(t => t.url).map(t => [t.url, t]));
  const plays = user.plays || {};
  const heard = item => { const t = saved.get(secure(item.url)); return t ? plays[t.id] || 0 : 0; };
  const found = pod.items.map((item, i) => ({ item, i })).filter(({ item }) => {
    // Participante, tema e ano aceitam só parte do texto: "spohr" acha "Eduardo Spohr".
    const has = (list, typed) => !typed.trim() || list.some(v => norm(v).includes(norm(typed.trim())));
    if (!has(item.people || [], pod.who) || !has(item.themes || [], pod.theme) || !has([yearOf(item)], pod.year)) return false;
    if (pod.prog && item.show !== pod.prog) return false;
    const text = norm([item.title, ...(item.people || []), ...(item.themes || [])].join(' '));
    return words.every(w => text.includes(w));
  });
  const recent = (a, b) => timeOf(b.item) - timeOf(a.item) || b.i - a.i;
  const order = {
    new: recent,
    old: (a, b) => timeOf(a.item) - timeOf(b.item) || a.i - b.i,
    plays: (a, b) => heard(b.item) - heard(a.item) || (b.item.popular ? 1 : 0) - (a.item.popular ? 1 : 0) || recent(a, b),
    popular: (a, b) => (b.item.popular ? 1 : 0) - (a.item.popular ? 1 : 0) || recent(a, b)
  }[pod.sort] || recent;
  found.sort(order);
  const tip = pod.sort === 'plays' && !found.some(x => heard(x.item))
    ? '<p class="muted">Você ainda não ouviu nenhum destes. Um episódio conta depois de 20 segundos tocando.</p>' : '';
  const note = pod.note ? `<p class="muted reason">${esc(pod.note)}</p>` : '';
  return status + note + tip + `<p class="muted">${found.length} episódio(s)</p>` + found.slice(0, pod.limit).map(({ item, i }) => {
    const t = saved.get(secure(item.url)), n = heard(item);
    const who = (item.people || []).slice(0, 4).join(', ') + ((item.people || []).length > 4 ? '…' : '');
    return `<div class="song"><button class="main" data-act="podPlay" data-i="${i}"><span class="txt pad"><b>${esc(item.title)}</b>
      <small>${esc([episodeInfo(item), item.popular ? '🔥 popular' : '', n ? `ouvido ${n} ${n === 1 ? 'vez' : 'vezes'}` : '', t?.device ? 'no celular' : ''].filter(Boolean).join(' • '))}</small>
      ${who ? `<small>${esc(who)}</small>` : ''}</span></button>
      ${t?.device ? '' : `<button class="ic" data-act="podSave" data-i="${i}" data-icon="download" aria-label="Baixar episódio"></button>`}
      <button class="ic star ${t && isFav(t.id) ? 'on' : ''}" data-act="podFav" data-i="${i}" data-icon="star" aria-label="Favoritar"></button></div>${t ? rowProgress(t) : ''}`;
  }).join('') + (found.length > pod.limit ? '<div class="row-btns"><button class="btn" data-act="podMore">Mostrar mais</button></div>' : '');
}
function podcastsView() {
  const oldEpisode = `<div class="card"><h3>Episódio antigo do Jovem Nerd</h3>
    <p class="muted">Não achou na lista? Abra o episódio no site, copie o link da página e cole aqui.</p>
    <input class="field" id="podPage" type="url" placeholder="https://jovemnerd.com.br/podcasts/…" value="${esc(pod.page)}" autocomplete="off" autocapitalize="off">
    <div class="row-btns"><button class="btn primary" data-act="podPageListen">▶ Ouvir</button><button class="btn" data-act="podPageSave">⬇ Baixar</button><button class="btn" data-act="podSite">↗ Abrir o site</button></div></div>`;
  if (pod.show) return `<div class="row-btns"><button class="btn" data-act="podBack">← Voltar</button><button class="btn" data-act="podReload">Atualizar</button></div>
    <h3>${esc(pod.show.name)}</h3><input class="field" id="podQ" type="search" placeholder="Buscar por nome, número, participante ou tema" value="${esc(pod.q)}" autocomplete="off">
    ${pod.error ? '' : podFilters()}<div id="podResults">${podRows()}</div>${pod.show.url === SHOWS[0].url ? oldEpisode : ''}`;
  return `<h1>Podcasts</h1>${allShows().map(s => `<div class="song"><button class="main" data-act="podOpen" data-id="${esc(s.url)}">${art({ title: s.name })}<span class="txt"><b>${esc(s.name)}</b><small>${esc(s.by || 'Adicionado por você')}</small></span></button>
      ${SHOWS.includes(s) ? '' : `<button class="btn" data-act="podRemove" data-id="${esc(s.url)}">Tirar</button>`}</div>`).join('')}
    ${oldEpisode}
    <div class="card"><h3>Outro podcast</h3><input class="field" id="podFeed" type="url" placeholder="Endereço do feed RSS (https://…)" autocomplete="off" autocapitalize="off">
    <div class="row-btns"><button class="btn" data-act="podAdd">Adicionar podcast</button></div></div>`;
}

// ---------- Importação e nuvem ----------
async function importFiles(files) {
  const list = [...files].filter(f => AUDIO_EXT.test(f.name));
  if (!list.length) return toast('Nenhum arquivo de áudio compatível');
  navigator.storage?.persist?.();
  let added = 0;
  for (const [i, f] of list.entries()) {
    const id = `local:${f.name}:${f.size}`;
    if (tracks.has(id)) continue;
    if (i % 5 === 0) toast(`Importando ${i + 1} de ${list.length}…`);
    const tags = await ID3.read(f), guess = ID3.fromName(f.name);
    const t = { id, source: 'local', file: f.name, size: f.size, added: Date.now(),
      title: tags.title || guess.title, artist: tags.artist || guess.artist || '', album: tags.album || '', cover: tags.cover };
    try { await DB.put('blobs', f, id); await DB.put('tracks', t); }
    catch (e) { await DB.del('blobs', id).catch(() => {}); toast('Armazenamento cheio ou bloqueado'); break; }
    tracks.set(id, t); offline.add(id); added++;
  }
  const off = list.filter(f => !formats().includes(f.name.split('.').pop().toLowerCase())).length;
  toast(`${added} música(s) adicionada(s)` + (off ? `. ${off} de formato desligado: veja a ⚙` : '')); render();
}

// Músicas encontradas pelo Android (MediaStore). O arquivo não é copiado.
async function applyScan(list) {
  const found = list.filter(f => AUDIO_EXT.test(f.file));
  const hidden = new Set(user.hidden || []), byDevice = new Map(found.map(f => [String(f.id), f]));
  for (const t of [...tracks.values()]) {
    if (!t.device) continue;
    const f = byDevice.get(String(t.device));
    if (f && f.file === t.file && f.size === t.size) continue;
    // Sumiu do celular: com link, fica na biblioteca; sem link, sai.
    if (t.url) await markFreed(t); else await removeTrack(t.id, false);
  }
  const known = new Map([...tracks.values()].filter(t => t.device).map(t => [String(t.device), t]));
  for (const f of found) {
    if (known.has(String(f.id))) continue;
    let id = 'device:' + f.id;
    if (hidden.has(id)) continue;
    // O Android pode reaproveitar o número de um arquivo apagado.
    if (tracks.get(id)?.url) id += ':' + f.added;
    const guess = ID3.fromName(f.file);
    const t = { id, source: 'local', device: f.id, file: f.file, size: f.size, added: f.added || Date.now(),
      title: f.title || guess.title, artist: f.artist || guess.artist || '', album: f.album || '' };
    await DB.put('tracks', t); covers.delete(id); tracks.set(id, t);
  }
  await attachLinks();
  await mergeLinks();
  await keepDownloaded();
  if (!startupDone) { startupDone = true; if (!current) await release(tracks.get(user.lastPlayed)); }
  if (tab === 'download') return;
  const visible = found.filter(f => formats().includes(f.file.split('.').pop().toLowerCase())).length;
  toast(visible ? `${visible} música(s) encontradas no celular` : 'Nenhuma música encontrada no celular');
  render();
}

// ---------- Economia de espaço ----------
async function attachLinks() {
  const links = JSON.parse(Native?.links?.() || '{}');
  for (const t of tracks.values()) {
    const link = t.device && links[t.device];
    if (link && link.name === t.file && t.url !== link.url) { t.url = link.url; await DB.put('tracks', t); }
  }
}
// Música com estrela nunca é apagada. Sem link (não baixada pelo app) também não.
const canFree = t => !!(Native && t?.device && t.url && !isFav(t.id));
async function markFreed(t) { delete t.device; t.offloaded = true; await DB.put('tracks', t); }
async function freeTrack(t) {
  if (!canFree(t) || !Native.freeSpace(t.id, String(t.device), t.file, t.url)) return false;
  delete t.keep; await markFreed(t); return true;
}
// Modo economia: depois de ouvir, a música sem estrela fica só com o link.
async function release(t) {
  if (!(user.saveSpace || t?.temp) || !t || t.keep || (current === t && !audio.paused && !audio.ended)) return;
  if (await freeTrack(t)) refreshList();
}
// Estrela: entra na fila e é salva no celular, uma de cada vez.
const pendingSaves = new Set();
let pumping = false;
function keepFav(t) {
  if (!t || !isFav(t.id)) return;
  if (t.temp) { delete t.temp; DB.put('tracks', t); }
  if (!t.offloaded) return;
  pendingSaves.add(t.id);
  if (restoring || dl.busy || pumping) toast('Na fila para salvar no celular');
  pumpSaves();
}
// Botão ⬇: baixa e mantém no celular, mesmo sem estrela.
function saveOne(t) {
  if (!t?.offloaded) return;
  t.keep = true; DB.put('tracks', t);
  pendingSaves.add(t.id);
  if (restoring || dl.busy || pumping) toast('Na fila para baixar');
  refreshList(); pumpSaves();
}
async function pumpSaves() {
  if (pumping || restoring || dl.busy) return;
  const id = pendingSaves.values().next().value;
  if (!id) return;
  const t = tracks.get(id);
  if (!t?.offloaded || !(isFav(id) || t.keep)) { pendingSaves.delete(id); return pumpSaves(); }
  pumping = true;
  try { await restoreTrack(t); toast('Salva no celular: ' + t.title); }
  catch (e) { toast('Não foi possível salvar. Toque em ⬇ para tentar de novo'); }
  pendingSaves.delete(id); pumping = false; refreshList(); pumpSaves();
}
function showSaving(percent) {
  $('#saving').hidden = !restoring;
  if (!restoring) return;
  restoring.percent = percent;
  document.querySelectorAll('[data-prog]').forEach(row => {
    if (row.dataset.prog !== restoring.id) return;
    row.querySelector('progress').value = percent; row.querySelector('small').textContent = `Baixando ${percent}%`;
  });
  $('#savingText').textContent = `Salvando: ${restoring.title} — ${percent}%` +
    (pendingSaves.size > 1 ? ` (+${pendingSaves.size - 1} na fila)` : '');
  $('#savingBar').value = percent;
}

// ---------- Ouvir direto do link ----------
function linkKey(url) {
  try {
    const u = new URL(url), host = u.hostname.replace(/^(www|m|music)\./, '');
    const id = host === 'youtu.be' ? u.pathname.split('/')[1]
      : host === 'youtube.com' ? u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/) || [])[1] : null;
    return id ? 'yt:' + id : url;
  } catch (e) { return url; }
}
const PLACEHOLDER = 'Música do link';
async function linkTrack(url, title) {
  const key = linkKey(url);
  let t = [...tracks.values()].find(x => x.url && linkKey(x.url) === key);
  if (t) return t;
  t = { id: 'link:' + key, source: 'local', offloaded: true, url, file: 'link.mp3', size: 0, added: Date.now(),
    title: title || (isDirect(url) ? ID3.fromName(fileOf(url)).title : '') || PLACEHOLDER, artist: '', album: '' };
  await DB.put('tracks', t); tracks.set(t.id, t);
  return t;
}
function rename(t, title) {
  if (t.title !== PLACEHOLDER) return;
  t.title = title; DB.put('tracks', t);
  if (current === t) updatePlayer();
}
async function listenOne(url) { playList([await linkTrack(url)]); render(); }
async function addList(result) {
  dl.listing = false;
  if (result.error) { dl.status = result.error; toast('Não foi possível ler o link'); return render(); }
  const list = [];
  for (const item of result.items) {
    const t = await linkTrack(item.url, item.title || undefined);
    if (item.title) rename(t, item.title);
    list.push(t);
  }
  if (result.single) {
    dl.status = `"${list[0].title}" está na biblioteca`;
    toast(dl.status); return render();
  }
  let p = user.playlists.find(x => x.url === dl.listenUrl);
  if (!p) {
    let name = result.title, n = 2;
    while (user.playlists.some(x => x.name === name)) name = `${result.title} (${n++})`;
    user.playlists.push(p = { name, ids: [], url: dl.listenUrl });
  }
  for (const t of list) if (!p.ids.includes(t.id)) p.ids.push(t.id);
  await saveUser();
  dl.status = `${list.length} música(s) na playlist "${p.name}"`;
  toast(dl.status); if (dl.playAfter) playList(list); render();
}
// Adiciona só o link e já toca pela internet. Nada é baixado.
async function addAndPlay(url, isList) {
  closeSheet();
  if (!isList) {
    await listenOne(url);
    dl.status = 'Adicionada à biblioteca'; return render();
  }
  if (dl.listing) return toast('Aguarde a leitura do link anterior');
  dl.listing = true; dl.listenUrl = url; dl.playAfter = true; render();
  Native.listLink(url);
}
function startDownload(url, isList) {
  closeSheet();
  if (dl.busy || restoring) return toast('Aguarde o download atual terminar');
  dl.items = []; dl.list = null; dl.listUrl = url;
  // Guarda o que já existia: o que surgir deste download fica no celular.
  dl.before = new Set([...tracks.values()].filter(t => t.device).map(t => String(t.device)));
  isList ? Native.downloadPlaylist(url) : Native.download(url);
}
async function keepDownloaded() {
  if (!dl.before || dl.busy) return;
  const before = dl.before; dl.before = null;
  for (const t of tracks.values()) {
    if (t.device && t.url && !before.has(String(t.device))) { t.keep = true; delete t.temp; await DB.put('tracks', t); }
  }
}
// Se um link que só era ouvido ganhar arquivo (Baixar MP3), junta os dois registros.
async function mergeLinks() {
  for (const d of [...tracks.values()]) {
    if (!d.device || !d.url) continue;
    const o = [...tracks.values()].find(x => x.offloaded && x.url && linkKey(x.url) === linkKey(d.url));
    if (!o) continue;
    Object.assign(o, { device: d.device, file: d.file, size: d.size }); delete o.offloaded; delete o.temp;
    if (o.title === PLACEHOLDER) o.title = d.title;
    const swapId = ids => [...new Set(ids.map(x => x === d.id ? o.id : x))];
    user.favs = swapId(user.favs); user.recent = swapId(user.recent);
    [...user.playlists, ...user.albums].forEach(p => p.ids = swapId(p.ids));
    if (current === d) current = o;
    queue = queue.map(x => x === d.id ? o.id : x);
    await DB.put('tracks', o); await DB.del('tracks', d.id); tracks.delete(d.id); await saveUser();
  }
}
const mb = bytes => (bytes / 1048576).toFixed(1).replace('.', ',') + ' MB';

// ---------- Tocar enquanto carrega ----------
const streamJobs = new Map(), streamCache = new Map();
let streamCount = 0, streaming = null;
// O endereço vale por tempo limitado, então é guardado só por 30 minutos.
function streamAddress(t) {
  // Áudio publicado direto (podcast) toca pelo próprio endereço.
  if (isDirect(t.url)) return Promise.resolve(secure(t.url));
  const saved = streamCache.get(t.id);
  if (saved && Date.now() - saved.at < 18e5) return saved.promise;
  const request = ++streamCount;
  const promise = new Promise((ok, no) => {
    const timer = setTimeout(() => { streamJobs.delete(request); no(new Error('Demorou demais para carregar')); }, 90000);
    streamJobs.set(request, { track: t, ok: a => { clearTimeout(timer); ok(a); }, no: e => { clearTimeout(timer); no(e); } });
    Native.stream(request, t.url);
  });
  streamCache.set(t.id, { promise, at: Date.now() });
  promise.catch(() => streamCache.delete(t.id));
  return promise;
}
// Falhou ao tocar: tenta uma vez com endereço novo. Nunca baixa sozinho.
let resumeAt = 0, retried = null;
function streamFailed(t, reason) {
  streamCache.delete(t.id); streaming = null; updatePlayState();
  sheet(`<b>Não deu para tocar pela internet</b><p>${esc(t.title)}</p><p class="muted reason">${esc(reason)}</p>` +
    opt('retryPlay', t.id, '↻ Tentar de novo') + opt('saveOne', t.id, '⬇ Baixar para o celular'));
}
function retryStream(t) {
  if (retried === t.id) {
    audio.removeAttribute('src');
    return streamFailed(t, 'O player não conseguiu abrir o áudio. Confira a internet.');
  }
  retried = t.id; resumeAt = audio.currentTime || 0;
  streamCache.delete(t.id); streaming = null; load();
}

// Pede ao Android para baixar de novo e espera o arquivo.
let beforeConfig = 'home', restoring = null, startupDone = false;
function restoreTrack(t) {
  if (restoring) return restoring.id === t.id ? restoring.promise : Promise.reject(new Error('Aguarde o download atual terminar'));
  const job = restoring = { id: t.id, title: t.title };
  job.promise = new Promise((ok, no) => { job.ok = ok; job.no = no; });
  Native.restore(t.id, t.url);
  refreshList(); showSaving(0);
  return job.promise;
}
async function restored(id, device, file, size) {
  const job = restoring, t = tracks.get(id);
  if (t) { Object.assign(t, { device, file, size }); delete t.offloaded; await DB.put('tracks', t); }
  if (job?.id === id) { restoring = null; showSaving(0); t ? job.ok() : job.no(new Error('Música removida da biblioteca')); }
  if (tab !== 'download') render();
}

// Chamadas feitas pelo código Android.
window.BTX = {
  onPodcast: (request, result) => {
    const job = podJobs.get(request);
    if (!job) return;
    podJobs.delete(request);
    result.error ? job.no(new Error(result.error)) : job.ok(result);
  },
  onList: result => addList(result).catch(() => toast('Erro ao salvar a lista')),
  onStream: (request, address, title, error) => {
    const job = streamJobs.get(request);
    if (!job) return;
    streamJobs.delete(request);
    if (title) rename(job.track, title);
    address ? job.ok(address) : job.no(new Error(error || 'Não foi possível tocar direto'));
  },
  onRestored: (id, device, file, size) => restored(id, device, file, size).catch(() => toast('Erro ao salvar a música')),
  onRestoreFailed: (id, reason) => {
    if (restoring?.id !== id) return;
    const job = restoring; restoring = null; showSaving(0); job.no(new Error(reason));
  },
  onItems: titles => {
    dl.items = titles.map(title => ({ title, state: 'waiting', percent: 0, detail: '' }));
    if (tab === 'download') render();
  },
  onItem: (i, state, percent, detail) => {
    const item = dl.items[i];
    if (!item) return;
    Object.assign(item, { state, percent, detail });
    const row = $('#dli' + i);
    if (row) row.outerHTML = itemRow(item, i);
  },
  // Cria ou atualiza a playlist do app durante o download, na ordem original.
  onPlaylist: (title, ids) => {
    // Baixar o mesmo link de novo completa a playlist que já existe.
    if (!dl.list) dl.list = user.playlists.find(p => p.url === dl.listUrl);
    if (!dl.list) {
      let name = title, n = 2;
      while (user.playlists.some(p => p.name === name)) name = `${title} (${n++})`;
      user.playlists.push(dl.list = { name, ids: [], url: dl.listUrl });
    }
    // Insere a música depois da anterior na sequência, sem reordenar o resto.
    const id = ids[ids.length - 1], list = dl.list.ids;
    if (!list.includes(id)) {
      const before = ids.slice(0, -1).reverse().find(x => list.includes(x));
      const after = list.indexOf(before);
      list.splice(before ? after + 1 : 0, 0, id);
    }
    saveUser();
  },
  onPaste: text => { const w = $('#wishLink'); if (w && !$('#sheet').hidden) { w.value = text; return; } dl.url = text; const f = $('#dlUrl'); if (f) f.value = text; },
  // Atualiza só os elementos do progresso, sem redesenhar a tela.
  onDownload: (percent, status, busy) => {
    const changed = dl.busy !== busy;
    Object.assign(dl, { percent, status, busy });
    showSaving(percent);
    if (!busy) setTimeout(pumpSaves, 300);
    // Ao terminar ou cancelar, nenhuma música fica marcada como pendente.
    if (!busy) dl.items.forEach(i => { if (['waiting', 'running', 'retry'].includes(i.state)) i.state = 'cancelled'; });
    if (tab !== 'download') { if (changed && !busy) toast(status); return; }
    if (changed) return render();
    $('#dlBar').value = percent; $('#dlPercent').textContent = percent + '%'; $('#dlStatus').textContent = status;
  },
  onScan: list => applyScan(list).catch(() => toast('Erro ao salvar a lista de músicas')),
  onMessage: msg => toast(msg),
  onAuth: async search => {
    try { if (await Dropbox.handleRedirect(search)) { tab = 'settings'; await sync('dropbox'); } else toast('Login do Dropbox não concluído'); }
    catch (e) { toast(e.message); }
    render();
  },
  media: cmd => ({ play: () => { if (audio.paused) toggle(); }, pause: () => audio.pause(), next: () => next(false), prev })[cmd]?.(),
  back: () => {
    if (!$('#sheet').hidden) { closeSheet(); return true; }
    if ($('#player').classList.contains('open')) { $('#player').classList.remove('open'); return true; }
    if (tab === 'config') { tab = beforeConfig; render(); return true; }
    if (tab === 'podcasts' && pod.show) { pod.show = null; render(); return true; }
    if (openList !== null) { openList = null; render(); return true; }
    if (tab !== 'home') { tab = 'home'; render(); return true; }
    return false;
  }
};
const notifyNative = () => { if (Native && current) Native.nowPlaying(current.title, current.artist || '', !audio.paused); };

async function sync(source) {
  const api = CLOUD[source];
  if (!api.ready) { await api.connect(); }
  toast('Buscando músicas…');
  const found = await api.list(), ids = new Set(found.map(f => f.id));
  for (const t of [...tracks.values()]) if (t.source === source && !ids.has(t.id)) await removeTrack(t.id, false);
  for (const f of found) {
    const old = tracks.get(f.id), guess = ID3.fromName(f.file);
    const t = old ? { ...old, file: f.file, size: f.size } : { ...f, added: Date.now(), title: guess.title, artist: guess.artist || '', album: '' };
    await DB.put('tracks', t); tracks.set(t.id, t);
  }
  toast(`${found.length} música(s) em ${SRC[source]}`); render();
}

// Completa título, artista e capa de uma faixa da nuvem depois que ela é baixada.
async function enrich(t, blob) {
  if (t.tagged) return;
  const tags = await ID3.read(blob);
  Object.assign(t, { tagged: true }, tags.title && { title: tags.title }, tags.artist && { artist: tags.artist },
    tags.album && { album: tags.album }, tags.cover && { cover: tags.cover });
  await DB.put('tracks', t);
  covers.delete(t.id);
}

async function download(id) {
  const t = tracks.get(id);
  toast('Baixando para ouvir offline…');
  const blob = await CLOUD[t.source].blob(t);
  await DB.put('blobs', blob, id); offline.add(id);
  await enrich(t, blob); toast('Disponível offline'); render();
}

async function removeTrack(id, redraw = true) {
  const gone = tracks.get(id);
  if (gone?.offloaded && gone.url) Native?.forget(gone.url);
  await DB.del('tracks', id); await DB.del('blobs', id);
  tracks.delete(id); offline.delete(id);
  user.favs = user.favs.filter(x => x !== id); user.recent = user.recent.filter(x => x !== id);
  [...user.playlists, ...user.albums].forEach(p => p.ids = p.ids.filter(x => x !== id));
  user.notRecent = (user.notRecent || []).filter(x => x !== id);
  await saveUser(); if (redraw) render();
}

// ---------- Player ----------
function buildOrder(first) {
  order = queue.map((_, i) => i);
  if (shuffle) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    order.splice(order.indexOf(first), 1); order.unshift(first);
  }
  pos = order.indexOf(first);
}
function playList(list, i = 0) {
  const start = list[i];
  list = list.filter(t => !t.wish);
  if (!list.length) return toast('Essas músicas ainda estão sem link');
  i = Math.max(list.indexOf(start), 0);
  queue = list.map(t => t.id); failures = 0; buildOrder(i); load(); }

// Pré-carrega a próxima faixa do Drive para a troca funcionar com a tela bloqueada.
let ahead = null;
function prefetch() {
  const t = tracks.get(queue[order[pos + 1]]);
  if (t?.offloaded && Native?.stream) streamAddress(t).catch(() => {});
  if (!t || t.source !== 'gdrive' || offline.has(t.id) || !Drive.ready || ahead?.id === t.id) return;
  const item = ahead = { id: t.id, blob: null };
  Drive.blob(t).then(b => item.blob = b).catch(() => { if (ahead === item) ahead = null; });
}

let counted = false;
async function load() {
  counted = false;
  const t = tracks.get(queue[order[pos]]);
  if (!t) return;
  const token = ++playToken, previous = current;
  if (previous && previous !== t) resumeAt = 0;
  current = t; replayed = false; audio.pause(); audio.removeAttribute('src'); updatePlayer();
  if (previous && previous !== t) release(previous);
  try {
    streaming = null;
    if (t.offloaded && Native?.stream) {
      toast('Carregando…'); $('#pSource').textContent = 'Carregando…';
      let address;
      try { address = await streamAddress(t); }
      catch (e) { if (token === playToken) streamFailed(t, e.message); return; }
      if (token !== playToken) return;
      // Se terminou de ser salva enquanto carregava, toca o arquivo.
      if (t.offloaded) {
        streaming = t.id;
        audio.src = address;
        if (resumeAt) { const at = resumeAt; resumeAt = 0; audio.addEventListener('loadedmetadata', () => { if (token === playToken) audio.currentTime = at; }, { once: true }); }
        user.recent = [t.id, ...user.recent.filter(x => x !== t.id)].slice(0, 30); user.lastPlayed = t.id; saveUser();
        await audio.play().catch(e => { if (e.name === 'NotAllowedError') toast('Toque em ▶ para iniciar'); });
        if (token !== playToken) return;
        if (isFav(t.id)) keepFav(t); // com estrela: salva enquanto você ouve
        prefetch(); updatePlayState();
        return;
      }
    }
    if (t.offloaded) {
      await restoreTrack(t);
      if (token !== playToken) return;
    }
    let blob = offline.has(t.id) ? await DB.get('blobs', t.id) : null, url;
    if (!blob && ahead?.id === t.id) blob = ahead.blob;
    if (!blob && t.device) {
      const r = await fetch('/media/' + t.device);
      if (!r.ok) throw new Error('Arquivo não encontrado. Busque as músicas novamente');
      blob = await r.blob();
    }
    if (!blob) {
      if (t.source === 'local') throw new Error('Arquivo não encontrado. Adicione novamente');
      if (t.source === 'gdrive') { toast('Carregando do Google Drive…'); blob = await Drive.blob(t); }
      else url = await Dropbox.link(t);
    }
    if (token !== playToken) return; // o usuário já escolheu outra faixa
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = blob ? URL.createObjectURL(blob) : null;
    audio.src = objectUrl || url;
    if (resumeAt) { const at = resumeAt; resumeAt = 0; audio.addEventListener('loadedmetadata', () => { if (token === playToken) audio.currentTime = at; }, { once: true }); }
    if (blob) enrich(t, blob).then(() => { if (token === playToken) updatePlayer(); });
    user.recent = [t.id, ...user.recent.filter(x => x !== t.id)].slice(0, 30); user.lastPlayed = t.id; saveUser();
    await audio.play().catch(e => { if (e.name === 'NotAllowedError') toast('Toque em ▶ para iniciar'); });
    prefetch();
  } catch (e) {
    if (token === playToken) toast(e.message || 'Não foi possível tocar');
  }
  updatePlayState();
}

// Aleatório ligado: avançar ou voltar (pelos botões) vai para outra música qualquer da fila.
function randomJump() {
  if (queue.length < 2) return false;
  const here = order[pos];
  let pick;
  do pick = Math.floor(Math.random() * queue.length); while (pick === here);
  pos = order.indexOf(pick); load();
  return true;
}
function next(auto) {
  if (!queue.length) return;
  if (!auto && shuffle && randomJump()) return;
  if (auto && (repeat === 'one' || (repeat === 'once' && !replayed))) {
    const once = repeat === 'once';
    audio.currentTime = 0; counted = false;
    // "1 vez": toca mais uma vez e depois desliga a repetição.
    if (once) { setRepeat('off'); toast('Repetindo mais uma vez'); }
    return audio.play();
  }
  if (pos + 1 >= order.length) { if (auto && repeat !== 'all') return; pos = -1; }
  pos++; load();
}
function prev() {
  if (shuffle && randomJump()) return;
  if (audio.currentTime > 3 || pos <= 0) audio.currentTime = 0; else { pos--; load(); }
}
function toggle() {
  if (!current) return;
  if (!audio.getAttribute('src')) return load();
  audio.paused ? audio.play().catch(() => toast('Não foi possível tocar')) : audio.pause();
}
const fmt = s => isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';

function updatePlayState() {
  document.querySelectorAll('[data-play]').forEach(b => b.innerHTML = svg(audio.paused ? 'play' : 'pause'));
}
function updatePlayer() {
  const t = current; $('#mini').hidden = !t; if (!t) return;
  $('#miniTitle').textContent = $('#pTitle').textContent = t.title;
  $('#miniArtist').textContent = $('#pArtist').textContent = t.artist || 'Artista desconhecido';
  $('#pSource').textContent = 'Tocando de ' + SRC[t.source];
  for (const [el, big] of [[$('#miniArt'), false], [$('#pArt'), true]]) {
    el.style.cssText = artStyle(t); el.className = 'art' + (big ? ' big' : ''); el.textContent = coverUrl(t) ? '' : '♪';
  }
  $('#pFav').classList.toggle('on', isFav(t.id));
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title, artist: t.artist, album: t.album,
    artwork: [{ src: coverUrl(t) || new URL('icons/icon-512.png', location.href).href }]
  });
  updatePlayState(); notifyNative(); refreshList();
}
// Atualiza a lista sem tirar o foco de um campo que está sendo digitado.
function refreshList() {
  if (tab === 'podcasts') { const box = $('#podResults'); if (box) { box.innerHTML = podRows(); paintIcons(); } return; }
  if (tab === 'settings' || tab === 'download' || tab === 'config') return;
  if (tab !== 'search') return render();
  $('#results').innerHTML = results(); paintIcons();
}

audio.addEventListener('play', () => { updatePlayState(); notifyNative(); });
audio.addEventListener('pause', () => { updatePlayState(); notifyNative(); });
audio.addEventListener('waiting', () => { if (streaming) $('#pSource').textContent = 'Carregando…'; });
audio.addEventListener('playing', () => {
  failures = 0; retried = null;
  if (current) $('#pSource').textContent = streaming ? 'Tocando pela internet' : 'Tocando de ' + SRC[current.source];
});
// Conta uma audição quando passam 20 s (ou metade, em faixas curtas).
audio.addEventListener('timeupdate', () => {
  if (counted || !current || !audio.duration) return;
  if (audio.currentTime < Math.min(20, audio.duration / 2)) return;
  counted = true;
  user.plays = user.plays || {};
  user.plays[current.id] = (user.plays[current.id] || 0) + 1;
  saveUser();
  if (tab === 'ranking') render();
});
audio.addEventListener('ended', () => {
  const done = current;
  next(true);
  // Fim da fila: libera a última. Nas trocas, quem libera é o load().
  if (current === done && audio.ended) release(done);
});
audio.addEventListener('error', () => {
  if (!audio.getAttribute('src')) return;
  if (streaming && current?.id === streaming) return retryStream(current);
  toast('Este arquivo não pôde ser reproduzido');
  if (++failures < 3 && pos + 1 < order.length) next(false);
});
audio.addEventListener('timeupdate', () => {
  const p = audio.duration ? audio.currentTime / audio.duration : 0;
  $('#seek').value = p * 1000; $('#miniBar').style.width = p * 100 + '%';
  $('#tNow').textContent = fmt(audio.currentTime); $('#tDur').textContent = fmt(audio.duration);
});
$('#seek').addEventListener('input', e => { if (audio.duration) audio.currentTime = e.target.value / 1000 * audio.duration; });

// Controles na tela de bloqueio e nos fones.
if ('mediaSession' in navigator) {
  const h = { play: () => toggle(), pause: () => audio.pause(), nexttrack: () => next(false), previoustrack: prev,
    seekto: d => audio.currentTime = d.seekTime };
  for (const [k, f] of Object.entries(h)) try { navigator.mediaSession.setActionHandler(k, f); } catch (e) {}
}

// ---------- Menus ----------
function sheet(html) { $('#sheetBox').innerHTML = html; $('#sheet').hidden = false; }
const closeSheet = () => $('#sheet').hidden = true;
const opt = (act, id, label, extra = '') => `<button class="opt" data-act="${act}" data-id="${esc(id)}" ${extra}>${esc(label)}</button>`;
function newList(list = user.playlists, label = 'playlist') {
  const name = (prompt('Nome: ' + label) || '').trim();
  if (!name) return null;
  let p = list.find(x => x.name === name);
  if (!p) list.push(p = { name, ids: [] });
  saveUser(); return p;
}
function menu(id) {
  const t = tracks.get(id);
  if (t.wish) return wishSheet(t);
  sheet(`<b>${esc(t.title)}</b>` + opt('playNext', id, 'Tocar a seguir') + opt('fav', id, isFav(id) ? 'Tirar das favoritas' : 'Favoritar ★') +
    opt('addTo', id, 'Adicionar à playlist') + opt('addToAlbum', id, 'Adicionar ao álbum') +
    (openCollection() && tab === 'library' ? opt('fromList', id, 'Tirar de ' + openCollection().name) : '') +
    (t.source !== 'local' ? opt(offline.has(id) ? 'undownload' : 'download', id, offline.has(id) ? 'Remover download' : 'Baixar para offline') : '') +
    (canFree(t) ? opt('free', id, `Liberar espaço (${mb(t.size)}) e guardar o link`) : '') +
    (t.offloaded ? opt('bringBack', id, 'Baixar de novo') : '') +
    opt('remove', id, 'Remover da biblioteca'));
}
function fav(id) {
  user.favs = isFav(id) ? user.favs.filter(x => x !== id) : [id, ...user.favs];
  saveUser(); if (current) $('#pFav').classList.toggle('on', isFav(current.id));
  tab === 'search' ? ($('#results').innerHTML = results(), paintIcons()) : render();
  keepFav(tracks.get(id));
}

const actions = {
  rankOpen: () => { tab = 'ranking'; render(); scrollTo(0, 0); },
  rankBack: () => { tab = 'home'; render(); },
  rankList: () => { const p = user.plays || {}; return byIds(Object.keys(p)).filter(t => p[t.id] > 0).sort((a, b) => p[b.id] - p[a.id] || a.title.localeCompare(b.title, 'pt-BR')).slice(0, 50); },
  rankPlay: () => playList(actions.rankList()),
  rankOne: el => playList(actions.rankList(), +el.dataset.i),
  rankReset: async () => { if (!confirm('Zerar o ranking de mais ouvidas?')) return; user.plays = {}; await saveUser(); render(); },
  goPodcasts: () => { closeSheet(); tab = 'podcasts'; pod.show = null; render(); scrollTo(0, 0); },
  podOpen: (el, url) => openShow(allShows().find(s => s.url === url)),
  podBack: () => { pod.show = null; render(); },
  podReload: () => openShow(pod.show, true),
  podMore: () => { pod.limit += 50; refreshList(); },
  podPlay: async el => { const item = pod.items[+el.dataset.i]; const t = await episodeTrack(item, item.show || pod.show.name); playList([t]); refreshList(); },
  podSave: async el => { const item = pod.items[+el.dataset.i]; saveOne(await episodeTrack(item, item.show || pod.show.name)); },
  podFav: async el => { const item = pod.items[+el.dataset.i]; const t = await episodeTrack(item, item.show || pod.show.name); fav(t.id); },
  podClear: () => { Object.assign(pod, { who: '', theme: '', prog: '', year: '', limit: 50 }); render(); },
  podAdd: () => addShow($('#podFeed').value.trim()),
  podRemove: async (el, url) => {
    if (!confirm('Tirar este podcast da lista? Os episódios adicionados continuam na biblioteca.')) return;
    user.podcasts = user.podcasts.filter(s => s.url !== url); await saveUser(); render();
  },
  podPageListen: () => episodeFromPage($('#podPage').value.trim(), false),
  podPageSave: () => episodeFromPage($('#podPage').value.trim(), true),
  podSite: () => Native.openUrl('https://jovemnerd.com.br/podcasts/nerdcast'),
  spotifyOpen: (el, url) => { closeSheet(); Native ? Native.openUrl(url) : window.open(url); },
  config: () => {
    if (tab !== 'config') beforeConfig = tab;
    tab = 'config'; render(); scrollTo(0, 0);
  },
  configBack: () => { tab = beforeConfig; render(); },
  format: async (el, id) => {
    const on = formats().includes(id);
    if (on && formats().length === 1) return toast('Deixe pelo menos um formato ligado');
    user.formats = FORMATS.filter(f => f === id ? !on : formats().includes(f));
    await saveUser(); render();
  },
  dlNow: () => {
    document.activeElement?.blur();
    const url = dl.url.trim(), type = linkKind(url);
    if (isSpotify(url)) return spotifySheet(url);
    if (!url.startsWith('https://')) return toast('Cole um link que comece com https://');
    if (isJovemNerd(url)) return episodeFromPage(url, true);
    if (type === 'both') return sheet('<b>Este vídeo faz parte de uma playlist</b>' +
      opt('dlList', url, 'Baixar a playlist (até 100 músicas)') + opt('dlOne', url, 'Baixar só este vídeo'));
    startDownload(url, type === 'playlist');
  },
  dlList: (el, url) => startDownload(url, true),
  dlOne: (el, url) => startDownload(url, false),
  saveOne: (el, id) => { closeSheet(); saveOne(tracks.get(id)); },
  retryPlay: () => { closeSheet(); retried = null; load(); },
  free: async (el, id) => {
    closeSheet();
    const t = tracks.get(id);
    if (current?.id === id && !audio.paused) return toast('Pause a música antes de liberar o espaço');
    toast(await freeTrack(t) ? 'Espaço liberado. O link foi guardado' : 'O Android não permitiu apagar este arquivo');
    render();
  },
  bringBack: (el, id) => { closeSheet(); saveOne(tracks.get(id)); },
  saveSpace: async () => {
    if (!user.saveSpace && !confirm('Ligar o modo economia? Músicas SEM estrela, baixadas pelo app, serão apagadas depois de ouvidas. Fica só o link, e ouvir de novo exige internet.')) return;
    user.saveSpace = !user.saveSpace; await saveUser(); render();
  },
  freeAll: async () => {
    const list = [...tracks.values()].filter(t => canFree(t) && !t.keep && !(current?.id === t.id && !audio.paused));
    if (!list.length) return toast('Nenhuma música sem estrela para liberar');
    if (!confirm(`Apagar ${list.length} MP3 sem estrela (${mb(list.reduce((a, t) => a + t.size, 0))}) e guardar os links? Para ouvir, será preciso baixar de novo, com internet.`)) return;
    let count = 0, bytes = 0;
    for (const t of list) if (await freeTrack(t)) { count++; bytes += t.size; }
    toast(`${count} de ${list.length} apagadas: ${mb(bytes)} liberados`); render();
  },
  dlPaste: () => Native.paste(),
  // Primeiro o que adicionar (vídeo ou playlist), depois como adicionar.
  addLink: () => {
    document.activeElement?.blur();
    const url = dl.url.trim(), type = linkKind(url);
    if (isSpotify(url)) return spotifySheet(url);
    if (!url.startsWith('https://')) return toast('Cole um link que comece com https://');
    if (isJovemNerd(url)) return episodeFromPage(url, false);
    if (type === 'both') return sheet('<b>Este vídeo faz parte de uma playlist</b>' +
      opt('chooseList', url, 'Adicionar a playlist') + opt('chooseOne', url, 'Adicionar só este vídeo'));
    return addAndPlay(url, type === 'playlist');
  },
  chooseList: (el, url) => addAndPlay(url, true),
  chooseOne: (el, url) => addAndPlay(url, false),
  dlCancel: () => Native.cancelDownload(),
  dlUpdate: () => Native.updateEngine(),
  pickFiles: () => $('#pickFiles').click(),
  pickFolder: () => $('#pickFolder').click(),
  scan: () => { toast('Procurando músicas…'); Native.scanMusic(); },
  goSources: () => { tab = 'settings'; render(); },
  play: el => {
    const t = shown[+el.dataset.i];
    return t.wish ? wishSheet(t) : playList(shown.slice(), +el.dataset.i);
  },
  importList: () => sheet(`<b>Importar lista</b>
    <input class="field" id="impName" placeholder="Nome da playlist" autocomplete="off">
    <textarea class="field" id="impText" rows="8" placeholder="Uma música por linha:&#10;Artista - Música&#10;Artista - Música"></textarea>
    <div class="row-btns"><button class="btn primary" data-act="impCreate">Criar playlist</button></div>`),
  impCreate: () => importText($('#impName').value, $('#impText').value),
  wishPaste: () => Native.paste(),
  wishSave: (el, id) => useLink(tracks.get(id), $('#wishLink').value.trim()),
  wishSearch: (el, id) => {
    const t = tracks.get(id);
    const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`${t.artist} ${t.title}`.trim());
    Native ? Native.openUrl(url) : window.open(url);
  },
  wishPick: (el, id) => sheet('<b>Escolha a música da biblioteca</b>' + (allTracks().map(x =>
    opt('wishUse', id, x.artist ? `${x.artist} - ${x.title}` : x.title, `data-with="${esc(x.id)}"`)).join('') || '<p class="muted">A biblioteca está vazia</p>')),
  wishUse: async (el, id) => { await replaceTrack(id, el.dataset.with); closeSheet(); render(); },
  playOne: (el, id) => playList([tracks.get(id), ...allTracks().filter(t => t.id !== id)]),
  shuffleAll: () => { shuffle = true; $('#bShuffle').classList.add('on'); const l = allTracks(); playList(l, Math.floor(Math.random() * l.length)); },
  more: () => { limit += 150; tab === 'search' ? ($('#results').innerHTML = results(), paintIcons()) : render(); },
  src: (el, id) => { srcFilter = id; render(); },
  lib: (el, id) => { libFilter = id; openList = null; sorting = false; limit = 150; render(); },
  open: (el, id) => { openList = id; sorting = false; render(); },
  back: () => { openList = null; sorting = false; render(); },
  newList: () => { if (newList()) render(); },
  delList: () => {
    if (!confirm(`Excluir ${kind()}? As músicas não são apagadas.`)) return;
    collections().splice(+openList.slice(4), 1); openList = null; saveUser(); dropOrphans().then(render);
  },
  renameList: () => {
    const c = openCollection(), name = (prompt('Novo nome', c.name) || '').trim();
    if (!name) return;
    if (collections().some(x => x !== c && x.name === name)) return toast('Esse nome já existe');
    c.name = name; saveUser(); render();
  },
  newAlbum: () => {
    const a = newList(user.albums, 'álbum');
    if (a) { openList = 'meu:' + user.albums.indexOf(a); render(); }
  },
  playSeq: () => {
    const c = openCollection(), list = c ? byIds(c.ids) : shown.slice();
    if (!list.length) return;
    shuffle = false; $('#bShuffle').classList.remove('on'); playList(list, 0);
  },
  sortToggle: () => { sorting = !sorting; render(); },
  moveSong: el => {
    const c = openCollection(), visible = byIds(c.ids).map(t => t.id), i = +el.dataset.i, j = i + +el.dataset.d;
    if (j < 0 || j >= visible.length) return;
    swap(c.ids, c.ids.indexOf(visible[i]), c.ids.indexOf(visible[j])); saveUser(); render();
  },
  pickSongs: () => {
    const c = openCollection();
    sheet(`<b>Marque as músicas na ordem desejada</b>` + (allTracks().map(t =>
      `<button class="opt" data-act="pickOne" data-id="${esc(t.id)}">${c.ids.includes(t.id) ? '☑' : '☐'} ${esc(t.title)}</button>`).join('') || '<p class="muted">Nenhuma música na biblioteca</p>') +
      '<div class="row-btns"><button class="btn primary" data-act="pickDone">Concluir</button></div>');
  },
  pickOne: (el, id) => {
    const c = openCollection(), had = c.ids.includes(id);
    c.ids = had ? c.ids.filter(x => x !== id) : [...c.ids, id];
    el.textContent = (had ? '☐ ' : '☑ ') + tracks.get(id).title; saveUser();
  },
  pickDone: () => { closeSheet(); render(); },
  addToAlbum: (el, id) => sheet('<b>Adicionar ao álbum</b>' + opt('albumNew', id, '+ Criar álbum') +
    user.albums.map((a, i) => opt('albumHere', id, a.name, `data-i="${i}"`)).join('')),
  albumNew: (el, id) => { const a = newList(user.albums, 'álbum'); if (a) addToList(a, id); },
  albumHere: (el, id) => addToList(user.albums[+el.dataset.i], id),
  back15: () => seekBy(-15),
  skip15: () => seekBy(15),
  moveQueue: el => {
    const i = +el.dataset.i, j = i + +el.dataset.d;
    if (j <= pos || j >= order.length) return;
    swap(order, i, j); ahead = null; queueSheet(); prefetch();
  },
  dropQueue: el => {
    const i = +el.dataset.i;
    if (i <= pos) return;
    order.splice(i, 1); ahead = null; queueSheet(); prefetch();
  },
  menu: (el, id) => menu(id),
  addedMenu: (el, id) => sheet(`<b>${esc(tracks.get(id).title)}</b>` + opt('dropAdded', id, 'Apagar só desta lista') + opt('remove', id, 'Remover da biblioteca')),
  dropAdded: (el, id) => {
    user.notRecent = [...(user.notRecent || []), id];
    saveUser(); closeSheet(); render(); toast('Apagada da lista. A música continua na biblioteca');
  },
  clearAdded: () => {
    if (!confirm('Limpar "Adicionadas recentemente"? As músicas continuam na biblioteca.')) return;
    user.notRecent = [...tracks.keys()]; // músicas adicionadas depois voltam a aparecer
    saveUser(); render();
  },
  restore: async () => { user.hidden = []; await saveUser(); Native.scanMusic(); render(); },
  fav: (el, id) => { fav(id); closeSheet(); },
  favCurrent: () => current && fav(current.id),
  playNext: (el, id) => {
    closeSheet(); if (!current) return playList([tracks.get(id)]);
    queue.push(id); order.splice(pos + 1, 0, queue.length - 1); toast('Será a próxima'); prefetch();
  },
  addTo: (el, id) => sheet('<b>Adicionar à playlist</b>' + opt('addNew', id, '+ Nova playlist') +
    user.playlists.map((p, i) => opt('addHere', id, p.name, `data-i="${i}"`)).join('')),
  addNew: (el, id) => { const p = newList(); if (p) addToList(p, id); },
  addHere: (el, id) => addToList(user.playlists[+el.dataset.i], id),
  fromList: (el, id) => { const p = openCollection(); p.ids = p.ids.filter(x => x !== id); saveUser(); closeSheet(); return dropOrphans().then(render); },
  download: (el, id) => { closeSheet(); return download(id); },
  undownload: async (el, id) => { closeSheet(); await DB.del('blobs', id); offline.delete(id); render(); },
  remove: async (el, id) => {
    closeSheet();
    if (!confirm('Remover da biblioteca do app? O arquivo original não é apagado.')) return;
    if (tracks.get(id)?.device) user.hidden = [...(user.hidden || []), id];
    await removeTrack(id);
  },
  sync: (el, id) => sync(id),
  disconnect: async (el, id) => {
    if (!confirm(`Desconectar ${SRC[id]} e tirar as músicas dele do app?`)) return;
    if (id === 'gdrive') { Drive.token = null; sessionStorage.removeItem('btx.gtoken'); }
    else { Dropbox.access = null; localStorage.removeItem('btx.dbxRefresh'); }
    for (const t of [...tracks.values()]) if (t.source === id) await removeTrack(t.id, false);
    render();
  },
  openPlayer: () => $('#player').classList.add('open'),
  closePlayer: () => $('#player').classList.remove('open'),
  toggle, next: () => next(false), prev,
  shuffle: () => { shuffle = !shuffle; toast(shuffle ? 'Aleatório ligado: avançar e voltar trocam por qualquer música' : 'Aleatório desligado'); $('#bShuffle').classList.toggle('on', shuffle); if (pos >= 0) buildOrder(order[pos]); },
  repeat: () => {
    setRepeat({ off: 'once', once: 'one', one: 'all', all: 'off' }[repeat]);
    toast(REPEAT[repeat][1]);
  },
  queue: () => queueSheet(),
  jump: el => { pos = +el.dataset.i; closeSheet(); load(); }
};
function addToList(p, id) { if (!p.ids.includes(id)) p.ids.push(id); saveUser(); closeSheet(); toast('Adicionada à playlist'); render(); }

document.addEventListener('click', async e => {
  if (e.target.id === 'sheet') return closeSheet();
  const nav = e.target.closest('[data-tab]');
  if (nav) { tab = nav.dataset.tab; openList = null; limit = 150; render(); scrollTo(0, 0); return; }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  try { await actions[el.dataset.act](el, el.dataset.id); }
  catch (err) { toast(err.message || 'Algo deu errado'); render(); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'podQ') { pod.q = e.target.value; pod.limit = 50; refreshList(); }
  if (e.target.id === 'podPage') pod.page = e.target.value;
  if (/^pod_(who|theme|year)$/.test(e.target.id)) { pod[e.target.id.slice(4)] = e.target.value; pod.limit = 50; refreshList(); }
  if (e.target.id === 'q') { query = e.target.value; limit = 150; $('#results').innerHTML = results(); paintIcons(); }
  if (e.target.id === 'dlUrl') dl.url = e.target.value;
  if (e.target.dataset.key) Settings.set(e.target.dataset.key, e.target.value.trim());
});
document.addEventListener('change', e => {
  const id = e.target.id;
  if (id === 'podSort') pod.sort = e.target.value;
  else if (id === 'pod_prog') pod.prog = e.target.value;
  else return;
  pod.limit = 50; render();
});
for (const id of ['#pickFiles', '#pickFolder']) $(id).addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = ''; await importFiles(files);
});

(async function init() {
  $('#navDownload').hidden = !Native;
  $('#navPod').hidden = !Native;
  paintIcons(); updatePlayState();
  try {
    (await DB.all('tracks')).forEach(t => tracks.set(t.id, t));
    offline = new Set(await DB.keys('blobs'));
    user = Object.assign(user, await DB.get('kv', 'user'));
    // Tira da biblioteca o que não é MP3 e foi adicionado por versões anteriores.
    for (const t of [...tracks.values()]) if (!AUDIO_EXT.test(t.file)) await removeTrack(t.id, false);
  } catch (e) { toast('O navegador bloqueou o armazenamento (modo anônimo?)'); }
  Drive.restore();
  if (Settings.get('googleClientId')) Drive.load().catch(() => {}); // deixa o popup pronto para o toque
  render();
  try { if (await Dropbox.handleRedirect()) { tab = 'settings'; await sync('dropbox'); } }
  catch (e) { toast(e.message); }
  if (Native) Native.scanMusic();
  else if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
})();
