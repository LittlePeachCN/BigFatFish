"""Windows x64 supervisor for a dedicated TSBot full installation."""
import ctypes as c
import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import threading
import time

ROOT = Path.cwd()
sys.path.insert(0, str(ROOT / 'scripts'))
from portable_launcher import build_portable_services

def say(message):
    print(message, flush=True)

def contain():
    # JOBOBJECT_EXTENDED_LIMIT_INFORMATION on x64. Non-inherited handle
    # stays open until this supervisor exits, including on a parent crash.
    k = c.WinDLL("kernel32", use_last_error=True)
    k.CreateJobObjectW.restype = c.c_void_p
    h = c.c_void_p(k.CreateJobObjectW(None, None))
    info = c.create_string_buffer(144)
    c.c_uint32.from_buffer(info, 16).value = 0x2000
    if not h or not k.SetInformationJobObject(h, 9, info, len(info)) or not k.AssignProcessToJobObject(h, c.c_void_p(-1)):
        raise OSError("job")

def ready(port):
    with socket.create_connection(('127.0.0.1', port), timeout=0.5):
        pass

def serve():
    contain()
    for d in ('logs', 'data', 'tmp', 'music'):
        (ROOT / d).mkdir(exist_ok=True)
    env = dict(os.environ, TSBOT_WEB_HOST='127.0.0.1', TSBOT_WEB_PORT='18080',
               TSBOT_INTERNAL_BACKEND_PORT='18009', TSBOT_NCM_API_PORT='13000',
               TSBOT_VOICE_GRPC_ADDR='127.0.0.1:50061', TSBOT_ENABLE_NCM_API='1',
               TSBOT_NETEASE_API_BASE='http://127.0.0.1:13000/', TSBOT_AUTO_AVOID_PORT_CONFLICT='0')
    specs, _ = build_portable_services(ROOT, env=env)
    ports = [18080, 18009, 13000, 50061]
    for port in ports:
        with socket.socket() as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            try:
                s.bind(('127.0.0.1', port))
            except OSError:
                say('端口 %d 被占用或不可用，请检查其他服务。' % port)
                return 1
    if {s.name for s in specs} != {'voice-service','backend','bot-manager','ncm-api'}:
        say('运行组件不完整，请检查完整包。')
        return 1
    done = threading.Event()
    def listen():
        try:
            os.read(sys.stdin.fileno(), 1)
        finally:
            done.set()
    threading.Thread(target=listen, daemon=True).start()
    tasks = {}
    try:
        say('正在启动本机服务…')
        def launch(spec):
            return subprocess.Popen(spec.cmd, env=spec.env, cwd=spec.cwd,
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                creationflags=subprocess.CREATE_NO_WINDOW)
        for spec in specs:
            if done.is_set():
                return 0
            tasks[spec.name] = launch(spec)
        restarts = []
        deadline = time.monotonic() + 90
        online = False
        while not done.wait(2 if online else 0.5):
            for name, task in tasks.items():
                if task.poll() is not None:
                    restarts = [t for t in restarts if time.monotonic()-t < 60]
                    if name == 'voice-service' and len(restarts) < 3:
                        restarts.append(time.monotonic())
                        if done.wait(len(restarts)):
                            return 0
                        specs, _ = build_portable_services(ROOT, env=env)
                        tasks[name] = launch(next(s for s in specs if s.name == name))
                        online = False
                        deadline = time.monotonic()+60
                        say('正在重新加载语音服务…')
                        continue
                    say('%s 已退出，代码 %d。请检查服务日志。' % (name, task.returncode))
                    return 1
            try:
                for port in ports:
                    ready(port)
                if not online:
                    conn = http.client.HTTPConnection('127.0.0.1',18009,timeout=2)
                    try:
                        conn.request('GET','/openapi.json')
                        response = conn.getresponse()
                        if response.status != 200 or '/external/queue' not in json.loads(response.read(2097152))['paths']:
                            raise ValueError()
                    finally:
                        conn.close()
                    say('本机服务已就绪 · 控制台 18080 · 接口 18009')
                    online = True
            except (OSError, ValueError, KeyError, http.client.HTTPException):
                if online:
                    online = False
                    deadline = time.monotonic()+30
                    say('服务连接中断，正在复查…')
                if time.monotonic() > deadline:
                    say('服务未就绪，已停止。请检查组件与端口。')
                    return 1
        return 0
    finally:
        for task in reversed(list(tasks.values())):
            if task.poll() is None:
                task.terminate()
        for task in tasks.values():
            task.wait(timeout=2)

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    try:
        sys.exit(serve())
    except Exception as error:
        say('启动或停止失败 · '+type(error).__name__)
        sys.exit(1)

