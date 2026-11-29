# Helium native supervisor

The combined Helium distribution includes this module under `native-agent/`. Follow `deployment/helium/README.md` at the Panel repository root to install the Panel and native node from a pushed GitHub commit. The historical phase instructions below describe the individual fixtures. Current native operations also include network allocations, live resource edits, quotas, preinstalled runtime profiles, and local backups.


This independently deployable Go service runs administrator-registered processes under systemd. Each server has a stable UUID, dedicated Linux account, private network and state directory, and its own cgroup. Pelican's existing UI runs the preinstalled Java fixture and installs the reviewed Vanilla Minecraft Egg on the Java 21 profile. The game runtime uses private networking. [Node setup and browser tests](deployment/PELICAN.md)

## Build and test

Use Linux, Go 1.24 or newer, and a JDK 21 for the fixture. The standalone supervisor uses the standard library. The gateway also uses the modules pinned in go.sum. From this repository run:

```sh
go test -race ./...
go vet ./...
CGO_ENABLED=0 go build -o /tmp/helium-agent ./cmd/helium-agent
```

On a fresh disposable Linux node with systemd 257, cgroup v2 with memory, CPU and pids controllers, OpenJDK 21, Python 3 and util-linux, copy this tree and the binary. As root run:

```sh
sh tests/prepare-node.sh /tmp/helium-agent
python3 tests/integration.py
```

The preparation script creates two system users, registers two test profiles under /etc/helium-agent, installs the agent and starts its system service. The test stops its fixture units on exit. Use a regular Linux filesystem with POSIX ownership.

## Standalone operation

An administrator registers servers in the root-owned /etc/helium-agent/servers.json array. Each entry supplies id, user, argv, memory_mib, cpu_percent and tasks. The fixture preparation script shows two complete entries. Use a unique, unprivileged account named helium-* for each server. Install executables and shared fixture files in administrator-controlled directories. Keep /etc/helium-agent mode 0700. Stop a unit before editing its profile, then restart the control service to reload the registry and start the workload. Registration and workload data persist across node reboot. Starting a registered workload is explicit.

The control API listens on /run/helium-agent/control.sock with mode 0600. Linux filesystem credentials authorize the local administrator. The service accepts an existing UUID and a fixed action. Executable, arguments, identity and resource properties come from local registration. There is no TCP control listener.

| Method | Path | Request or response |
|---|---|---|
| GET | /servers/{id} | systemd state, PID, restart count, result, cgroup path, current memory, CPU time and tasks. Values are systemctl strings, including unavailable values for inactive units. |
| POST | /servers/{id}/start | Empty body. Start the unit or return success for an active unit. |
| POST | /servers/{id}/stop | Empty body. systemd sends SIGTERM to the unit and permits 15 seconds for shutdown before escalation. |
| POST | /servers/{id}/restart | Empty body. Complete stop, then start with the registered profile. |
| POST | /servers/{id}/console | JSON object with a single line field. Writes one atomic stdin line. Busy, starting and stopped units can reject input. |

For example, inspect the first test server with:

```sh
curl --unix-socket /run/helium-agent/control.sock \
  http://localhost/servers/00000000-0000-4000-8000-000000000001
journalctl -fu helium-00000000-0000-4000-8000-000000000001.service
```

Per-server locks serialize local lifecycle requests. systemd owns the transient unit and captures stdout/stderr in the journal. A non-root launcher opens its server's named pipe and replaces itself with the executable. This keeps the same PID and preserves stdin across control service restarts. The agent reconstructs observed state from systemd on each query. A crash triggers restart after one second, subject to four starts per sixty seconds. Once a stopped or failed unit is collected its history is available in the journal. An explicit stop suppresses automatic restart.

## Isolation scope

The control process has host privileges to request systemd units. Workloads run with an empty capability set, no-new-privileges, a private network, private devices and temporary files, read-only system paths, and a private writable state directory. The host kernel is shared and workloads can still read permitted system files. The fixture profile has no game network allocation, filesystem quota, or installer sandbox. Use this version for trusted, administrator-provisioned executables.

## Verified Phase 2 run

On 29 November 2026 the integration test passed inside a local KVM guest running Debian 13, kernel 6.12.118+deb13-cloud-amd64, systemd 257.13 and OpenJDK 21.0.13.1. The host build used Go 1.24.4. Initial JVMs ran as helium-one (UID 999, PID 707) and helium-two (UID 995, PID 734). The test verified distinct cgroups, restricted access to the peer state directory and the control socket, and nonzero CPU and memory readings.

Each cgroup reported a 25% CPU quota, 192 MiB memory maximum, zero swap and a 64-task maximum. A busy loop increased the throttling counter. Direct-buffer pressure triggered a kernel cgroup OOM kill for UID 999. The JVM restarted and processed another console command while the peer retained its PID. A separate exit with code 23 also triggered recovery. A control-service restart preserved both workload PIDs. Intentional shutdown wrote the expected per-user marker and stayed stopped. An explicit restart produced a new responsive JVM. Both fixture units were stopped at test completion.
