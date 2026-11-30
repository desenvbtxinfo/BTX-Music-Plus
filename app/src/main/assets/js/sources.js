// Conexão com Google Drive e Dropbox. Tudo roda no aparelho; não há servidor próprio.
// Formatos que o player consegue abrir. O que aparece é escolhido na engrenagem.
const FORMATS = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'flac'];
const DEFAULT_FORMATS = ['mp3', 'wav'];
const AUDIO_EXT = new RegExp(`\\.(${FORMATS.join('|')})$`, 'i');

// Ponte com o app Android (só existe dentro do APK).
const Native = window.BTXNative || null;

const Settings = {
  get: k => localStorage.getItem('btx.' + k) || (window.BTX_CONFIG || {})[k] || '',
  set: (k, v) => v ? localStorage.setItem('btx.' + k, v) : localStorage.removeItem('btx.' + k)
};

const Drive = {
  token: null, expires: 0, client: null,
  get ready() { return !!this.token && Date.now() < this.expires; },
  load() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    return this.loading || (this.loading = new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = ok;
      s.onerror = () => { this.loading = null; s.remove(); no(new Error('Sem acesso ao login do Google')); };
      document.head.append(s);
    }));
  },
  // Precisa ser chamado a partir de um toque, pois abre um popup.
  async connect() {
    const id = Settings.get('googleClientId');
    if (!id) throw new Error('Informe o Client ID do Google na aba Fontes');
    await this.load();
    return new Promise((ok, no) => {
      google.accounts.oauth2.initTokenClient({
        client_id: id,
        scope: 'https://www.googleapis.com/auth/drive.readonly',
        callback: r => {
          if (r.error) return no(new Error('Google: ' + r.error));
          this.token = r.access_token;
          this.expires = Date.now() + (r.expires_in - 60) * 1000;
          sessionStorage.setItem('btx.gtoken', JSON.stringify([this.token, this.expires]));
          ok();
        },
        error_callback: () => no(new Error('Login do Google cancelado ou popup bloqueado'))
      }).requestAccessToken();
    });
  },
  restore() {
    try { [this.token, this.expires] = JSON.parse(sessionStorage.getItem('btx.gtoken')) || [null, 0]; } catch (e) {}
  },
  async api(path) {
    if (!this.ready) throw new Error('Reconecte o Google Drive na aba Fontes');
    const r = await fetch('https://www.googleapis.com/drive/v3/' + path, { headers: { Authorization: 'Bearer ' + this.token } });
    if (r.status === 401) { this.token = null; throw new Error('Sessão do Google expirou. Reconecte na aba Fontes'); }
    if (!r.ok) throw new Error('Google Drive respondeu com erro ' + r.status);
    return r;
  },
  async list() {
    const files = []; let page = '';
    do {
      const q = new URLSearchParams({
        q: "mimeType contains 'audio/' and trashed = false",
        fields: 'nextPageToken,files(id,name,size)', pageSize: '1000',
        supportsAllDrives: 'true', includeItemsFromAllDrives: 'true'
      });
      if (page) q.set('pageToken', page);
      const j = await (await this.api('files?' + q)).json();
      files.push(...j.files); page = j.nextPageToken;
    } while (page);
    return files.filter(f => AUDIO_EXT.test(f.name))
      .map(f => ({ id: 'gdrive:' + f.id, source: 'gdrive', ref: f.id, file: f.name, size: +f.size || 0 }));
  },
  // O player não envia o cabeçalho de login, então o arquivo é baixado antes de tocar.
  async blob(t) { return (await this.api(`files/${encodeURIComponent(t.ref)}?alt=media&supportsAllDrives=true`)).blob(); }
};

const Dropbox = {
  access: null, expires: 0,
  get ready() { return !!localStorage.getItem('btx.dbxRefresh'); },
  redirectUri: () => Native ? 'btxmusic://dropbox-auth' : location.origin + location.pathname.replace(/index\.html$/, ''),
  // Login OAuth com PKCE (não usa segredo do app).
  async connect() {
    const key = Settings.get('dropboxAppKey');
    if (!key) throw new Error('Informe a App key do Dropbox na aba Fontes');
    const b64 = a => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const verifier = b64(crypto.getRandomValues(new Uint8Array(48)));
    const state = b64(crypto.getRandomValues(new Uint8Array(16)));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    localStorage.setItem('btx.dbxVerifier', verifier);
    localStorage.setItem('btx.dbxState', state);
    const url = 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({
      client_id: key, response_type: 'code', redirect_uri: this.redirectUri(), state,
      code_challenge: b64(hash), code_challenge_method: 'S256', token_access_type: 'offline'
    });
    if (Native) Native.openUrl(url); else location.href = url;
  },
  async tokenRequest(params) {
    const r = await fetch('https://api.dropboxapi.com/oauth2/token', {
      method: 'POST', body: new URLSearchParams({ ...params, client_id: Settings.get('dropboxAppKey') })
    });
    if (!r.ok) throw new Error('Falha no login do Dropbox. Conecte novamente');
    const j = await r.json();
    this.access = j.access_token; this.expires = Date.now() + (j.expires_in - 60) * 1000;
    if (j.refresh_token) localStorage.setItem('btx.dbxRefresh', j.refresh_token);
  },
  async handleRedirect(search = location.search) {
    const q = new URLSearchParams(search);
    const code = q.get('code'), state = q.get('state');
    if (!state || state !== localStorage.getItem('btx.dbxState')) return false;
    history.replaceState(null, '', location.pathname);
    const code_verifier = localStorage.getItem('btx.dbxVerifier');
    localStorage.removeItem('btx.dbxState'); localStorage.removeItem('btx.dbxVerifier');
    if (!code) return false;
    await this.tokenRequest({ grant_type: 'authorization_code', code, code_verifier, redirect_uri: this.redirectUri() });
    return true;
  },
  async rpc(endpoint, body) {
    if (!this.ready) throw new Error('Conecte o Dropbox na aba Fontes');
    if (!this.access || Date.now() > this.expires)
      await this.tokenRequest({ grant_type: 'refresh_token', refresh_token: localStorage.getItem('btx.dbxRefresh') });
    const r = await fetch('https://api.dropboxapi.com/2/' + endpoint, {
      method: 'POST', headers: { Authorization: 'Bearer ' + this.access, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!r.ok) throw new Error('Dropbox respondeu com erro ' + r.status);
    return r.json();
  },
  async list() {
    let j = await this.rpc('files/list_folder', { path: '', recursive: true });
    const all = [...j.entries];
    while (j.has_more) { j = await this.rpc('files/list_folder/continue', { cursor: j.cursor }); all.push(...j.entries); }
    return all.filter(e => e['.tag'] === 'file' && AUDIO_EXT.test(e.name))
      .map(e => ({ id: 'dropbox:' + e.id, source: 'dropbox', ref: e.id, file: e.name, size: e.size }));
  },
  async link(t) { return (await this.rpc('files/get_temporary_link', { path: t.ref })).link; },
  async blob(t) {
    const r = await fetch(await this.link(t));
    if (!r.ok) throw new Error('Não foi possível baixar do Dropbox');
    return r.blob();
  }
};
