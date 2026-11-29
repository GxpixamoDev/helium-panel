<?php

use App\Models\Allocation;
use App\Models\Server;
use App\Models\Egg;
use App\Services\Eggs\Sharing\EggImporterService;
use App\Repositories\Daemon\DaemonFileRepository;
use App\Services\Servers\ServerCreationService;
use App\Services\Servers\ServerDeletionService;
use Illuminate\Contracts\Console\Kernel;

umask(0077);
$panel = realpath(getenv('PANEL_DIR'));
$lab = realpath(getenv('HELIUM_TEST_DIR'));
require "$panel/vendor/autoload.php";
$app = require "$panel/bootstrap/app.php";
$app->make(Kernel::class)->bootstrap();
if (!$app->environment('local', 'testing') || config('database.default') !== 'sqlite') {
    throw new RuntimeException('Expected the disposable SQLite Panel.');
}
$cfg = json_decode(file_get_contents("$lab/fixture.json"), flags: JSON_THROW_ON_ERROR);
$record = "$lab/vanilla-fixture.json";
if ($argv[1] === 'init' && !file_exists($record)) {
    $egg = Egg::where('uuid', '9ac39f3d-0c34-4d93-8174-c52ab9e6c57b')->first();
    $imported = !$egg;
    $egg ??= app(EggImporterService::class)->fromContent(file_get_contents("$panel/tests/_fixtures/egg-vanilla-minecraft.yaml"));
    $a = Allocation::factory()->create(['node_id' => $cfg->node, 'ip' => '127.0.0.1', 'port' => 25573]);
    $peer = app(ServerCreationService::class)->handle(['name' => 'Vanilla isolation peer', 'owner_id' => $cfg->owner, 'egg_id' => $cfg->egg,
        'skip_scripts' => true, 'allocation_id' => $a->id, 'cpu' => 25, 'memory' => 192, 'io' => 500, 'swap' => 0, 'disk' => 0]);
    file_put_contents($record, json_encode(['egg' => $egg->id, 'imported' => $imported, 'peer' => $peer->uuid, 'allocation' => $a->id, 'name' => 'Vanilla test ' . bin2hex(random_bytes(4))]));
    app(DaemonFileRepository::class)->setServer($peer)->putContent('isolation.txt', 'peer data');
    return;
}
$r = json_decode(file_get_contents($record));
$s = Server::where('node_id', $cfg->node)->where('name', $r->name)->first();
if ($argv[1] === 'state' && $s) {
    echo json_encode(['id' => $s->id, 'uuid' => $s->uuid, 'short' => $s->uuid_short, 'status' => $s->status?->value,
        'port' => $s->allocation->port, 'version' => $s->variables->where('env_variable', 'VANILLA_VERSION')->first()->server_value]);
} elseif ($argv[1] === 'cleanup') {
    if ($s) app(ServerDeletionService::class)->handle($s);
    $peer = Server::where('uuid', $r->peer)->first();
    if ($peer) app(ServerDeletionService::class)->handle($peer);
    Allocation::whereKey($r->allocation)->whereNull('server_id')->delete();
    if ($r->imported) Egg::findOrFail($r->egg)->delete();
    unlink($record);
} else {
    throw new RuntimeException('Unexpected test state.');
}
