// Service worker: guarda o app para abrir sem internet e as fotos dos produtos.
const APP = 'pdv-app-v45';
const FOTOS = '6c763daa8b'; // versão das miniaturas (atualizada por fotos/gerar_miniaturas.py)
const ARQ = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icon.svg',
  'marca/logo-negativo.svg', 'marca/logo-positivo.svg', 'marca/JockeyOne-Regular.ttf', 'marca/FamiljenGrotesk-VariableFont_wght.ttf',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'];
self.addEventListener('install', e => {
  // guarda o app e todas as miniaturas dos produtos: funcionam offline desde a instalação
  e.waitUntil(caches.open(APP).then(async c => {
    // v2.3: os arquivos do app são obrigatórios (se faltar um, a versão antiga continua valendo); bibliotecas e fotos são opcionais
    await c.addAll(ARQ.filter(u => !u.startsWith('http')).map(u => new Request(u, { cache: 'reload' })));
    await Promise.all(ARQ.filter(u => u.startsWith('http')).map(u => c.add(u).catch(() => null)));
    try { const ind = await (await fetch('fotos/indice.json', { cache: 'no-cache' })).json(); await c.put('fotos/indice.json', new Response(JSON.stringify(ind), { headers: { 'Content-Type': 'application/json' } }));
      await Promise.all([...new Set(Object.values(ind.skus || {}))].map(f => c.add('fotos/' + f).catch(() => null))); } catch (err) { }
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('pdv-app-') && k !== APP).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  // fotos: cache primeiro (guardadas pelo botão "Guardar fotos" ou na primeira vez que aparecem)
  if (r.destination === 'image' && u.origin !== location.origin) {
    e.respondWith(caches.open('pdv-fotos').then(async c => {
      const hit = await c.match(r.url); if (hit) return hit;
      try { const res = await fetch(r.url, { mode: 'no-cors' }); c.put(r.url, res.clone()); return res; } catch (err) { return Response.error(); }
    }));
    return;
  }
  // sincronização e outros serviços externos passam direto (nunca vão para o cache)
  if (u.origin !== location.origin && u.hostname !== 'cdnjs.cloudflare.com' && u.hostname !== 'cdn.jsdelivr.net') return;
  // app: rede primeiro, revalidando com o servidor (versão nova chega na primeira abertura com internet); offline usa o cache
  const req = r.mode === 'navigate' ? new Request(r.url, { cache: 'no-cache', credentials: 'same-origin' }) : (u.origin === location.origin ? new Request(r, { cache: 'no-cache' }) : r);
  const doCache = () => caches.match(r.url, { ignoreSearch: true });
  // bibliotecas de versão fixa (CDN): cache primeiro
  if (u.origin !== location.origin) { e.respondWith(doCache().then(m => m || fetch(new Request(r.url, { mode: 'cors', credentials: 'omit' })).then(res => { if (res.ok) { const cp = res.clone(); caches.open(APP).then(c => c.put(r.url, cp)); } return res; }).catch(() => fetch(r)))); return; }
  // app: rede primeiro, mas com sinal fraco usa o cache depois de 3 s (a rede continua e atualiza o cache para a próxima vez)
  const rede = fetch(req).then(res => { if (res.ok) { const cp = res.clone(); caches.open(APP).then(c => c.put(r.url, cp)); } return res; });
  e.respondWith(new Promise(resolve => {
    let feito = false; const fim = x => { if (!feito && x) { feito = true; resolve(x); } };
    const t = setTimeout(() => doCache().then(fim), 3000);
    rede.then(res => { clearTimeout(t); fim(res); })
      .catch(() => { clearTimeout(t); doCache().then(m => m || caches.match('index.html')).then(m => fim(m || Response.error())); });
  }));
});
