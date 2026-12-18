from flask import Flask, jsonify, request, send_from_directory
import sqlite3, json, os, threading, secrets, time, shutil, socket, math
from contextlib import closing
from datetime import datetime
from werkzeug.security import generate_password_hash, check_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, 'logistics.db')
INDEX_FILE = 'index(1).html'
PORT = 5000
app = Flask(__name__, static_folder=None)
app.config['MAX_CONTENT_LENGTH'] = 10 * 1024 * 1024  # 10 MB por pedido
DB_LOCK = threading.RLock()

HASH_METHOD = 'pbkdf2:sha256'
SESSION_COOKIE = 'lp_session'
SESSION_IDLE_SECONDS = 12 * 3600
LOGIN_MAX_FAILS = 8          # intentos fallidos permitidos...
LOGIN_WINDOW_SECONDS = 600   # ...dentro de esta ventana, por PC
LOGIN_BLOCK_SECONDS = 300    # bloqueo temporal

ROLES = ('admin', 'operator', 'spectator')

def default_state():
    return {
        'depot': {'name':'Base','address':'','lat':-34.6037,'lng':-58.3816},
        'clients': [],
        'users': [],
        'routes': {},
        'choferes': [],
        'acompanantes': []
    }

RESOURCE_KEYS = {'depot', 'clients', 'users', 'routes', 'choferes', 'acompanantes'}
# Quién puede escribir cada recurso. 'users' NO se escribe por este camino: tiene endpoints propios (solo admin).
WRITE_ROLES = {
    'depot': {'admin', 'operator'},
    'clients': {'admin', 'operator'},
    'routes': {'admin', 'operator'},
    'choferes': {'admin', 'operator'},
    'acompanantes': {'admin', 'operator'},
}

# ---------------------------------------------------------------- base de datos
def db():
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL')
    conn.execute('PRAGMA busy_timeout=30000')
    return conn

def now_iso():
    return datetime.now().isoformat(timespec='seconds')

def init_db():
    with DB_LOCK, closing(db()) as conn:
        conn.execute('CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)')
        cols = [r['name'] for r in conn.execute('PRAGMA table_info(app_state)')]
        if 'version' not in cols:
            conn.execute('ALTER TABLE app_state ADD COLUMN version INTEGER NOT NULL DEFAULT 1')
        # Solo se crean los recursos que faltan. Nunca se pisa una base existente.
        existing = {r['key'] for r in conn.execute('SELECT key FROM app_state')}
        missing = RESOURCE_KEYS - existing
        if missing:
            defaults = default_state()
            for key in missing:
                conn.execute('INSERT OR IGNORE INTO app_state(key,value,updated_at,version) VALUES(?,?,?,1)',
                             (key, json.dumps(defaults[key], ensure_ascii=False), now_iso()))
        conn.commit()
    migrate_users()

def migrate_users():
    """Convierte claves en texto plano de versiones anteriores a hashes. Hace backup antes."""
    with DB_LOCK:
        users = read_resource('users') or []
        changed = False
        for u in users:
            if 'password' in u:
                plain = u.pop('password')
                if not u.get('pw_hash'):
                    u['pw_hash'] = generate_password_hash(str(plain), method=HASH_METHOD)
                changed = True
            elif not u.get('pw_hash'):
                u['pw_hash'] = generate_password_hash(secrets.token_urlsafe(24), method=HASH_METHOD)
                changed = True
        if changed:
            backup = DB_PATH + '.antes-de-hashear-' + datetime.now().strftime('%Y%m%d-%H%M%S')
            try:
                with closing(db()) as c:
                    c.execute('PRAGMA wal_checkpoint(TRUNCATE)')
                shutil.copy2(DB_PATH, backup)
                print(f' Backup previo a la migración de claves: {os.path.basename(backup)}')
            except Exception as e:
                print(' Aviso: no se pudo crear el backup previo:', e)
            write_resource('users', users, bump=True)
            print(' Claves de usuarios convertidas a formato seguro (hash).')

def read_resource(key):
    with DB_LOCK, closing(db()) as conn:
        row = conn.execute('SELECT value FROM app_state WHERE key=?', (key,)).fetchone()
    return json.loads(row['value']) if row else None

def write_resource(key, value, bump=True):
    with DB_LOCK, closing(db()) as conn:
        conn.execute('INSERT INTO app_state(key,value,updated_at,version) VALUES(?,?,?,1) '
                     'ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at, version=app_state.version+1',
                     (key, json.dumps(value, ensure_ascii=False), now_iso()))
        conn.commit()

