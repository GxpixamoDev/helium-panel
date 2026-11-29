# Helium Panel architecture baseline

Phase 1, 29 November 2026. The baseline is the complete 2,380-file tree of [Pelican Panel at 8af76db](https://github.com/pelican/panel/tree/8af76db1ba6decf38187c9338861150979458958). The protocol reference is [Wings at f08ee56](https://github.com/pelican/wings/tree/f08ee560fb86fb562320dac76a7afa8f06a98ad3). These are independently pinned mainline snapshots. Interoperability is a future test result.

## Development host

Debian 13 x86-64 runs Linux 6.12.118 with systemd 257 as PID 1. The unified cgroup hierarchy exposes cpu, cpuset, io, memory and pids controllers. Controller delegation and the ability to create system services under the deployment identity require a separate host test. Git 2.47.3, Node 20.19.2 and npm 9.2.0 are on PATH. PHP, Composer, Yarn, Go, Java, javac and gh were absent from PATH during inspection. The project directory is on ntfs3 with mount-wide uid/gid options. Use a Linux filesystem for per-UID isolation, quota, symlink and permission tests. Source inspection alone cannot validate these properties.

## Existing components and ownership

| Component | Source in Panel | Responsibility |
|---|---|---|
| Web application | composer.json, composer.lock, bootstrap/, app/Providers/Filament/ | Laravel 13, Filament 5 and Livewire. App, admin and server panels compose their pages from resources, actions and widgets. PHP constraint is ^8.4 or ^8.5. |
| Browser | resources/views/, resources/js/, resources/css/, vite.config.js, yarn.lock | Blade renders the console and wires its WebSocket events. xterm displays output. Vite and Tailwind build the assets. The browser also contacts the node for file transfers. |
| Public interfaces | app/Providers/RouteServiceProvider.php, routes/api-client.php, routes/api-application.php, app/Policies/ | User sessions and API credentials enter through existing middleware. Server policies and subuser permissions control individual actions. Retain existing response snapshots and OpenAPI contracts. |
| Desired state | app/Models/, database/migrations/, app/Services/Servers/ | Panel owns nodes, server UUIDs, users, allocations, mounts, Egg variables, build limits, suspension and installation records. |
| Background work | app/Jobs/, app/Console/Commands/Schedule/, app/Extensions/BackupAdapter/ | The Panel schedules tasks, dispatches operations and manages backup metadata and storage adapters. Preserve queue retries and activity records. |
| Node boundary | app/Repositories/Daemon/, app/Models/Node.php, app/Models/Server.php, routes/api-remote.php | Requests travel in both directions. Direct browser and inter-node channels have separate credentials. Detailed inventory in [Wings API analysis](WINGS_API_ANALYSIS.md). |
| Execution | Wings server/, environment/docker/, parser/, sftp/ | Wings implements installation, environment construction, lifecycle locking, streams, config rewriting, files, backups and transfers. These are reference semantics for an independent Go agent. |

## A server from creation to deletion

1. ServerCreationService validates Egg variables, chooses a node and allocation where necessary, then writes the server, allocation assignments and variable values in a transaction. After commit it sends the UUID and start-on-completion flag to the node. The failure path can force-delete the Panel record. A lost response can therefore leave node-side work running after Panel cleanup.
2. The node fetches its assigned configuration. ServerConfigurationStructureService supplies the selected image, invocation, environment, build, allocations, features, denylist and optional mounts/labels. EggConfigurationService resolves inherited rules, normalizes startup markers and stop commands/signals, and expands server and environment placeholders. Node configuration placeholders remain for the executor.
3. Installation has a separate image, entrypoint and script from the remote install controller. The node fetches these, runs the installation and posts success and reinstall flags. Panel records completion, distinguishes initial install from reinstall and preserves suspension. Starting immediately must respect the stored request and installation result.
4. Web console actions and API or scheduled actions converge on one server lifecycle. Status callbacks carry data.new_state and invalidate resource cache. Panel operation states such as restoring_backup and suspended coexist with observed process state. Preserve both when a node disconnects, a unit exits or an operation fails.
5. Configuration edits and suspension drive reconciliation. Deletion contacts the node and then cleans up Panel records and releases allocations. Successful backups may outlive the server. Transfers add a second authenticated node and a Panel record tracking the outcome. Serialize destructive operations with install, transfer and restore.

## Proposed native execution boundary

Keep Panel as the authority for assignments and permissions. Deploy the Go agent separately and give it a durable local record keyed by server UUID for unit identity, operation progress and callbacks. Fetch desired state through the remote API. Reconcile it with the actual systemd unit on startup. Keep control credentials outside game processes, installer environments, logs and downloadable directories.

A narrow privileged launcher should accept validated server profiles and create fixed-shape systemd transient services with dedicated non-root identities. The network-facing agent should have no general-purpose facility to choose a privileged executable, unit property or host path. Each workload needs a restricted filesystem view, controlled network bindings and cgroup limits. A UID alone cannot hide world-readable host files or prevent claiming another server's port. A cgroup alone cannot enforce disk capacity. Server data, backup storage and installer scratch space need distinct ownership and lifecycle rules. Establish these properties before enabling untrusted Eggs.

## Upstream maintenance

Keep the Panel's AGPL-3.0-only license, attribution and notices, record modifications, and maintain a corresponding-source offer for users of a modified network deployment. Wings carries MIT notices if code is ever reused. The reference checkout is separate. Upstream requests focused feature branches, Pint, PHPStan and Pest on SQLite and MySQL, plus its CLA for submitted contributions. The API versioning policy treats changes to fixture envelopes and accepted inputs as compatibility changes. See [license](../license), [contribution guide](../contributing.md), [CLA](../contributor_license_agreement.md), [coding standards](../code-standards.md) and [API versioning](../api-versioning.md).
