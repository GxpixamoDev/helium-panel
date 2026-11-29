# Panel and node contracts

The table lists individual registrations in the [pinned Wings router](https://github.com/pelican/wings/blob/f08ee560fb86fb562320dac76a7afa8f06a98ad3/router/router.go). “Router only” means no corresponding first-party Panel call was identified in this snapshot. Plugins or external clients can have additional dependencies. Every other row names a Panel caller, or the component that hands the URL to a browser or peer.

| Method | Node path | Caller or coverage |
|---|---|---|
| GET | `/download/backup` | WingsBackupSchema |
| HEAD | `/download/backup` | Router only, signed download probe |
| GET | `/download/file` | FileController, DownloadFiles |
| HEAD | `/download/file` | Router only, signed download probe |
| POST | `/upload/file` | FileUploadController |
| GET | `/api/servers/:server/ws` | ServerConsole, WebsocketController, NodeClientConnectivity |
| POST | `/api/transfers` | TransferServerService, receiving peer |
| POST | `/api/update` | DaemonSystemRepository |
| GET | `/api/system` | DaemonSystemRepository |
| GET | `/api/diagnostics` | DaemonSystemRepository |
| GET | `/api/system/docker/disk` | Router only |
| DELETE | `/api/system/docker/image/prune` | PruneImagesCommand |
| GET | `/api/system/ips` | Node |
| GET | `/api/system/utilization` | Node |
| GET | `/api/servers` | DaemonServerRepository |
| POST | `/api/servers` | DaemonServerRepository |
| DELETE | `/api/backups/:server/:backup` | DaemonBackupRepository |
| DELETE | `/api/transfers/:server` | DaemonServerRepository |
| POST | `/api/deauthorize-user` | DaemonServerRepository |
| GET | `/api/servers/:server` | DaemonServerRepository |
| DELETE | `/api/servers/:server` | DaemonServerRepository |
| GET | `/api/servers/:server/logs` | Router only |
| GET | `/api/servers/:server/install-logs` | DaemonServerRepository |
| POST | `/api/servers/:server/power` | DaemonServerRepository |
| POST | `/api/servers/:server/commands` | Server model |
| POST | `/api/servers/:server/install` | Router only |
| POST | `/api/servers/:server/reinstall` | DaemonServerRepository |
| POST | `/api/servers/:server/sync` | DaemonServerRepository |
| POST | `/api/servers/:server/ws/deny` | DaemonServerRepository |
| POST | `/api/servers/:server/transfer` | TransferServerService |
| DELETE | `/api/servers/:server/transfer` | DaemonServerRepository |
| DELETE | `/api/servers/:server/deleteAllBackups` | Router only |
| GET | `/api/servers/:server/files/contents` | DaemonFileRepository |
| GET | `/api/servers/:server/files/list-directory` | DaemonFileRepository |
| PUT | `/api/servers/:server/files/rename` | DaemonFileRepository |
| POST | `/api/servers/:server/files/copy` | DaemonFileRepository |
| POST | `/api/servers/:server/files/write` | DaemonFileRepository |
| POST | `/api/servers/:server/files/create-directory` | DaemonFileRepository |
| POST | `/api/servers/:server/files/delete` | DaemonFileRepository |
| POST | `/api/servers/:server/files/compress` | DaemonFileRepository |
| POST | `/api/servers/:server/files/decompress` | DaemonFileRepository |
| POST | `/api/servers/:server/files/chmod` | DaemonFileRepository |
| GET | `/api/servers/:server/files/search` | DaemonFileRepository |
| GET | `/api/servers/:server/files/pull` | Router only |
| POST | `/api/servers/:server/files/pull` | DaemonFileRepository |
| DELETE | `/api/servers/:server/files/pull/:download` | Router only |
| POST | `/api/servers/:server/backup` | DaemonBackupRepository |
| POST | `/api/servers/:server/backup/:backup/restore` | DaemonBackupRepository |
| DELETE | `/api/servers/:server/backup/:backup` | DaemonBackupRepository |

Panel also declares POST /api/servers/{uuid}/archive in DaemonServerRepository::requestArchive. The Wings router has no matching registration. Wings remote/servers.go contains the reciprocal archive completion call, also absent from Panel's remote routes. No production invocation of requestArchive was found. Track this discrepancy separately from the active transfer workflow.

## Requests, responses and credentials

- Panel to node. AppServiceProvider constructs Http::daemon with the node address and bearer secret. DaemonRepository also inspects the response User-Agent on its validation path and checks a recognized Wings token ID. The system probe expects architecture, cpu_count, kernel_version, os and version. Add a narrow Helium-aware identity check where required. Exercise the existing Wings path too.
- Create takes uuid and start_on_completion. List consumers read configuration.uuid and state. Single-server consumers distinguish an answering 404 from a connection failure. Power takes action, commands takes a commands array, install logs reads the data property. Preserve asynchronous acceptance versus actual completion. Suspension and build/startup edits apply via sync.
- File reads take a file query and return content. Writes take a file query and raw body. Directory listing takes directory. Rename/delete/chmod take root and files, copy takes location, mkdir takes path and name. Compression returns metadata and supports name and extension. Search takes pattern and directory. Pull accepts url, root and optional filename/header/foreground controls. Preserve denylist, size limits and error handling on every applicable path, including direct browser transfers.
- Backups accept adapter, uuid, ignore and pelican_config. Restore takes adapter, truncate_directory and download_url, with source_server for cross-server restores. Kept backups remain addressable by original UUID after deletion. TransferServerService supplies a signed target and destination URL to the source. Cancellation contacts both nodes. Persist completion so retries cannot duplicate or overwrite a finished restore.
- The bootstrap path is GET /api/application/nodes/{id}/configuration using an application key with node read permission. NodeAutoDeployService generates a Wings configure command. Native bootstrap needs its own command and service unit. Configuration updates can carry secrets. Restrict writable settings and redact diagnostics.
- Browser to node. NodeJWTService signs with HS256 using the node secret, with issuer, node audience, validity window, scope, JTI and unique_id. Depending on the operation it adds user, server, file or backup claims. Check all applicable bindings, expiry, replay semantics and permissions. File upload/download, backup download, transfer and WebSocket credentials have distinct scopes. Redact signed URLs. User deauthorization disconnects active sessions including SFTP. The older per-server deny route accepts jtis and is deprecated.
- The console widget and client API each issue socket credentials. The Blade console sends auth, send logs, set state and send command using event/args frames. It handles auth success, token expiring/expired, console and install output, install completed, status, stats, feature match, daemon error and transfer status. Test reconnect and reauthorization while connected. resources/js/console.js consumes CPU, memory, disk, network, disk I/O and uptime. Match encoding, units and nested keys against recorded frame fixtures.

## Node to Panel

The remote surface uses /api/remote plus the paths below. DaemonAuthenticate parses the bearer as token_id.secret and resolves the node. Handlers enforce resource ownership, including transfer-specific ownership. Keep the node identity independent of identifiers supplied in a request. Sources are [Panel remote routes](../routes/api-remote.php), [controllers](../app/Http/Controllers/Api/Remote) and [Wings remote client](https://github.com/pelican/wings/blob/f08ee560fb86fb562320dac76a7afa8f06a98ad3/remote/servers.go).

| Method | Relative path | Meaning |
|---|---|---|
| GET | /servers | Paginated desired state for the authenticated node |
| GET | /servers/{uuid} | Server configuration and process rules |
| POST | /servers/reset | Node restart cleanup, including interrupted installs, restores and transfers. Coordinate with native durable-job reconciliation. |
| GET | /servers/{uuid}/install | Installer image, entrypoint and script |
| POST | /servers/{uuid}/install | Report install or reinstall outcome |
| POST | /servers/{uuid}/container/status | Update cached observed status and invalidate resource data |
| POST | /servers/{uuid}/transfer/failure | Fail transfer and unwind pending state |
| POST | /servers/{uuid}/transfer/success | Finalize transfer |
| GET | /backups/{uuid} | Obtain remote upload information using archive size |
| POST | /backups/{uuid} | Finalize backup metadata and storage result |
| POST | /backups/{uuid}/restore | Restore outcome |
| POST | /sftp/auth | Authenticate SFTP access and obtain authorization |
| POST | /activity | Batch node-side audit events |

Before freezing a native contract, compare response codes, empty bodies, pagination, JSON types, failure envelopes and signed URL claims against both implementations. Start with the existing [daemon repository tests](../tests/Integration/Repositories/Daemon), [authentication tests](../tests/Integration/Api/Daemon) and [client WebSocket test](../tests/Integration/Api/Client/Server/WebsocketControllerTest.php). The inventory records static source evidence.