class Conflict(Exception):
    pass

def save_resource(key, value, base_version=None, *, vehicle_admin=False):
    """Guarda un recurso. Si base_version no coincide, otro usuario guardó antes: se rechaza (evita pisar cambios ajenos)."""
    if key not in RESOURCE_KEYS: raise ValueError('Recurso no válido')
    with DB_LOCK, closing(db()) as conn:
        row = conn.execute('SELECT version,value FROM app_state WHERE key=?', (key,)).fetchone()
        current = row['version'] if row else 0
        if base_version is not None and int(base_version) != current:
            raise Conflict()
        if key == 'routes':
            stored = json.loads(row['value']) if row else {}
            vehicles = stored.get('__vehicles', [])
            if not vehicle_admin:
                if '__vehicles' in value and value['__vehicles'] != [vehicle_summary(v) for v in vehicles]:
                    raise PermissionError()
                value['__vehicles'] = vehicles
            elif '__vehicles' not in value:
                value['__vehicles'] = vehicles
            elif any(v.get('_summaryOnly') for v in value['__vehicles']):
                raise Conflict()
        conn.execute('INSERT INTO app_state(key,value,updated_at,version) VALUES(?,?,?,?) '
                     'ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at, version=excluded.version',
                     (key, json.dumps(value, ensure_ascii=False), now_iso(), current + 1))
        conn.commit()
    return current + 1

def get_versions():
    with DB_LOCK, closing(db()) as conn:
        return {r['key']: r['version'] for r in conn.execute('SELECT key,version FROM app_state')}

def public_user(u):
    return {'id': u.get('id'), 'username': u.get('username'), 'role': u.get('role')}

def vehicle_summary(vehicle):
    summary = {key: vehicle.get(key, '') for key in ('id', 'plate', 'brand', 'model')}
    summary['_summaryOnly'] = True
    for key in ('vtv', 'insurance'):
        control = vehicle.get(key) or {}
        summary[key] = {'expires': control.get('expires'), 'done': bool(control.get('done'))}
    dates = [entry.get('date') for entry in vehicle.get('serviceHistory') or [] if isinstance(entry, dict)]
    dates.append((vehicle.get('oil') or {}).get('performed'))
    summary['oil'] = {'performed': max((date for date in dates if isinstance(date, str)), default='')}
    return summary

def get_public_state(user):
    with DB_LOCK, closing(db()) as conn:
        rows = conn.execute('SELECT key,value,version FROM app_state').fetchall()
    state = {r['key']: json.loads(r['value']) for r in rows if r['key'] in RESOURCE_KEYS}
    versions = {r['key']: r['version'] for r in rows if r['key'] in RESOURCE_KEYS}
    # Las claves/hashes NUNCA salen del servidor. Solo el admin ve la lista de usuarios (sin claves).
    users = state.get('users') or []
    state['users'] = [public_user(u) for u in users] if user['role'] == 'admin' else []
    if user['role'] != 'admin' and '__vehicles' in state.get('routes', {}):
        state['routes']['__vehicles'] = [vehicle_summary(v) for v in state['routes']['__vehicles']]
    state['versions'] = versions
    state['me'] = public_user(user)
    state['initialized'] = all(k in state for k in RESOURCE_KEYS)
    return state

# ---------------------------------------------------------------- validación
def _is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)

def validate_resource(key, data):
    if key == 'depot':
        if not isinstance(data, dict): return 'Depósito inválido'
        if not _is_num(data.get('lat')) or not _is_num(data.get('lng')): return 'Coordenadas inválidas'
        if not -90 <= data['lat'] <= 90 or not -180 <= data['lng'] <= 180: return 'Coordenadas fuera de rango'
        if not isinstance(data.get('name', ''), str) or not isinstance(data.get('address', ''), str): return 'Depósito inválido'
    elif key == 'clients':
        if not isinstance(data, list) or len(data) > 50000: return 'Lista de clientes inválida'
        for c in data:
            if not isinstance(c, dict) or not isinstance(c.get('id'), str): return 'Cliente inválido'
    elif key == 'routes':
        if not isinstance(data, dict): return 'Rutas inválidas'
        for k, v in data.items():
            if not isinstance(k, str): return 'Rutas inválidas'
            if k == '__factoryPickups':
                if not isinstance(v, dict): return 'Retiros inválidos'
            elif not isinstance(v, list) or any(not isinstance(t, dict) for t in v):
                return 'Rutas inválidas'
    elif key in ('choferes', 'acompanantes'):
        if not isinstance(data, list) or len(data) > 1000 or any(not isinstance(x, str) or len(x) > 200 for x in data):
            return 'Lista inválida'
    else:
        return 'Recurso no válido'
    return None

