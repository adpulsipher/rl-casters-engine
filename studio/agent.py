"""RL Career Casters studio agent (2.6): runs on the rented GPU and does the whole studio session
for "Make a voice pack" in RL Career Casters Settings, with nobody at the pod.

The casters start the pod with this as its start command, then talk to it over the pod's web
address (https://<pod id>-8080.proxy.runpod.net). Every request needs the secret code the casters
made for this pod (STUDIO_TOKEN): nothing else can upload, start or download.

  PUT  /files/<name>      a file for the studio: clips/hype.wav, settings.json, players.txt ...
  POST /start             {"addon": false}: set up the GPU, record every line, build the pack
  GET  /status            where it's up to (phase, lines done of total, the last log lines)
  GET  /result?at=N&n=M   the pack zip, a piece at a time (the web proxy cuts a request at 100 s)
  POST /next              2.6.2, a batch: the pack came down, get ready for the next one on the
                          same GPU (the setup and the voice server are kept, so it starts recording
                          straight away)
  POST /done              the casters have the pack: the pod deletes itself

A safety net, for a PC that went to sleep or lost its connection: the pod deletes itself (with
the key RunPod gives every pod for itself) when the casters haven't checked in for 45 minutes,
an hour after the pack is ready if it's never fetched, or after MAX_HOURS whatever happens.

Standard library only: it runs before setup.sh has installed anything.
"""
import json, os, re, shutil, subprocess, sys, threading, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

HERE = os.path.dirname(os.path.abspath(__file__))
TOKEN = os.environ.get('STUDIO_TOKEN', '')
PORT = int(os.environ.get('STUDIO_PORT', '8080'))
MAX_HOURS = float(os.environ.get('STUDIO_MAX_HOURS', '6'))
FAKE = os.environ.get('STUDIO_FAKE') == '1'          # tests: a fake voice, no GPU, no setup
QUIET_MIN = float(os.environ.get('STUDIO_QUIET_MIN', '45'))
LOG = os.path.join(HERE, 'agent.log')
ALLOWED = re.compile(r'^(clips/(hype|lively|calm)\.(wav|mp3|m4a|flac|ogg)|settings\.json|players\.txt|teams\.txt|already_in\.json)$')

state = {'phase': 'waiting', 'message': 'Waiting for the clips.', 'done': 0, 'total': 0,
         'result': None, 'error': None, 'started': time.time(), 'ready_at': None}
lock = threading.Lock()
last_seen = time.time()
proc = None
set_up = False                                       # a batch's later packs skip the GPU check and setup


def log(msg):
    line = time.strftime('%H:%M:%S ') + msg
    print(line, flush=True)
    with open(LOG, 'a', encoding='utf-8') as f:
        f.write(line + '\n')


def tail(n=12):
    try:
        with open(LOG, encoding='utf-8', errors='replace') as f:
            return [l.rstrip() for l in f.readlines()[-n:]]
    except OSError:
        return []


def set_phase(phase, message, **kw):
    with lock:
        state.update(phase=phase, message=message, **kw)
    log(f'[{phase}] {message}')


def run(cmd, env=None):
    """a step of the job, its output into the log; the line counts come from the studio's own lines"""
    global proc
    log('$ ' + ' '.join(cmd))
    # (the environment's own programs first, vllm among them: the studio starts `vllm serve`)
    venv_bin = os.path.dirname(python())
    path = venv_bin + os.pathsep + os.environ.get('PATH', '')
    proc = subprocess.Popen(cmd, cwd=HERE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            env={**os.environ, 'PATH': path, 'VIRTUAL_ENV': os.path.dirname(venv_bin), **(env or {})}, bufsize=1)
    tail = []  # what it said last, for the casters when it stops (not the progress lines)
    for line in proc.stdout:
        line = line.rstrip()
        if line.strip() and not re.search(r'\d+/\d+ recorded', line):
            tail = (tail + [line.strip()])[-6:]
        with open(LOG, 'a', encoding='utf-8') as f:
            f.write(line + '\n')
        # "12280 lines in the pack, 40 already recorded, 12240 to go." then "  500/12240 recorded | ..."
        m = re.search(r'(\d+) lines in the pack, (\d+) already recorded', line)
        if m:
            with lock:
                state['total'] = int(m.group(1)); state['done'] = state['base'] = int(m.group(2))
        m = re.search(r'(\d+)/(\d+) recorded', line)
        if m:
            with lock:
                state['done'] = state.get('base', 0) + int(m.group(1))
    code = proc.wait()
    proc = None
    if code != 0:
        said = ' | '.join([l for l in tail if not l.startswith('$')][-2:])[-400:]
        raise RuntimeError(f'The studio stopped: {said}' if said else f'{os.path.basename(cmd[-1]) if len(cmd) > 1 else cmd[0]} stopped (code {code})')


