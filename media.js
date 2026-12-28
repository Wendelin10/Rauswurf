// Eigene Medien: der Host wählt Dateien auf seinem Gerät, Mitspieler holen sie sich verschlüsselt ab.
// Nichts davon liegt auf der Webseite oder im Repo.
window.Media = (function () {
  const PART = 48 * 1024, MAX_AUDIO = 8 * 1024 * 1024, MAX_GIF = 2 * 1024 * 1024;
  let items = [];       // { id, kind: 'meme' | 'music' | 'gong', mime, parts, url, data: [] }
  let changed = () => {};
  let ask = null, wanted = new Set(), timer = null;

  const toBase64 = (bytes) => {
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(text);
  };
  const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

  function apply() {
    const url = (kind) => (items.find((m) => m.kind === kind && m.url) || {}).url || null;
    Sound.setMusic(url('music'));
    Sound.setGong(url('gong'));
    changed();
  }

  // große Fotos verkleinern, damit die Übertragung schnell geht
  async function shrink(file) {
    if (file.type === 'image/gif') return file.size <= MAX_GIF ? file : null;
    const image = await createImageBitmap(file);
    const scale = Math.min(1, 800 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return new Promise((done) => canvas.toBlob(done, 'image/webp', 0.85));
  }

  // Host: Dateien einlesen. Gibt die Namen der ausgelassenen Dateien zurück.
  async function pick(files) {
    const found = [], skipped = [];
    let music = false, gong = false;
    for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
      let kind = null, blob = file;
      if (file.type.startsWith('image/')) {
        kind = 'meme';
        blob = await shrink(file).catch(() => null);
      } else if (file.type.startsWith('audio/') && file.size <= MAX_AUDIO) {
        if (/gong/i.test(file.name) && !gong) { kind = 'gong'; gong = true; }
        else if (!music) { kind = 'music'; music = true; }
      }
      if (!kind || !blob) { skipped.push(file.name); continue; }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      found.push({ kind, mime: blob.type, bytes, parts: Math.ceil(bytes.length / PART), url: URL.createObjectURL(blob) });
    }
    if (found.length) {
      items.forEach((m) => m.url && URL.revokeObjectURL(m.url));
      const stamp = Date.now().toString(36);
      // Ton zuerst klein, Musik zuletzt: so sind die Memes schnell da
      const order = { gong: 0, meme: 1, music: 2 };
      items = found.sort((a, b) => order[a.kind] - order[b.kind]).map((m, i) => ({ ...m, id: stamp + '-' + i }));
      apply();
    }
    return skipped;
  }

  const manifest = () => items.map(({ id, kind, mime, parts }) => ({ id, kind, mime, parts }));

  function part(id, i) {
    const item = items.find((m) => m.id === id);
    return item && item.bytes && i >= 0 && i < item.parts ? toBase64(item.bytes.subarray(i * PART, (i + 1) * PART)) : null;
  }

  // Mitspieler: immer ein paar Stücke anfordern, bei Verlust nach 4 s erneut
  function request() {
    clearTimeout(timer);
    wanted.clear();
    const item = items.find((m) => !m.url);
    if (!item || !ask) return;
    const missing = [];
    for (let i = 0; i < item.parts && missing.length < 4; i++) if (!item.data[i]) missing.push(i);
    missing.forEach((i) => wanted.add(item.id + ':' + i));
    ask(item.id, missing);
    timer = setTimeout(request, 4000);
  }

  function sync(list, send) {
    ask = send;
    if (!list || list.map((m) => m.id).join() === items.map((m) => m.id).join()) return;
    items.forEach((m) => m.url && !list.some((n) => n.id === m.id) && URL.revokeObjectURL(m.url));
    items = list.map((m) => items.find((old) => old.id === m.id) || { ...m, data: [] });
    apply();
    request();
  }

  function receive({ id, i, data }) {
    const item = items.find((m) => m.id === id);
    if (!item || item.url || i < 0 || i >= item.parts) return;
    item.data[i] = fromBase64(data);
    wanted.delete(id + ':' + i);
    if (item.data.filter(Boolean).length === item.parts) {
      item.url = URL.createObjectURL(new Blob(item.data, { type: item.mime }));
      apply();
    }
    if (!wanted.size) request();
  }

  // das Meme zur Zufallszahl des Hosts; null, solange es noch nicht da ist
  function meme(r) {
    const memes = items.filter((m) => m.kind === 'meme');
    return memes.length ? memes[Math.floor(r * memes.length)].url || null : null;
  }

  function summary() {
    if (!items.length) return '';
    const ready = items.filter((m) => m.url).length;
    if (ready < items.length) return `Lade Medien vom Host … ${ready}/${items.length}`;
    const count = items.filter((m) => m.kind === 'meme').length;
    const has = (kind) => items.some((m) => m.kind === kind);
    return `✔ ${count} Memes${has('music') ? ', Musik' : ''}${has('gong') ? ', Gong' : ''}`;
  }

  return { pick, manifest, part, sync, receive, meme, summary, onChange: (fn) => { changed = fn; } };
})();
