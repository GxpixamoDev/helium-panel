# Install Helium Panel

Publish the repository containing the root `install.sh`, `artisan` and `native-agent/` to your public GitHub account. These instructions assume your branch is named `main`. The installer uses the selected commit for both the Panel and the agent.

If you created an empty GitHub repository and this checkout has only the Pelican `upstream` remote, run these commands from the directory containing `install.sh`:

```bash
repo='YOUR-GITHUB-NAME/YOUR-REPOSITORY'
git remote add origin "https://github.com/$repo.git"
git push -u origin main
```

## Install on a server

Use a dedicated Ubuntu 24.04 or Debian 13 x86-64 system with systemd, cgroups v2, root access and curl. Point the Panel hostname at the server. Allow inbound TCP 80 and 443 for the Panel and certificate issuance, TCP 8443 for the native gateway and its WebSockets, and the game ports you assign. The initial allocations are 25565 through 25568. Games can use TCP and UDP. Choose a machine with enough RAM for the Panel, operating system and the games you plan to run.

```bash
repo='YOUR-GITHUB-NAME/YOUR-REPOSITORY'
curl -fsSL "https://raw.githubusercontent.com/$repo/main/install.sh" -o install-helium.sh &&
  sudo bash install-helium.sh --repo "$repo" --domain panel.example.com
```

Enter the administrator email and password at the terminal. The installer prints the login address after checking the Panel and services. Caddy obtains and renews the public certificate. On Ubuntu, a pinned FrankenPHP runtime serves the UI through the helium-web unit. On Debian, Caddy and PHP-FPM serve the UI, SQLite stores the Panel state, and systemd runs the queue worker and scheduler. The native gateway listens behind Caddy on loopback. Each game receives its own Linux account, cgroup and network namespace.

On pushes to `main` or `development`, the **Helium native release** GitHub Actions workflow can publish a commit-specific release. The installer checks the SHA-256 of its archive and confirms the embedded revision. Ubuntu installs require the published release. On Debian, for an unpublished commit the installer builds from the public checkout on the target machine. Source builds install Go, a JDK, Composer and frontend build tools and require additional disk and memory. Pass `--source` to select that path explicitly. To reproduce a specific build, use the same commit SHA in the raw URL and in `--ref`.

## Local installation

Use `--local` in place of `--domain` to serve the Panel on `http://127.0.0.1:8080` and its gateway on `http://127.0.0.2:8443`. For remote administration of this mode, forward both addresses from the machine running your browser.

```bash
ssh -L 127.0.0.1:8080:127.0.0.1:8080 -L 127.0.0.2:8443:127.0.0.2:8443 user@server
```

For unattended installation, add `--email admin@example.com --password-file /root/helium-password`. Supply a private file containing the initial password. Subsequent runs of the same release retain the existing account, database, node credentials and game data. The installer rejects an in-place change to a different release.

## Storage and capacity

The default pool has four dedicated accounts. Set `--slots N` on first installation to change concurrent server capacity. The installer uses a separately mounted, user-quota-enabled filesystem at `/var/lib/helium-data`. It can use an existing quota-enabled mount or create an ext4 sparse image under `/var/lib/helium-install`. By default the new volume is sized to three quarters of the available space, rounded down to GiB. Use `--data-gib N` to set its size. The image grows as servers write data. Monitor the underlying disk for free space. Backups reside under `/var/lib/helium-registry/backups`.

Use `--game-ip ADDRESS` to select a local IP on multihomed machines. With NAT, forward the game ports to that address. Browser and game clients reach only published allocations. The per-server TCP and UDP proxy presents a loopback source address to games. Workloads have private loopback networking and cannot make outbound Internet connections. The separately confined Minecraft installer can fetch the specified upstream game files.

## Game servers

The installer provisions a native node, its backup host, allocations and two Eggs. In the admin server creation screen, choose the node, owner, available allocation, Egg and limits. Use Luanti for a first connectivity check. Vanilla Minecraft defaults to Java 21 and game version 1.21.1. The server owner controls Minecraft EULA acceptance in the file manager. The installer leaves that decision to the owner.

The client area provides the console, files, power actions, resource statistics, backups and schedules. Subuser access follows Pelican's existing grants. Node-local backups support creation, ignore patterns, signed downloads, overlay and full restores, and deletion. External game services that need outbound authentication, off-node backup transfers, S3 and SFTP are outside this release's verified native support.

## Add a native node

Create the node in the existing admin UI. Its public address must be reachable by both the Panel and the users' browsers. On the node's **Edit** page, copy the native JSON configuration to a root-readable file. The read-only view masks the credentials. The local Linux CLI can also export the JSON with `php artisan p:node:configuration NODE_ID`.

On the additional Debian host, run the same curl command using `--node-config /root/helium-node.json` in place of `--domain`. For direct HTTPS configure readable certificate and key files for the gateway account. For proxied HTTPS configure the public reverse proxy to terminate TLS and forward WebSockets and HTTP to the loopback gateway address in the JSON. Assign allocations to the new node in the Panel.

## Services and recovery

```bash
systemctl status helium-agent helium-node helium-queue helium-schedule.timer
journalctl -u helium-node -u helium-agent --since today
systemctl list-units 'helium-*.service'
```

The application lives in `/opt/helium-panel`, the database in `/var/lib/helium-panel` and the node configuration in `/etc/helium-node` and `/etc/helium-agent`. Protect the Panel's `.env` and SQLite database along with the game volume, backup store and agent registry when making a host backup. Local backups share the node's failure domain.
