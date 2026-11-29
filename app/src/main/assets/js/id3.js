// Leitor de tags ID3v2 (título, artista, álbum e capa) sem bibliotecas externas.
const ID3 = (() => {
  const syncsafe = (b, i) => (b[i] << 21) | (b[i+1] << 14) | (b[i+2] << 7) | b[i+3];
  const uint = (b, i, n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + b[i+k]; return v; };
  const text = (bytes, enc) => new TextDecoder(['windows-1252','utf-16','utf-16be','utf-8'][enc] || 'utf-8')
    .decode(bytes).split('\0')[0].trim();

  async function read(blob) {
    const out = {};
    try {
      const head = new Uint8Array(await blob.slice(0, 10).arrayBuffer());
      if (String.fromCharCode(...head.slice(0, 3)) !== 'ID3') return out;
      const ver = head[3], size = syncsafe(head, 6);
      if (ver < 2 || ver > 4 || size > 15e6) return out;
      const b = new Uint8Array(await blob.slice(10, 10 + size).arrayBuffer());
      let i = 0;
      if (ver > 2 && head[5] & 0x40) i = ver === 4 ? syncsafe(b, 0) : uint(b, 0, 4) + 4;
      const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10;
      while (i + hdr <= b.length) {
        const id = String.fromCharCode(...b.slice(i, i + idLen));
        if (!/^[A-Z0-9]+$/.test(id)) break;
        const len = ver === 4 ? syncsafe(b, i + 4) : uint(b, i + idLen, idLen);
        if (len <= 0 || i + hdr + len > b.length) break;
        const d = b.subarray(i + hdr, i + hdr + len);
        const key = { TIT2:'title', TT2:'title', TPE1:'artist', TP1:'artist', TALB:'album', TAL:'album' }[id];
        if (key) out[key] = text(d.subarray(1), d[0]);
        if ((id === 'APIC' || id === 'PIC') && !out.cover) {
          const enc = d[0]; let j = 1, mime;
          if (ver === 2) { mime = text(d.subarray(1, 4), 0).toLowerCase() === 'png' ? 'image/png' : 'image/jpeg'; j = 4; }
          else { const z = d.indexOf(0, 1); mime = text(d.subarray(1, z), 0) || 'image/jpeg'; j = z + 1; }
          j++; // tipo da imagem
          if (enc === 1 || enc === 2) { while (j + 1 < d.length && (d[j] || d[j+1])) j += 2; j += 2; }
          else { while (j < d.length && d[j]) j++; j++; }
          if (/^image\/(jpe?g|png|webp|gif)$/i.test(mime)) out.cover = new Blob([d.slice(j)], { type: mime });
        }
        i += hdr + len;
      }
    } catch (e) { /* tag inválida: usa o nome do arquivo */ }
    return out;
  }

  // "Artista - Título.mp3" -> { artist, title }
  function fromName(name) {
    const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/^\d{1,3}[.)\s-]+(?=\D)/, '').trim();
    const parts = base.split(' - ');
    return parts.length > 1 ? { artist: parts[0], title: parts.slice(1).join(' - ') } : { title: base || name };
  }
  return { read, fromName };
})();
