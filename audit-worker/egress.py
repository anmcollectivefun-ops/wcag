"""IPv4-only explicit HTTP proxy. Resolve once, validate every answer, connect by numeric IP."""
import os, socket, ipaddress, select, time, threading, http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

DENY = [ipaddress.ip_network(x.strip(), strict=False) for x in os.environ['SCAN_DENY_IPS'].split(',') if x.strip()]
if not DENY:
    raise RuntimeError('Server public addresses required')
SLOTS = threading.BoundedSemaphore(24)
MAX = 16 * 1024 * 1024

def resolve(host, port):
    if not host or port not in (80, 443):
        raise ValueError('destination forbidden')
    ips = {ipaddress.IPv4Address(x[4][0]) for x in socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)}
    if not ips or any(not ip.is_global or ip.is_multicast or ip.is_reserved or any(ip in n for n in DENY) for ip in ips):
        raise ValueError('destination forbidden')
    return str(sorted(ips)[0])

class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.0'
    def setup(self):
        super().setup()
        self.connection.settimeout(10)
    def log_message(self, fmt, *args):
        pass
    def do_CONNECT(self):
        if not SLOTS.acquire(False):
            return self.send_error(503)
        try:
            host, sep, port = self.path.rpartition(':')
            if not sep or port != '443':
                raise ValueError()
            ip = resolve(host, 443)
            with socket.create_connection((ip, 443), timeout=8) as upstream:
                self.send_response(200, 'Connection established')
                self.end_headers()
                self.wfile.flush()
                deadline = time.monotonic() + 30
                total = 0
                peers = {self.connection: upstream, upstream: self.connection}
                while time.monotonic() < deadline and total < MAX:
                    readable, _, _ = select.select(list(peers), [], [], 2)
                    for src in readable:
                        data = src.recv(min(65536, MAX-total))
                        if not data:
                            return
                        total += len(data)
                        peers[src].sendall(data)
        except (ValueError, OSError):
            if not getattr(self, '_headers_buffer', []):
                self.close_connection = True
        finally:
            SLOTS.release()
    def do_GET(self):
        self.forward()
    def do_HEAD(self):
        self.forward()
    def forward(self):
        if not SLOTS.acquire(False):
            return self.send_error(503)
        conn = None
        started = False
        try:
            u = urlsplit(self.path)
            if u.scheme != 'http' or u.username or u.password or u.port not in (None, 80):
                raise ValueError()
            ip = resolve(u.hostname, 80)
            conn = http.client.HTTPConnection(ip, 80, timeout=8)
            path = (u.path or '/') + ('?' + u.query if u.query else '')
            headers = {'Host': u.netloc, 'Connection': 'close', 'Accept-Encoding': 'identity'}
            for name in ('User-Agent','Accept','Accept-Language'):
                if self.headers.get(name):
                    headers[name] = self.headers[name]
            conn.request(self.command, path, headers=headers)
            response = conn.getresponse()
            self.send_response(response.status)
            for name in ('Content-Type','Location','Cache-Control','Content-Encoding'):
                if response.getheader(name):
                    self.send_header(name, response.getheader(name))
            self.end_headers()
            started = True
            deadline = time.monotonic() + 25
            total = 0
            while self.command != 'HEAD' and total < MAX and time.monotonic() < deadline:
                data = response.read1(min(65536, MAX-total))
                if not data:
                    break
                self.wfile.write(data)
                total += len(data)
        except (ValueError, OSError, http.client.HTTPException):
            if not started:
                self.send_error(403)
        finally:
            if conn: conn.close()
            SLOTS.release()

if __name__ == '__main__':
    ThreadingHTTPServer(('0.0.0.0',3128),Handler).serve_forever()