def python():
    v = '/workspace/venv/bin/python'
    return v if os.path.exists(v) and not FAKE else sys.executable


class BadGpu(RuntimeError):
    pass


def gpu_check():
    """2.6: a GPU that can't be used (busy, broken, held by something else) is found before the
    setup, so the casters can rent another one instead of failing hours later"""
    if FAKE:
        return
    try:
        r = subprocess.run(['nvidia-smi', '--query-gpu=name,memory.total,compute_mode', '--format=csv,noheader'], capture_output=True, text=True, timeout=60)
        log('GPU: ' + (r.stdout.strip() or r.stderr.strip()))
    except Exception as e:  # noqa: BLE001
        log(f'GPU: nvidia-smi failed ({e})')
    code = 'import torch,sys\nx=torch.ones(1024,1024,device="cuda");y=(x@x).sum().item();torch.cuda.synchronize();print("GPUOK",y)'
    err = ''
    for attempt in range(4):
        try:
            r = subprocess.run(['python3', '-c', code], capture_output=True, text=True, timeout=120)
            if 'GPUOK' in r.stdout:
                log('GPU check: OK')
                return
            err = (r.stderr.strip().splitlines() or ['no output'])[-1]
            if 'No module named' in err:
                log('GPU check: no torch here to check with, going on')
                return
        except Exception as e:  # noqa: BLE001
            err = str(e)
        log(f'GPU check failed ({err}), trying again')
        time.sleep(15)
    raise BadGpu(f'This GPU can\'t be used ({err[-160:]}).')


def transcribe_missing():
    """a clip with no words typed for it: write down what's said in it (faster-whisper)"""
    p = os.path.join(HERE, 'settings.json')
    with open(p, encoding='utf-8') as f:
        s = json.load(f)
    texts = s.get('clip_texts') or {}
    todo = [m for m in ('hype', 'lively', 'calm') if not str(texts.get(m) or '').strip()]
    if not todo or FAKE:
        for m in todo:
            texts[m] = 'Placeholder words for a test run.'
    else:
        set_phase('setup', 'Writing down what you say in your clips...')
        # (on the CPU: three short clips take under a minute, and faster-whisper on the GPU has
        # failed on some pods). The audio is read with ffmpeg, not faster-whisper's own reader:
        # that one needs a newer PyAV than vLLM installs ("unexpected keyword argument 'metadata_errors'")
        code = ('import json,sys,glob,subprocess,os\nimport numpy as np\nfrom faster_whisper import WhisperModel\n'
                'w=WhisperModel("medium.en",device="cpu",compute_type="int8",cpu_threads=max(2,min(16,os.cpu_count() or 4)))\nout={}\n'
                'for m in sys.argv[1:]:\n f=sorted(glob.glob("clips/"+m+".*"))[0]\n'
                ' raw=subprocess.run(["ffmpeg","-loglevel","error","-i",f,"-t","15.5","-f","f32le","-ac","1","-ar","16000","pipe:1"],capture_output=True,check=True).stdout\n'
                ' seg,_=w.transcribe(np.frombuffer(raw,dtype=np.float32).copy(),language="en",beam_size=5)\n'
                ' out[m]=" ".join(x.text.strip() for x in seg)\n'
                'print("TEXTS"+json.dumps(out))')
        r = subprocess.run([python(), '-c', code, *todo], cwd=HERE, capture_output=True, text=True)
        got = {}
        for line in r.stdout.splitlines():
            if line.startswith('TEXTS'):
                got = json.loads(line[5:])
        if not got:
            raise RuntimeError('Could not write down what you say in the clips: type it in Settings instead. ' + r.stderr[-300:])
        for m in todo:
            texts[m] = got.get(m, '')
            log(f'  {m}: {texts[m]}')
    s['clip_texts'] = texts
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(s, f, indent=2)


