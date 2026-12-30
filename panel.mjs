import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';

const PORT = 3000;
const OUT_DIR = path.resolve('out');
const PUB_DIR = path.resolve('studio/public');
const KEY_FILE = path.resolve('.deepseek_key');
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(PUB_DIR, { recursive: true });

let activeJob = null;
let logs = ['Пульт запущен. Если движок ещё не стоит — нажми "1. Установить движок видео".'];

function pushLog(text) {
  const lines = String(text).split(/\r?\n/).filter(Boolean);
  logs = [...logs, ...lines].slice(-80);
}

function getDiskFree() {
  try {
    return execSync("df -h . | awk 'NR==2{print $4 \" свободно из \" $2}'").toString().trim();
  } catch {
    return '—';
  }
}

function runCmd(label, cmd) {
  if (activeJob) return false;
  logs = [`▶ ${label}...`];
  const env = { ...process.env };
  if (fs.existsSync(KEY_FILE)) {
    const k = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (k) env.DEEPSEEK_API_KEY = k;
  }
  const proc = spawn('bash', ['-lc', `export PATH="$HOME/.opencode/bin:$HOME/.local/bin:$PATH"; ${cmd}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env,
  });
  activeJob = { label, proc };
  proc.stdout.on('data', (d) => pushLog(d));
  proc.stderr.on('data', (d) => pushLog(d));
  proc.on('close', (code) => {
    pushLog(code === 0 ? `✅ Готово: ${label}` : `❌ Ошибка (код ${code}): ${label}`);
    activeJob = null;
  });
  return true;
}

function writeSetupFiles() {
  const agents = `# AGENTS.md — Mobile YouTube Studio (Remotion + Three.js)
- Remotion workspace is inside ./studio/.
- Read .opencode/skills/ and .agents/skills/ before writing compositions.
- Always register two compositions in studio/src/Root.tsx:
  - LongForm (1920x1080, 30 fps, ~10 min documentary)
  - ShortClip (1080x1920, 30 fps, 45-60 sec teaser)
- Style: Vox + PolyMatter + Stylized 3D (maps, charts, cards, ThreeCanvas 3D dioramas).
- Deterministic frames ONLY: useCurrentFrame(), fps, interpolate(), spring(), seeded random(). Never Math.random() or CSS animations.
- Audio lives in studio/public/voice.mp3 and word timings in studio/public/words.json.
- Render with --gl=angle --angle=swiftshader and save outputs to ../out/test.mp4, ../out/short.mp4, ../out/final.mp4.`;
  fs.writeFileSync('AGENTS.md', agents, 'utf8');

  fs.writeFileSync(
    '/tmp/install_studio.sh',
    [
      'set -e',
      'sudo apt-get update && sudo apt-get install -y ffmpeg python3 python3-venv libnss3 libdbus-1-3 libatk1.0-0 libgbm-dev libasound2 libxrandr2 libxkbcommon-dev libxfixes3 libxcomposite1 libxdamage1 libatk-bridge2.0-0 libpango-1.0-0 libcairo2 libcups2 fontconfig',
      '[ -d .venv ] || python3 -m venv .venv',
      '.venv/bin/pip install -q edge-tts faster-whisper',
      '[ -d studio ] || npx -y create-video@latest --yes --three --tailwind --skills studio',
      '(cd studio && npx remotion browser ensure)',
      'npx -y skills add remotion-dev/skills -a opencode -y || true',
      'npx -y skills add remotion-dev/skills --skill 3d -a opencode -y || true',
      'npx -y skills add doorlessai/explainer-video -a opencode -y || true',
      'mkdir -p .opencode/skills out studio/public',
      '[ -d .opencode/skills/remotion-templates ] || git clone --depth 1 https://github.com/ali-abassi/remotion-templates.git .opencode/skills/remotion-templates || true',
      'which opencode >/dev/null 2>&1 || (curl -fsSL https://opencode.ai/install | bash)',
      'echo "ALL INSTALLED OK"',
    ].join('\n')
  );

  fs.writeFileSync(
    '/tmp/tts.py',
    [
      'import asyncio, sys, edge_tts',
      'async def main():',
      '    text = open(sys.argv[1], encoding="utf-8").read().strip()',
      '    if not text: raise SystemExit("Empty script.txt")',
      '    await edge_tts.Communicate(text, sys.argv[2], rate=sys.argv[3]).save(sys.argv[4])',
      '    print("Saved voice:", sys.argv[4])',
      'asyncio.run(main())',
    ].join('\n')
  );

  fs.writeFileSync(
    '/tmp/whisper_sync.py',
    [
      'import json, sys',
      'from faster_whisper import WhisperModel',
      'model = WhisperModel("base", device="cpu", compute_type="int8")',
      'segments, _ = model.transcribe(sys.argv[1], word_timestamps=True)',
      'words = []',
      'for s in segments:',
      '    for w in (s.words or []):',
      '        words.append({"word": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)})',
      'with open(sys.argv[2], "w", encoding="utf-8") as f:',
      '    json.dump(words, f, ensure_ascii=False, indent=2)',
      'print(f"Saved {len(words)} words")',
    ].join('\n')
  );
}

const HTML = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1" />
<title>Mobile AI Studio</title>
<style>
  * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
  body { margin: 0; padding: 12px; background: #0d1117; color: #f0f6fc; padding-bottom: 40px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .sub { font-size: 12px; color: #8b949e; margin-bottom: 10px; }
  .card { background: #161b22; border: 1px solid #30363d; border-radius: 14px; padding: 13px; margin-bottom: 12px; }
  .title { font-size: 12px; font-weight: 700; color: #8b949e; text-transform: uppercase; margin-bottom: 9px; }
  .btn { display: block; width: 100%; padding: 13px 10px; border: 0; border-radius: 11px; font-size: 15px; font-weight: 700; text-align: center; text-decoration: none; cursor: pointer; margin-bottom: 8px; color: #fff; }
  .btn:last-child { margin-bottom: 0; }
  .green { background: #238636; }
  .blue { background: #1f6feb; }
  .purple { background: #8957e5; }
  .gray { background: #21262d; color: #e6edf3; border: 1px solid #30363d; }
  .red { background: #da3633; }
  .row { display: flex; gap: 8px; margin-bottom: 8px; }
  .row:last-child { margin-bottom: 0; }
  .row > * { flex: 1; margin-bottom: 0; }
  textarea, select, input {
    width: 100%; padding: 10px; background: #0d1117; border: 1px solid #30363d;
    border-radius: 10px; color: #f0f6fc; font-size: 14px; margin-bottom: 8px;
  }
  textarea { min-height: 95px; resize: vertical; }
  pre { background: #010409; padding: 10px; border-radius: 10px; font-size: 12px; overflow-x: auto; max-height: 250px; white-space: pre-wrap; margin: 0 0 8px; color: #9ecbff; border: 1px solid #21262d; }
  video, img.still { width: 100%; border-radius: 10px; margin: 8px 0; background: #000; display: block; }
  .item { border-bottom: 1px solid #30363d; padding-bottom: 10px; margin-bottom: 10px; }
  .item:last-child { border-bottom: 0; margin-bottom: 0; padding-bottom: 0; }
  .pill { display: inline-block; padding: 3px 8px; border-radius: 99px; font-size: 12px; background: #21262d; color: #8b949e; }
  .busy { background: #9e6a03; color: #fff; }
</style>
</head>
<body>
  <h1>🎬 Mobile AI Studio</h1>
  <div class="sub">Диск: <span id="disk">...</span> • <span id="badge" class="pill">Ожидание</span></div>

  <div class="card">
    <div class="title">1. Первая настройка (нажать 1 раз)</div>
    <button class="btn purple" onclick="act('install')">⚙️ Установить движок видео и скилы</button>
    <div class="row">
      <input id="apiKey" type="password" placeholder="DeepSeek API Key (или пусто для free)" />
      <button class="btn gray" style="max-width:110px" onclick="saveKey()">🔑 Сохр.</button>
    </div>
    <div class="row">
      <input id="modelName" type="text" value="opencode/deepseek-v4.1-flash-free" placeholder="Модель (или deepseek/deepseek-v4-flash)" />
      <button class="btn gray" style="max-width:110px" onclick="act('models')">📋 Модели</button>
    </div>
  </div>

  <div class="card">
    <div class="title">2. Чат с DeepSeek (OpenCode)</div>
    <textarea id="promptBox" placeholder="Напиши задачу ИИ (например: создай тестовую сцену про Poyais на 15 секунд)..."></textarea>
    <div class="row">
      <button class="btn green" onclick="sendChat(true)">💬 Отправить (продолжить чат)</button>
      <button class="btn gray" style="max-width:110px" onclick="sendChat(false)">🆕 Новый</button>
    </div>
  </div>

  <div class="card">
    <div class="title">3. Лог и ответ ИИ</div>
    <pre id="logs">Загрузка...</pre>
    <div class="row">
      <button class="btn red" id="stopBtn" style="display:none" onclick="act('stop')">🛑 Стоп</button>
      <button class="btn gray" onclick="copyLogs()">📋 Копировать лог</button>
      <button class="btn gray" onclick="act('clean')">🧹 Кэш</button>
    </div>
  </div>

  <div class="card">
    <div class="title">4. Сценарий и Озвучка</div>
    <textarea id="scriptBox" placeholder="Вставь сюда английский сценарий для озвучки..."></textarea>
    <div class="row">
      <select id="voice">
        <option value="en-US-AndrewNeural">Andrew (US)</option>
        <option value="en-US-BrianNeural">Brian (US)</option>
        <option value="en-GB-RyanNeural">Ryan (UK)</option>
        <option value="en-US-AvaNeural">Ava (US)</option>
      </select>
      <select id="rate">
        <option value="+0%">1.0x</option>
        <option value="+5%" selected>+5%</option>
        <option value="+10%">+10%</option>
      </select>
    </div>
    <div class="row">
      <button class="btn gray" onclick="saveScript()">💾 Сохранить текст</button>
      <button class="btn purple" onclick="genTTS()">🗣️ Озвучить (MP3)</button>
    </div>
    <button class="btn blue" onclick="act('whisper')">📝 Разбить голос по словам (words.json)</button>
    <input id="fileInput" type="file" style="margin-top:8px" />
    <button class="btn gray" onclick="uploadFile()">⬆️ Загрузить свой файл с телефона</button>
  </div>

  <div class="card">
    <div class="title">5. Проверка и Рендер</div>
    <div class="row">
      <button class="btn gray" onclick="act('tsc')">✅ Код (tsc)</button>
      <button class="btn gray" onclick="act('probe')">🔍 Инфо MP4</button>
      <button class="btn gray" onclick="act('npm_i')">📦 npm i</button>
    </div>
    <div class="row">
      <input id="frameNum" type="number" value="0" min="0" style="max-width:100px" />
      <button class="btn blue" onclick="renderStill()">🖼️ Превью кадра</button>
    </div>
    <button class="btn blue" onclick="act('test')">🎬 Тест 15 сек (test.mp4)</button>
    <div class="row">
      <button class="btn green" onclick="act('short')">📱 Shorts</button>
      <button class="btn green" onclick="act('long')">🎥 10 минут</button>
    </div>
  </div>

  <div class="card">
    <div class="title">6. Готовые видео и кадры (out/)</div>
    <div id="outFiles">Пока пусто</div>
  </div>

  <div class="card">
    <div class="title">7. Файлы проекта (studio/public/)</div>
    <div id="pubFiles">Пока пусто</div>
  </div>

<script>
let scriptLoaded = false;
async function api(url, opts) { return fetch(url, opts); }
async function saveKey() {
  const k = document.getElementById('apiKey').value;
  await api('/api/key', { method: 'POST', body: k });
  alert('Ключ сохранён');
}
async function sendChat(cont) {
  const prompt = document.getElementById('promptBox').value.trim();
  const model = document.getElementById('modelName').value.trim();
  if (!prompt) return alert('Напиши задачу');
  await api('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, model, cont }),
  });
  refresh();
}
async function saveScript() {
  await api('/api/script', { method: 'POST', body: document.getElementById('scriptBox').value });
  alert('Сценарий сохранён');
  refresh();
}
async function genTTS() {
  await api('/api/script', { method: 'POST', body: document.getElementById('scriptBox').value });
  const v = encodeURIComponent(document.getElementById('voice').value);
  const rt = encodeURIComponent(document.getElementById('rate').value);
  await api('/api/action?type=tts&voice=' + v + '&rate=' + rt, { method: 'POST' });
  refresh();
}
async function renderStill() {
  const f = document.getElementById('frameNum').value || 0;
  await api('/api/action?type=still&frame=' + encodeURIComponent(f), { method: 'POST' });
  refresh();
}
async function uploadFile() {
  const f = document.getElementById('fileInput').files[0];
  if (!f) return alert('Выбери файл');
  const r = await api('/api/upload?name=' + encodeURIComponent(f.name), { method: 'POST', body: f });
  alert(await r.text());
  refresh();
}
async function act(type) {
  await api('/api/action?type=' + encodeURIComponent(type), { method: 'POST' });
  refresh();
}
async function delItem(btn) {
  if (!confirm('Удалить ' + btn.dataset.name + '?')) return;
  await api('/api/delete?dir=' + encodeURIComponent(btn.dataset.dir) + '&name=' + encodeURIComponent(btn.dataset.name), { method: 'POST' });
  refresh();
}
async function copyLogs() {
  await navigator.clipboard.writeText(document.getElementById('logs').textContent);
  alert('Лог скопирован');
}
async function refresh() {
  const s = await (await api('/api/status')).json();
  if (!scriptLoaded && s.script !== undefined) {
    document.getElementById('scriptBox').value = s.script;
    scriptLoaded = true;
  }
  document.getElementById('disk').textContent = s.disk;
  const badge = document.getElementById('badge');
  badge.textContent = s.running ? 'Работает: ' + s.jobLabel : 'Свободен';
  badge.className = s.running ? 'pill busy' : 'pill';
  document.getElementById('stopBtn').style.display = s.running ? 'inline-block' : 'none';
  document.getElementById('logs').textContent = s.logs.join(String.fromCharCode(10));

  const outBox = document.getElementById('outFiles');
  outBox.innerHTML = s.outFiles.length ? '' : 'Пока пусто';
  s.outFiles.forEach((f) => {
    const div = document.createElement('div');
    div.className = 'item';
    const u = '/media/' + encodeURIComponent(f.name);
    let p = '';
    if (f.name.endsWith('.mp4')) p = '<video controls playsinline preload="metadata" src="' + u + '"></video>';
    else if (f.name.endsWith('.png') || f.name.endsWith('.jpg')) p = '<img class="still" src="' + u + '" />';
    div.innerHTML = '<b>' + f.name + '</b> <span class="pill">' + f.mb + ' MB</span>' + p +
      '<div class="row"><a class="btn blue" download="' + f.name + '" href="' + u + '">⬇️ Скачать</a>' +
      '<button class="btn red" data-dir="out" data-name="' + f.name + '" onclick="delItem(this)">🗑️</button></div>';
    outBox.appendChild(div);
  });

  const pubBox = document.getElementById('pubFiles');
  pubBox.innerHTML = s.pubFiles.length ? '' : 'Пусто';
  s.pubFiles.forEach((f) => {
    const div = document.createElement('div');
    div.className = 'item';
    div.innerHTML = '<div class="row" style="align-items:center"><div><b>' + f.name + '</b> <span class="pill">' + f.mb + ' MB</span></div>' +
      '<button class="btn red" style="max-width:60px;padding:8px" data-dir="pub" data-name="' + f.name + '" onclick="delItem(this)">🗑️</button></div>';
    pubBox.appendChild(div);
  });
}
refresh();
setInterval(refresh, 2500);
</script>
</body>
</html>`;

function readFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((n) => !n.startsWith('.') && fs.statSync(path.join(dir, n)).isFile())
    .map((n) => ({ name: n, mb: (fs.statSync(path.join(dir, n)).size / 1048576).toFixed(2) }));
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && u.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(HTML);
  }

  if (req.method === 'GET' && u.pathname === '/api/status') {
    const sp = path.join(PUB_DIR, 'script.txt');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      running: Boolean(activeJob),
      jobLabel: activeJob ? activeJob.label : '',
      disk: getDiskFree(),
      logs,
      script: fs.existsSync(sp) ? fs.readFileSync(sp, 'utf8') : '',
      outFiles: readFiles(OUT_DIR),
      pubFiles: readFiles(PUB_DIR),
    }));
  }

  if (req.method === 'POST' && u.pathname === '/api/key') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      fs.writeFileSync(KEY_FILE, body.trim(), 'utf8');
      pushLog('🔑 API ключ сохранён');
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }

  if (req.method === 'POST' && u.pathname === '/api/chat') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const { prompt, model, cont } = JSON.parse(body || '{}');
      fs.writeFileSync('/tmp/oc_prompt.txt', prompt || '', 'utf8');
      const mFlag = model ? `--model "${model.replace(/[^a-zA-Z0-9_./:-]/g, '')}"` : '';
      const cFlag = cont ? '-c' : '';
      runCmd('DeepSeek / OpenCode', `PROMPT=$(cat /tmp/oc_prompt.txt); opencode run --auto ${cFlag} ${mFlag} "$PROMPT"`);
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }

  if (req.method === 'POST' && u.pathname === '/api/script') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      fs.mkdirSync(PUB_DIR, { recursive: true });
      fs.writeFileSync(path.join(PUB_DIR, 'script.txt'), body, 'utf8');
      pushLog('💾 Сохранён studio/public/script.txt');
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }

  if (req.method === 'POST' && u.pathname === '/api/upload') {
    fs.mkdirSync(PUB_DIR, { recursive: true });
    const name = path.basename(u.searchParams.get('name') || 'upload.bin');
    req.pipe(fs.createWriteStream(path.join(PUB_DIR, name))).on('finish', () => {
      pushLog(`📁 Загружен: studio/public/${name}`);
      res.writeHead(200);
      res.end('Загружено: ' + name);
    });
    return;
  }

  if (req.method === 'POST' && u.pathname === '/api/delete') {
    const dir = u.searchParams.get('dir') === 'pub' ? PUB_DIR : OUT_DIR;
    const target = path.join(dir, path.basename(u.searchParams.get('name') || ''));
    if (fs.existsSync(target)) fs.unlinkSync(target);
    res.writeHead(200);
    return res.end('ok');
  }

  if (req.method === 'POST' && u.pathname === '/api/action') {
    const t = u.searchParams.get('type');
    writeSetupFiles();
    if (t === 'stop' && activeJob) {
      activeJob.proc.kill('SIGKILL');
      activeJob = null;
      pushLog('🛑 Остановлено');
    } else if (t === 'install') {
      runCmd('Установка движка видео', 'bash /tmp/install_studio.sh');
    } else if (t === 'models') {
      runCmd('Список моделей', 'opencode models');
    } else if (t === 'npm_i') {
      runCmd('npm install', 'cd studio && npm install');
    } else if (t === 'tsc') {
      runCmd('Проверка TypeScript', 'cd studio && npx tsc --noEmit');
    } else if (t === 'tts') {
      const voice = (u.searchParams.get('voice') || 'en-US-AndrewNeural').replace(/[^a-zA-Z0-9_-]/g, '');
      const rate = (u.searchParams.get('rate') || '+5%').replace(/[^0-9%+-]/g, '');
      runCmd('Озвучка Edge-TTS', `.venv/bin/python /tmp/tts.py studio/public/script.txt "${voice}" "${rate}" studio/public/voice.mp3`);
    } else if (t === 'whisper') {
      runCmd('Тайминги Whisper', 'AUDIO=$(ls studio/public/voice.* 2>/dev/null | head -n 1); test -n "$AUDIO" && .venv/bin/python /tmp/whisper_sync.py "$AUDIO" studio/public/words.json');
    } else if (t === 'still') {
      const f = parseInt(u.searchParams.get('frame') || '0', 10) || 0;
      runCmd(`Превью #${f}`, `cd studio && npx remotion still LongForm ../out/still_${f}.png --frame=${f} --gl=angle --angle=swiftshader`);
    } else if (t === 'test') {
      runCmd('Тест 15 сек', 'cd studio && npx tsc --noEmit && npx remotion render LongForm ../out/test.mp4 --frames=0-450 --gl=angle --angle=swiftshader --crf=20');
    } else if (t === 'short') {
      runCmd('Рендер Shorts', 'cd studio && npx tsc --noEmit && npx remotion render ShortClip ../out/short.mp4 --gl=angle --angle=swiftshader --crf=18');
    } else if (t === 'long') {
      runCmd('Рендер 10 мин'