# ---------------------------------------------------------------- sesiones
SESSIONS = {}  # token -> {'uid':..., 'last':...}
SESSIONS_LOCK = threading.Lock()
LOGIN_FAILS = {}  # ip -> [timestamps]
LOGIN_BLOCKED = {}  # ip -> until

def create_session(uid):
    token = secrets.token_urlsafe(32)
    now = time.time()
    with SESSIONS_LOCK:
        for t in [t for t, s in SESSIONS.items() if now - s['last'] > SESSION_IDLE_SECONDS]:
            SESSIONS.pop(t, None)
        SESSIONS[token] = {'uid': uid, 'last': now}
    return token

def revoke_sessions(uid, keep=None):
    with SESSIONS_LOCK:
        for t in [t for t, s in SESSIONS.items() if s['uid'] == uid and t != keep]:
            SESSIONS.pop(t, None)

def current_user():
    token = request.cookies.get(SESSION_COOKIE)
    if not token: return None
    now = time.time()
    with SESSIONS_LOCK:
        s = SESSIONS.get(token)
        if not s or now - s['last'] > SESSION_IDLE_SECONDS:
            SESSIONS.pop(token, None)
            return None
        s['last'] = now
        uid = s['uid']
    # El usuario y su rol se consultan en cada pedido: si lo borran o le cambian el rol, se aplica al instante.
    for u in read_resource('users') or []:
        if u.get('id') == uid: return u
    return None

def auth_error():
    return jsonify(error='Sesión no iniciada o vencida. Iniciá sesión nuevamente.'), 401

def client_ip():
    return request.remote_addr or '?'

def login_blocked(ip):
    now = time.time()
    until = LOGIN_BLOCKED.get(ip, 0)
    if until > now: return int(until - now) + 1
    return 0

def register_login_fail(ip):
    now = time.time()
    fails = [t for t in LOGIN_FAILS.get(ip, []) if now - t < LOGIN_WINDOW_SECONDS] + [now]
    LOGIN_FAILS[ip] = fails
    if len(fails) >= LOGIN_MAX_FAILS:
        LOGIN_BLOCKED[ip] = now + LOGIN_BLOCK_SECONDS
        LOGIN_FAILS[ip] = []

DUMMY_HASH = generate_password_hash('x', method=HASH_METHOD)

@app.before_request
def same_origin_check():
    # Defensa extra contra CSRF: un pedido que modifica datos debe venir de esta misma página.
    if request.method in ('POST', 'PUT', 'DELETE', 'PATCH'):
        origin = request.headers.get('Origin')
        if origin:
            host = origin.split('://', 1)[-1].rstrip('/')
            if host != request.host:
                return jsonify(error='Origen no permitido.'), 403

@app.after_request
def headers(resp):
    resp.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    resp.headers['Pragma'] = 'no-cache'
    resp.headers['X-Content-Type-Options'] = 'nosniff'
    resp.headers['X-Frame-Options'] = 'DENY'
    resp.headers['Referrer-Policy'] = 'same-origin'
    return resp

@app.errorhandler(413)
def too_large(_e):
    return jsonify(error='El pedido es demasiado grande.'), 413

@app.errorhandler(404)
def not_found(_e):
    return jsonify(error='No encontrado'), 404

@app.errorhandler(405)
def not_allowed(_e):
    return jsonify(error='Método no permitido'), 405

@app.errorhandler(500)
def server_error(_e):
    return jsonify(error='Error interno del servidor.'), 500

# ---------------------------------------------------------------- API
@app.get('/api/health')
def health():
    return jsonify(ok=True, server='central')

