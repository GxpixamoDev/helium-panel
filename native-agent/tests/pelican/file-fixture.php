<?php

use App\Models\Allocation;
use App\Models\Server;
use App\Models\User;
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
$record = "$lab/file-servers.json";
if (in_array($argv[1], ['grant-create', 'read-only'], true)) {
    $row = json_decode(file_get_contents($record), flags: JSON_THROW_ON_ERROR)[0];
    $server = Server::where('uuid', $row->uuid)->where('node_id', $cfg->node)->sole();
    $permissions = ['file.read', 'file.read-content', 'websocket.connect'];
    if ($argv[1] === 'grant-create') {
        $permissions[] = 'file.create';
    }
    $server->subusers()->where('user_id', User::where('username', 'fixtureviewer')->sole()->id)
        ->sole()->update(['permissions' => $permissions]);
    return;
}
if ($argv[1] === 'cleanup') {
    foreach (json_decode(file_get_contents($record)) as $row) {
        $server = Server::where('uuid', $row->uuid)->where('node_id', $cfg->node)->first();
        if ($server) {
            app(ServerDeletionService::class)->handle($server);
        }
        Allocation::whereKey($row->allocation)->whereNull('server_id')->delete();
    }
    unlink($record);
    return;
}
if ($argv[1] !== 'create' || file_exists($record)) {
    throw new RuntimeException('Clean up the existing file fixture first.');
}
$rows = [];
foreach ([25571, 25572] as $port) {
    $a = Allocation::factory()->create(['node_id' => $cfg->node, 'ip' => '127.0.0.1', 'port' => $port]);
    try {
        $s = app(ServerCreationService::class)->handle(['name' => "File fixture $port", 'node_id' => $cfg->node,
            'owner_id' => $cfg->owner, 'egg_id' => $cfg->egg, 'skip_scripts' => true, 'memory' => 192,
            'cpu' => 25, 'disk' => 0, 'io' => 500, 'swap' => 0, 'allocation_id' => $a->id]);
    } catch (Throwable $e) {
        $a->delete();
        throw $e;
    }
    $rows[] = ['uuid' => $s->uuid, 'short' => $s->uuid_short, 'allocation' => $a->id];
    file_put_contents($record, json_encode($rows, JSON_THROW_ON_ERROR));
    if ($port === 25571) {
        $s->subusers()->create(['user_id' => User::where('username', 'fixtureviewer')->sole()->id,
            'permissions' => ['file.read', 'file.read-content', 'websocket.connect']]);
    }
}
