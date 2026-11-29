# Native compatibility matrix

The preinstalled Java fixture has passed native supervisor and Panel integration tests on Debian 13 x86-64 with OpenJDK 21.0.13.1 and systemd 257.13. The verified path covers admin creation, console and power permissions, status and resource updates, and deletion. The native installer also passed installation and reinstallation of the bundled Vanilla Minecraft Egg with Minecraft 1.21.1 and Java 21. The startup and settings pages supplied the JAR name and version. The admin log exposed the verified artifact and the reason for a failed reinstall. The runtime reached Minecraft’s EULA prompt. Multiplayer connections and world persistence remain unverified. Importing an Egg proves that Panel recognizes its format. Executability depends on the selected runtime image, installer image and entrypoint, script, startup command, parser rules, allocations and host architecture. Record results per Egg revision and image selection.

## Native release verification

| Feature | Tested result |
|---|---|
| Deployment | A clean Debian 13 x86-64 host installed the release, served its compiled assets, accepted the initial administrator login and listed the native node. A second run resolved the branch and downloaded its checked release from a local GitHub-compatible HTTPS mirror. The game world and rotated node credential survived the repeat install. |
| Source installation and HTTPS | A separate Debian VM built a pinned source checkout with Go, Java, Composer and Yarn. A browser signed in over HTTPS, authenticated to the native WebSocket, received live Luanti stats and stopped the game. The lab trusted a private CA for its test hostname. |
| Cold boot and integrity | After reboot, systemd mounted the quota-enabled game volume and started the Panel services. The existing Luanti world served a game handshake after a start request. A damaged archive failed checksum validation while the installed Panel stayed available. |
| Runtime and network | A Linux-package Luanti server created a world and answered a protocol handshake outside its private namespace. An additional allocation carried both TCP and UDP test traffic. |
| Multiple nodes | One Pelican instance managed Luanti on two independent Debian VMs using the same game port. Each node rejected the other credential and foreign server UUID. |
| Resource edits | The active Java service received a new CPU quota, memory ceiling and I/O weight. A tenant write above the disk quota failed in the kernel. |
| Local backups | The backup UI created an archive. The signed download matched the stored byte count and SHA-256 and rejected token reuse. Overlay restore preserved an extra file. Full restore removed it. A read-only subuser could list backups and was denied download, restore and deletion. |
| Scheduling | Pelican's due-schedule command ran power, console and backup tasks. The Java process echoed the scheduled command, and the Panel stored a successful scheduled backup. On a fresh deployment the systemd timer and database queue worker also completed a due backup. |
| Files | The Java fixture passed browsing, creation, editor saves, binary upload/download and access isolation. Additional Panel client requests copied, renamed and changed the mode of a server file. |

The native release uses node-local backups. The agent does not implement S3, off-node restore, SFTP or live migration. Private game networking currently supports inbound allocations and loopback. Games that require outbound authentication or matchmaking need additional runtime work. Minecraft Bedrock, SteamCMD games, Terraria, Rust, ARK and Source-engine games have no native certification in this release.

## Egg fields and node capabilities