@app.post('/api/login')
def api_login():
    ip = client_ip()
    wait = login_blocked(ip)
    if wait:
        return jsonify(error=f'Demasiados intentos fallidos. Esperá {wait} segundos.'), 429
    body = request.get_json(silent=True) or {}
    username = str(body.get('username', '')).strip().lower()
    password = str(body.get('password', ''))
    users = read_resource('users') or []
    found = next((u for u in users if str(u.get('username', '')).strip().lower() == username), None)
    ok = check_password_hash(found['pw_hash'] if found else DUMMY_HASH, password)
    if not (found and ok):
        register_login_fail(ip)
        return jsonify(error='Usuario o contraseña incorrectos.'), 401
    LOGIN_FAILS.pop(ip, None)
    token = create_session(found['id'])
    resp = jsonify(user=public_user(found))
    resp.set_cookie(SESSION_COOKIE, token, httponly=True, samesite='Lax', path='/')
    return resp

@app.post('/api/logout')
def api_logout():
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with SESSIONS_LOCK: SESSIONS.pop(token, None)
    resp = jsonify(ok=True)
    resp.delete_cookie(SESSION_COOKIE, path='/')
    return resp

@app.get('/api/me')
def api_me():
    user = current_user()
    if not user: return auth_error()
    return jsonify(user=public_user(user))

@app.get('/api/state')
def api_state():
    user = current_user()
    if not user: return auth_error()
    return jsonify(get_public_state(user))

@app.put('/api/state/<key>')
def api_save(key):
    user = current_user()
    if not user: return auth_error()
    if key not in RESOURCE_KEYS or key not in WRITE_ROLES:
        return jsonify(error='Recurso no válido'), 400
    if user.get('role') not in WRITE_ROLES[key]:
        return jsonify(error='No tiene permiso para realizar esta acción.'), 403
    body = request.get_json(silent=True) or {}
    if 'data' not in body: return jsonify(error='Falta el campo data'), 400
    data = body['data']
    err = validate_resource(key, data)
    if err: return jsonify(error=err), 400
    # Un operador no puede vaciar toda la base de clientes (solo el admin).
    if key == 'clients' and user.get('role') != 'admin' and len(data) == 0:
        current = read_resource('clients') or []
        if len(current) > 1:
            return jsonify(error='No tiene permiso para realizar esta acción.'), 403
    try:
        version = save_resource(key, data, body.get('baseVersion'), vehicle_admin=user.get('role') == 'admin')
    except PermissionError:
        return jsonify(error='Solo un administrador puede modificar las fichas de vehículos.'), 403
    except Conflict:
        return jsonify(error='Otro usuario modificó estos datos al mismo tiempo. Se cargó la versión más reciente: repetí tu cambio.', conflict=True), 409
    except (TypeError, ValueError):
        return jsonify(error='Datos inválidos'), 400
    return jsonify(ok=True, version=version, versions=get_versions())

# ---- gestión de usuarios (solo admin)
def require_admin():
    user = current_user()
    if not user: return None, auth_error()
    if user.get('role') != 'admin':
        return None, (jsonify(error='No tiene permiso para realizar esta acción.'), 403)
    return user, None

def clean_password(value):
    pw = str(value or '').strip()
    return pw if len(pw) >= 4 and len(pw) <= 200 else None

@app.post('/api/users')
def api_user_create():
    admin, err = require_admin()
    if err: return err
    body = request.get_json(silent=True) or {}
    username = str(body.get('username', '')).strip()
    role = body.get('role')
    password = clean_password(body.get('password'))
    if not username or len(username) > 50: return jsonify(error='Nombre de usuario inválido.'), 400
    if role not in ROLES: return jsonify(error='Rol inválido.'), 400
    if not password: return jsonify(error='La clave debe tener al menos 4 caracteres.'), 400
    with DB_LOCK:
        users = read_resource('users') or []
        if any(str(u.get('username', '')).lower() == username.lower() for u in users):
            return jsonify(error='El nombre de usuario ya existe.'), 409
        new = {'id': 'u_' + secrets.token_hex(8), 'username': username, 'role': role,
               'pw_hash': generate_password_hash(password, method=HASH_METHOD)}
        users.append(new)
        write_resource('users', users)
    return jsonify(user=public_user(new))

