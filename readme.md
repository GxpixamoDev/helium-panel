# Helium Panel

Helium keeps the Pelican web interface and runs game servers directly on Linux. Its Go gateway connects the Panel to a systemd supervisor. Each server has a dedicated account, private network namespace, allocated game ports and cgroup limits.

## Install from GitHub

Push this repository to your public GitHub account. On a Debian 13 x86-64 server, replace the repository and hostname below.

```bash
repo='YOUR-GITHUB-NAME/YOUR-REPOSITORY'
curl -fsSL "https://raw.githubusercontent.com/$repo/main/install.sh" -o install-helium.sh &&
  sudo bash install-helium.sh --repo "$repo" --domain panel.example.com
```

The installer prompts for the administrator account and sets up HTTPS, the Panel, its local game node, a queue worker and a schedule timer. A pushed commit can be built directly from source or installed from its GitHub Actions release. For a private loopback installation, use `--local` instead of the domain option.

- [Installation, ports, storage and additional nodes](deployment/helium/README.md)
- [Tested games and compatibility](documentation/COMPATIBILITY_MATRIX.md)
- [Native agent source](native-agent)
- [Original Pelican project and credits](documentation/UPSTREAM_README.md)
- [AGPL-3.0 license](license)

*Copyright Pelican® 2024-2026*