def job(addon):
    global set_up
    try:
        if set_up:
            set_phase('setup', 'Next pack: the GPU is already set up...')
        elif not FAKE:
            set_phase('setup', 'Checking the GPU...')
            gpu_check()
            try:
                with open(os.path.join(HERE, 'SETUP_ID')) as f:
                    ready = open('/opt/venv/.rlcc-setup').read().strip() == f.read().strip()
            except OSError:
                ready = False
            kept = os.path.isdir('/workspace/hf/hub') and any('drama' in d.lower() for d in os.listdir('/workspace/hf/hub'))
            set_phase('setup', 'Getting the voice model ready (about 5 minutes)...' if ready and kept
                      else 'Getting the voice model ready (downloading it, about 10 minutes)...' if ready
                      else 'Setting up the GPU (installing the voice model, about 20 minutes)...')
            run(['bash', os.path.join(HERE, 'setup.sh')])
        set_up = True
        transcribe_missing()
        set_phase('recording', 'Recording the lines...')
        args = [python(), os.path.join(HERE, 'studio_cloud.py'), 'record'] + (['--addon'] if addon else []) + (['--fake'] if FAKE else [])
        # (the voice server stays up after the pack, for a batch's next one: the pod's deletion stops it)
        run(args, env=dict(os.environ, STUDIO_KEEP_SERVER='1'))
        with open(os.path.join(HERE, 'settings.json'), encoding='utf-8') as f:
            out = json.load(f).get('output_dir') or '/workspace/studio-output'
        zips = sorted((os.path.join(out, z) for z in os.listdir(out) if z.endswith('.zip')), key=os.path.getmtime)
        if not zips:
            raise RuntimeError('The studio finished but made no pack (nothing new to record?).')
        z = zips[-1]
        set_phase('done', 'The voice pack is ready.', result={'name': os.path.basename(z), 'bytes': os.path.getsize(z), 'path': z}, ready_at=time.time())
    except BadGpu as e:
        set_phase('error', str(e), error=str(e), code='bad-gpu', ready_at=time.time())
    except Exception as e:  # noqa: BLE001 (everything goes back to the casters)
        set_phase('error', str(e), error=str(e), ready_at=time.time())


def delete_myself(why):
    """the safety net: the pod deletes itself, with the key RunPod gives each pod for itself"""
    log(f'Deleting this pod: {why}')
    pid, key = os.environ.get('RUNPOD_POD_ID'), os.environ.get('RUNPOD_API_KEY')
    if FAKE or not pid:
        log('(not on RunPod: nothing to delete)')
        os._exit(0)
    for attempt in range(5):
        try:
            if shutil.which('runpodctl'):
                if subprocess.run(['runpodctl', 'remove', 'pod', pid], capture_output=True).returncode == 0:
                    break
            req = urllib.request.Request(f'https://api.runpod.io/v2/pods/{pid}', method='DELETE', headers={'Authorization': f'Bearer {key}'})
            urllib.request.urlopen(req, timeout=30)
            break
        except Exception as e:  # noqa: BLE001
            log(f'  could not delete it yet ({e}), trying again')
            time.sleep(20)
    os._exit(0)


