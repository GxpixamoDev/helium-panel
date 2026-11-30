# Helium Panel

Helium keeps the Pelican web interface and runs game servers directly on Linux. Its Go gateway connects the Panel to a systemd supervisor. Each server has a dedicated account, private network namespace, allocated game ports and cgroup limits.

## Install in an Ubuntu VM

Run this inside an Ubuntu 24.04 x86-64 VM with systemd and sudo access.

```bash
curl -fsSL https://raw.githubusercontent.com/GxpixamoDev/helium-panel/main/install.sh -o install-helium.sh &&
  sudo bash install-helium.sh --repo GxpixamoDev/helium-panel --local
```

The installer prompts for an administrator account. Open http://127.0.0.1:8080 in the guest. To use your host browser, run the following command on the host with your VM’s SSH username and address. Keep the connection open while using the Panel and its live console.

```bash
ssh -N -L 127.0.0.1:8080:127.0.0.1:8080 -L 127.0.0.2:8443:127.0.0.2:8443 user@vm-address
```

For a publicly reachable deployment, use `--domain panel.hosting.playhelium.click` with DNS and ports configured as described in the installation guide. Debian 13 x86-64 is also supported.

## Preview on 512 MiB

Copy the [prototype folder](prototype) onto the machine, run `python3 serve.py` inside it, and open http://127.0.0.1:8080. The prototype uses interactive sample servers and saves changes in your browser. The full installation runs real game processes and needs a separate memory budget.

- [Installation, ports, storage and additional nodes](deployment/helium/README.md)
- [Tested games and compatibility](documentation/COMPATIBILITY_MATRIX.md)
- [Native agent source](native-agent)
- [Original Pelican project and credits](documentation/UPSTREAM_README.md)
- [AGPL-3.0 license](license)

*Copyright Pelican® 2024-2026*
