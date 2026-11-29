"""Validate the two disposable node enrollments without printing credentials."""
import json
import os
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

lab = Path(os.environ["HELIUM_TEST_DIR"])
def read(name):
    return json.loads((lab / name).read_text())

primary, secondary = read("node.json"), read("second-gateway.json")
a = read("operations.json")["servers"]["luanti"]
b = read("second-node.json")["server"]
for cfg, other, own, peer in [(primary, secondary, a, b), (secondary, primary, b, a)]:
    for token, ident, expected in [(cfg["Token"], own, 200), (cfg["Token"], peer, 404), (other["Token"], own, 401)]:
        req = Request(cfg["Audience"]+"/api/servers/"+ident, headers={"Authorization":"Bearer "+token})
        try:
            with urlopen(req,timeout=10) as response:
                status=response.status
                if expected==200: assert json.load(response)["state"]=="running"
        except HTTPError as e:
            status=e.code
        assert status==expected, (status,expected)
print("Both native nodes reported their own running game, rejected the peer credential and isolated server IDs.")
