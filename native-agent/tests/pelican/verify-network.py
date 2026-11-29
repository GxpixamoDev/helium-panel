"""Run as root on the disposable test node. Requires operations.php create/start/edit."""
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

java, luanti = sys.argv[1:]
assert all(len(s) == 36 and '/' not in s for s in (java, luanti))

def property_of(server, key):
    return subprocess.check_output(['systemctl', 'show', 'helium-' + server, '-p', key, '--value'], text=True).strip()

java_pid, luanti_pid = (property_of(s, 'MainPID') for s in (java, luanti))
assert os.readlink(f'/proc/{java_pid}/ns/net') != os.readlink(f'/proc/{luanti_pid}/ns/net')
assert property_of(java, 'MemoryMax') == str(160 * 1048576)
assert property_of(java, 'CPUQuotaPerSecUSec') == '200ms'
assert property_of(java, 'IOWeight') == '300'
user = property_of(java, 'User')
data = Path('/var/lib/helium-data') / java
probe = data / 'quota-probe'
try:
    result = subprocess.run(['runuser', '-u', user, '--', 'fallocate', '-l', '26M', probe], capture_output=True)
    assert result.returncode and b'quota' in result.stderr.lower(), result.stderr
finally:
    probe.unlink(missing_ok=True)
print('Live cgroup settings, dedicated netns and kernel disk quota passed', flush=True)

# A disposable listener on the added allocation inside the Java network namespace.
code = '''
import socket
t = socket.socket()
t.bind(('127.0.0.1',25576))
t.listen()
u = socket.socket(type=socket.SOCK_DGRAM)
u.bind(('127.0.0.1',25576))
print('ready', flush=True)
c,_=t.accept()
with c: c.sendall(c.recv(100))
data,peer=u.recvfrom(100)
u.sendto(data,peer)
'''
server = subprocess.Popen(['nsenter', '-t', java_pid, '-n', '--', 'runuser', '-u', user, '--', 'python3','-c',code], stdout=subprocess.PIPE)
try:
    assert server.stdout.readline().strip() == b'ready'
    with socket.create_connection(('127.0.0.1',25576), 10) as client:
        client.settimeout(10)
        client.sendall(b'tcp-ok')
        assert client.recv(6) == b'tcp-ok'
    with socket.socket(type=socket.SOCK_DGRAM) as client:
        client.settimeout(5)
        client.sendto(b'udp-ok', ('127.0.0.1',25576))
        assert client.recv(6) == b'udp-ok'
    assert server.wait(timeout=5) == 0
finally:
    server.terminate()
print('Allocated TCP and UDP round trips passed', flush=True)

# Initial Luanti protocol control ping. A real server assigns a peer ID.
with socket.socket(type=socket.SOCK_DGRAM) as client:
    client.settimeout(5)
    client.sendto(bytes.fromhex('4f4574030000000002'), ('127.0.0.1', 25575))
    reply = client.recv(512)
    assert reply[:4] == bytes.fromhex('4f457403'), reply
print('Luanti client handshake passed', flush=True)
