import os, time
from datetime import datetime, timedelta, timezone
import jwt, bcrypt, psycopg
from fastapi import FastAPI, HTTPException, Header, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

DATABASE_URL = os.environ["DATABASE_URL"]
JWT_SECRET   = os.getenv("JWT_SECRET", "dev-secret-change-me")
ACCESS_TTL   = timedelta(minutes=30)
REFRESH_TTL  = timedelta(days=7)

class ApiError(Exception):
    def __init__(self, msg, status=400):
        self.msg, self.status = msg, status

app = FastAPI()

@app.exception_handler(ApiError)
async def api_error(request, exc):
    return JSONResponse(status_code=exc.status, content={"code": 1, "msg": exc.msg})

@app.middleware("http")
async def access_log(request: Request, call_next):
    t0 = time.time()
    resp = await call_next(request)
    print(f"[access] {request.method} {request.url.path} {resp.status_code} {int((time.time()-t0)*1000)}ms", flush=True)
    return resp

def conn():
    return psycopg.connect(DATABASE_URL)

with conn() as c, c.cursor() as cur:
    cur.execute("""CREATE TABLE IF NOT EXISTS users (
        id BIGSERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())""")
    cur.execute("""CREATE TABLE IF NOT EXISTS items (
        id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id),
        name TEXT NOT NULL, code TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW())""")

def token(uid, ttl, typ):
    now = datetime.now(timezone.utc)
    return jwt.encode({"sub": uid, "typ": typ, "iat": now, "exp": now + ttl}, JWT_SECRET, algorithm="HS256")

def verify(tok, typ):
    try:
        p = jwt.decode(tok, JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise ApiError("token 无效或已过期", 401)
    if p.get("typ") != typ:
        raise ApiError("token 类型错误", 401)
    return p["sub"]

def current_user(authorization: str | None = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise ApiError("未登录", 401)
    return verify(authorization.split(" ", 1)[1], "access")

def item_out(r):
    return {"id": str(r[0]), "user_id": str(r[1]), "name": r[2], "code": r[3],
            "created_at": r[4].isoformat(), "updated_at": r[5].isoformat()}

class AuthBody(BaseModel):
    username: str
    password: str

class RefreshBody(BaseModel):
    refreshToken: str

class ItemBody(BaseModel):
    name: str
    code: str

@app.get("/health")
def health():
    return {"ok": True}

@app.post("/api/alerts/webhook")
async def alert_webhook(request: Request):
    payload = await request.json()
    for alert in payload.get("alerts", []):
        status = alert.get("status")
        name = alert.get("labels", {}).get("alertname", "unknown")
        severity = alert.get("labels", {}).get("severity", "n/a")
        print(f"[ALERT] status={status} name={name} severity={severity} payload={alert}", flush=True)
    return {"ok": True}

@app.post("/api/auth/register")
def register(b: AuthBody):
    h = bcrypt.hashpw(b.password.encode(), bcrypt.gensalt()).decode()
    try:
        with conn() as c, c.cursor() as cur:
            cur.execute("INSERT INTO users(username,password_hash) VALUES(%s,%s)", (b.username, h))
    except psycopg.errors.UniqueViolation:
        return {"code": 1, "msg": "用户名已存在"}
    return {"code": 0, "data": {"username": b.username}}

@app.post("/api/auth/login")
def login(b: AuthBody):
    with conn() as c, c.cursor() as cur:
        cur.execute("SELECT id,password_hash FROM users WHERE username=%s", (b.username,))
        row = cur.fetchone()
    if not row or not bcrypt.checkpw(b.password.encode(), row[1].encode()):
        return {"code": 1, "msg": "用户名或密码错误"}
    uid = str(row[0])
    return {"code": 0, "data": {
        "id": uid, "username": b.username,
        "accessToken": token(uid, ACCESS_TTL, "access"),
        "refreshToken": token(uid, REFRESH_TTL, "refresh")}}

@app.post("/api/auth/refresh")
def refresh(b: RefreshBody):
    uid = verify(b.refreshToken, "refresh")
    return {"code": 0, "data": {"accessToken": token(uid, ACCESS_TTL, "access")}}

@app.get("/api/items")
def items(page: int = Query(1, ge=1), pageSize: int = Query(20, ge=1), q: str = "",
          uid: str = __import__("fastapi").Depends(current_user)):
    where, params = "user_id = %s", [uid]
    if q:
        where += " AND (name ILIKE %s OR code ILIKE %s)"
        params += [f"%{q}%", f"%{q}%"]
    with conn() as c, c.cursor() as cur:
        cur.execute(f"SELECT COUNT(*) FROM items WHERE {where}", params)
        total = cur.fetchone()[0]
        cur.execute(f"""SELECT id,user_id,name,code,created_at,updated_at FROM items
                        WHERE {where} ORDER BY id DESC LIMIT %s OFFSET %s""",
                    params + [pageSize, (page - 1) * pageSize])
        rows = cur.fetchall()
    return {"data": [item_out(r) for r in rows], "total": total, "page": page, "pageSize": pageSize}

@app.post("/api/items", status_code=201)
def create(b: ItemBody, uid: str = __import__("fastapi").Depends(current_user)):
    with conn() as c, c.cursor() as cur:
        cur.execute("""INSERT INTO items(user_id,name,code) VALUES(%s,%s,%s)
                       RETURNING id,user_id,name,code,created_at,updated_at""",
                    (uid, b.name, b.code))
        return item_out(cur.fetchone())

@app.put("/api/items/{item_id}")
def update(item_id: str, b: ItemBody, uid: str = __import__("fastapi").Depends(current_user)):
    with conn() as c, c.cursor() as cur:
        cur.execute("""UPDATE items SET name=%s,code=%s,updated_at=NOW()
                       WHERE id=%s AND user_id=%s
                       RETURNING id,user_id,name,code,created_at,updated_at""",
                    (b.name, b.code, item_id, uid))
        row = cur.fetchone()
    if not row:
        raise ApiError("记录不存在", 404)
    return item_out(row)

@app.delete("/api/items/{item_id}", status_code=204)
def delete(item_id: str, uid: str = __import__("fastapi").Depends(current_user)):
    with conn() as c, c.cursor() as cur:
        cur.execute("DELETE FROM items WHERE id=%s AND user_id=%s", (item_id, uid))
        if cur.rowcount == 0:
            raise ApiError("记录不存在", 404)
