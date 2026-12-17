/* Encryption for everything that leaves the phone: AES-256-GCM, key derived
   from a shared passphrase with PBKDF2-SHA256. The passphrase is never stored;
   the derived key is kept on the phone as a non-extractable CryptoKey. */
(function (root) {
  'use strict';
  const ITERATIONS = 600000;
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const newSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));

  async function derive(passphrase, salt) {
    const base = await crypto.subtle.importKey('raw', enc.encode(passphrase.normalize('NFKC').trim()), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: ITERATIONS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { key, salt };
  }
  async function seal(k, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k.key, enc.encode(JSON.stringify(obj)));
    return JSON.stringify({ app: 'points-pact', v: 2, salt: k.salt, iv: b64(iv), data: b64(new Uint8Array(data)) });
  }
  async function open(k, box) {
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, k.key, unb64(box.data));
    return JSON.parse(dec.decode(out));
  }

  function store(mode, run) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('points-pact-keys', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('k');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const tx = req.result.transaction('k', mode), r = run(tx.objectStore('k'));
        tx.oncomplete = () => { req.result.close(); resolve(r.result); };
        tx.onerror = () => { req.result.close(); reject(tx.error); };
      };
    });
  }
  root.Crypt = {
    derive, seal, open, newSalt,
    load: (name = 'key') => store('readonly', s => s.get(name)),
    keep: (k, name = 'key') => store('readwrite', s => s.put(k, name)),
    forget: () => store('readwrite', s => s.clear())
  };
})(this);