@app.put('/api/users/<uid>')
def api_user_update(uid):
    admin, err = require_admin()
    if err: return err
    body = request.get_json(silent=True) or {}
    with DB_LOCK:
        users = read_resource('users') or []
        target = next((u for u in users if u.get('id') == uid), None)
        if not target: return jsonify(error='Usuario no encontrado.'), 404
        if 'role' in body:
            if body['role'] not in ROLES: return jsonify(error='Rol inválido.'), 400
            if target.get('id') == 'u_root' and body['role'] != target.get('role'):
                return jsonify(error='Este usuario está protegido.'), 403
            target['role'] = body['role']
        if 'password' in body:
            pw = clean_password(body['password'])
            if not pw: return jsonify(error='La clave debe tener al menos 4 caracteres.'), 400
            target['pw_hash'] = generate_password_hash(pw, method=HASH_METHOD)
            revoke_sessions(uid, keep=request.cookies.get(SESSION_COOKIE) if uid == admin.get('id') else None)
        write_resource('users', users)
    return jsonify(user=public_user(target))

@app.delete('/api/users/<uid>')
def api_user_delete(uid):
    admin, err = require_admin()
    if err: return err
    with DB_LOCK:
        users = read_resource('users') or []
        target = next((u for u in users if u.get('id') == uid), None)
        if not target: return jsonify(error='Usuario no encontrado.'), 404
        if target.get('id') == 'u_root':
            return jsonify(error='Este usuario está protegido.'), 403
        users = [u for u in users if u.get('id') != uid]
        if not any(u.get('role') == 'admin' for u in users):
            return jsonify(error='Debe quedar al menos un administrador.'), 400
        write_resource('users', users)
    revoke_sessions(uid)
    return jsonify(ok=True)

@app.post('/api/me/password')
def api_my_password():
    user = current_user()
    if not user: return auth_error()
    body = request.get_json(silent=True) or {}
    pw = clean_password(body.get('password'))
    if not pw: return jsonify(error='La clave debe tener al menos 4 caracteres.'), 400
    with DB_LOCK:
        users = read_resource('users') or []
        target = next((u for u in users if u.get('id') == user.get('id')), None)
        if not target: return auth_error()
        target['pw_hash'] = generate_password_hash(pw, method=HASH_METHOD)
        write_resource('users', users)
    revoke_sessions(user['id'], keep=request.cookies.get(SESSION_COOKIE))
    return jsonify(ok=True)

# ---------------------------------------------------------------- página
# Solo se sirve la página principal. Nada más de esta carpeta (base de datos, server.py, etc.) es accesible por red.
@app.get('/')
def index():
    return send_from_directory(BASE_DIR, INDEX_FILE)

def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('10.255.255.255', 1))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return '127.0.0.1'

def create_first_admin():
    """Alta local explícita, disponible únicamente mientras no haya usuarios."""
    from getpass import getpass
    if read_resource('users') != []:
        raise SystemExit('Ya hay usuarios en esta base.')
    username = input('Nombre del primer administrador: ').strip()
    if not username or len(username) > 50:
        raise SystemExit('Ingresá un nombre de entre 1 y 50 caracteres.')
    password = clean_password(getpass('Contraseña: '))
    if not password or password != getpass('Repetí la contraseña: ').strip():
        raise SystemExit('Las contraseñas deben coincidir y tener entre 4 y 200 caracteres.')
    account = {'id': 'u_root', 'username': username, 'role': 'admin',
               'pw_hash': generate_password_hash(password, method=HASH_METHOD)}
    with closing(db()) as conn:
        conn.execute('BEGIN IMMEDIATE')
        row = conn.execute("SELECT value FROM app_state WHERE key='users'").fetchone()
        if not row or json.loads(row['value']) != []:
            raise SystemExit('Ya hay usuarios en esta base.')
        conn.execute("UPDATE app_state SET value=?,updated_at=?,version=version+1 WHERE key='users'",
                     (json.dumps([account]), now_iso()))
        conn.commit()
    print('Administrador creado.')

if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description='Servidor de Rumbo')
    parser.add_argument('--crear-admin', action='store_true', help='Crear el primer administrador y salir')
    args = parser.parse_args()
    init_db()
    if args.crear_admin:
        create_first_admin()
        raise SystemExit(0)
    if not read_resource('users'):
        print('Base sin usuarios. Para habilitar el acceso, ejecutá python server.py --crear-admin.')
    print('==============================================')
    print(' Rumbo - SERVIDOR CENTRAL')
    print(f' Base de datos: {DB_PATH}')
    print(f' Acceso local: http://127.0.0.1:{PORT}')
    print(f' Acceso LAN:   http://{lan_ip()}:{PORT}')
    print(' NO ejecutar este servidor en las PCs cliente.')
    print('==============================================')
    app.run(host='0.0.0.0', port=PORT, threaded=True)