| Surface | Evidence in current source | Proposed handling and acceptance test |
|---|---|---|
| Metadata and variables | EggImporterService reads JSON/YAML and upgrades PTDL_v1/v2 and PLCN_v1/v2 to PLCN_v3. EnvironmentService and VariableValidatorService prepare per-server values. | Keep Panel import, inheritance, validation and visibility rules. Compare normalized data from legacy and current fixtures, including defaults and user overrides. |
| Runtime selection | ServerConfigurationStructureService emits container.image. Egg definitions may offer several images for the same server. | Resolve an explicit image reference to a versioned profile with architecture, executable, libraries and environment. Reject unknown mappings before allocating or starting a workload. Test every selectable version separately. |
| Installation | ServerInstallController returns container_image, entrypoint and script independently of the runtime. | Map separately to a read-only tool environment. Supply a private writable /mnt/server. Deny host package installation and privileged scripts. Exercise failure, cancellation, retry and skip_scripts. |
| Invocation and stop | Server startup may contain placeholders or shell syntax. EggConfigurationService distinguishes console stop commands from signals and normalizes readiness markers. | Build argv from a validated profile; pass values as data. Require explicit support for shell-dependent startup behavior inside isolation. Test spaces in arguments, ready markers, shutdown timeouts and forced termination. |
| Configuration changes | Panel rewrites server/env placeholders and passes config placeholders through. Wings parser supports text, JSON, YAML, properties, INI, XML and TOML. | Compare file contents and typed values for each parser, including conditional matches and missing files. Map config.docker.interface only where the native network has equivalent semantics. |
| Allocations and network | Payload includes default IP/port, IP-to-port mappings and force_outgoing_ip. Node config can supply Docker network/interface options. | Enforce assigned addresses and protocols in an isolated network namespace. Test overlapping ports on different nodes, secondary ports, UDP, egress source and attempts to bind another tenant's port. |
| Files, mounts and labels | Payload can carry source/target/read_only mounts, labels and a file denylist. | Validate mount sources against node policy, isolate targets and enforce read-only semantics for the workload. Apply the file API denylist separately. Inventory label consumers before accepting an Egg that requires them. |
| Limits and telemetry | Build includes memory_limit, swap, cpu_limit, threads, io_weight, disk_space and oom_killer. Panel normalizes memory/disk units. | Map to cgroup v2 memory, CPU, cpuset, I/O and pids controls. Test special values, OOM and descendant accounting. Use a quota-capable filesystem and verify disk-full behavior. Measure per-namespace network counters. |
| Node administration | Node configuration, NodeResource, NodeAutoDeployService, NodeVersionsCheck and PruneImagesCommand expose Wings/Docker concepts. | The native node provides its own version, configuration and installer. The native scheduler has no container images to prune. |
| Packaging | Panel ships Dockerfiles, compose variants and native PHP installation steps. | Deploy Laravel on ordinary PHP infrastructure and package the native agent separately. Upstream development/deployment examples can remain available. |

## Candidate certification order

| Workload | First profile to evaluate | Required evidence before claiming support |
|---|---|---|
| Small Java fixture | Fixed local JDK, prebuilt jar, no installer | Repeated start, stdin/streaming output, graceful stop, bounded restart, cgroup accounting and agent restart with two dedicated identities |
| Minecraft Java | Vanilla fixture, one selected Java major | The fixture offers Java 8/11/16/17/21, uses an Alpine ash installer with curl/jq, sets ports in server.properties, detects a log marker and sends stop. Certify one exact Egg/JDK/game combination through install, join, stop, save and restore. |
| Minecraft Bedrock | Architecture-specific native binary | Installer dependencies, UDP allocation, readiness, player connect and world persistence |
| SteamCMD and Source-engine games | SteamCMD plus per-title libraries | Anonymous or authenticated installation as required, update, multi-port allocation and map persistence. Test one title per record. |
| Rust and ARK | Dedicated per-title SteamCMD profiles | Verify memory, download/storage footprint, long startup, query ports and save-on-stop independently for each title |
| Terraria | Specific release and loader | Verify runtime ABI, world creation, console input and save/reload |
| Discord bots | Versioned language runtime and dependency tools | Verify outbound access, reconnect, redaction of secrets and process lifecycle for a named Egg |
| Other applications or custom images | Unmapped until profiled | Return the offending image, entrypoint or unsupported rule in the provisioning error. Do not select a guessed executable. |

Use [the Vanilla fixture](../tests/_fixtures/egg-vanilla-minecraft.yaml) and [BungeeCord fixture](../tests/_fixtures/egg-bungeecord.yaml) for initial parsing comparisons. For each promotion, record the Egg hash, resolved artifact versions, architecture, kernel, agent build, installer outcome, runtime tests and isolation results.