def watchdog():
    while True:
        time.sleep(30)
        now = time.time()
        with lock:
            phase, ready = state['phase'], state['ready_at']
        if now - state['started'] > MAX_HOURS * 3600:
            delete_myself(f'it has run for {MAX_HOURS:g} hours')
        if now - last_seen > QUIET_MIN * 60:
            delete_myself(f'the casters haven\'t checked in for {QUIET_MIN:g} minutes')
        if phase in ('done', 'error') and now - (ready or now) > 3600:
            delete_myself('the pack has waited an hour without being fetched')


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def reply(self, code, obj=None, data=None, ctype='application/json'):
        body = data if data is not None else json.dumps(obj or {}).encode()
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def ok(self):
        global last_seen
        if not TOKEN or self.headers.get('X-Studio-Token') != TOKEN:
            self.reply(403, {'error': 'wrong code'})
            return False
        last_seen = time.time()
        return True

    def body(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n > 200 * 1024 * 1024:
            raise ValueError('too big')
        return self.rfile.read(n)

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == '/ping':
            return self.reply(200, {'ok': True})
        if not self.ok():
            return
        if u.path == '/status':
            with lock:
                s = {k: v for k, v in state.items() if k != 'result'}
                s['result'] = {k: v for k, v in (state['result'] or {}).items() if k != 'path'} or None
            s['log'] = tail()
            return self.reply(200, s)
        if u.path == '/result':
            with lock:
                r = state['result']
            if not r:
                return self.reply(404, {'error': 'not ready'})
            q = parse_qs(u.query)
            at, n = int(q.get('at', ['0'])[0]), min(int(q.get('n', [str(16 << 20)])[0]), 64 << 20)
            with open(r['path'], 'rb') as f:
                f.seek(at)
                data = f.read(n)
            return self.reply(200, data=data, ctype='application/octet-stream')
        self.reply(404, {'error': 'no such thing'})

    def do_PUT(self):
        if not self.ok():
            return
        u = urlparse(self.path)
        name = u.path[len('/files/'):] if u.path.startswith('/files/') else ''
        if not ALLOWED.match(name):
            return self.reply(400, {'error': 'not a studio file: ' + name})
        if state['phase'] != 'waiting':
            return self.reply(409, {'error': 'already started'})
        data = self.body()
        path = os.path.join(HERE, *name.split('/'))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if name.startswith('clips/'):
            for old in os.listdir(os.path.dirname(path)):
                if old.split('.')[0] == name.split('/')[1].split('.')[0]:
                    os.remove(os.path.join(os.path.dirname(path), old))
        with open(path, 'wb') as f:
            f.write(data)
        log(f'got {name} ({len(data)} bytes)')
        self.reply(200, {'ok': True})

    def do_POST(self):
        if not self.ok():
            return
        u = urlparse(self.path)
        if u.path == '/start':
            opts = json.loads(self.body() or b'{}')
            with lock:
                if state['phase'] != 'waiting':
                    return self.reply(409, {'error': 'already started'})
                state['phase'] = 'setup'
            threading.Thread(target=job, args=(bool(opts.get('addon')),), daemon=True).start()
            return self.reply(200, {'ok': True})
        if u.path == '/next':
            self.body()  # (read, or it's left in the connection and spoils the next request)
            with lock:
                if state['phase'] not in ('done', 'error', 'waiting'):
                    return self.reply(409, {'error': 'still working'})
                old = (state['result'] or {}).get('path')
                state.update(phase='waiting', message='Waiting for the next pack.', done=0, total=0, result=None, error=None, ready_at=None)
                state.pop('code', None)
            # the last pack's files go, so nothing of it carries into the next one (not players.txt
            # and teams.txt: those are the studio's own lists)
            for name in ('settings.json', 'already_in.json'):
                try:
                    os.remove(os.path.join(HERE, name))
                except OSError:
                    pass
            shutil.rmtree(os.path.join(HERE, 'clips'), ignore_errors=True)
            if old:
                try:
                    os.remove(old)
                except OSError:
                    pass
            log('Ready for the next pack.')
            return self.reply(200, {'ok': True})
        if u.path == '/done':
            self.body()
            self.reply(200, {'ok': True})
            threading.Thread(target=lambda: (time.sleep(2), delete_myself('the casters have the pack')), daemon=True).start()
            return
        self.reply(404, {'error': 'no such thing'})


def main():
    if not TOKEN:
        sys.exit('STUDIO_TOKEN is not set')
    log(f'Studio agent on port {PORT}' + (' (fake voice)' if FAKE else ''))
    threading.Thread(target=watchdog, daemon=True).start()
    ThreadingHTTPServer(('0.0.0.0', PORT), Handler).serve_forever()


if __name__ == '__main__':
    main()
