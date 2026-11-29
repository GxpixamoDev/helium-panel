<?php

// Test fixture for a disposable, seeded SQLite Panel with its dev dependencies.
use App\Models\Allocation;
use App\Models\Egg;
use App\Models\Node;
use App\Models\Role;
use App\Models\Server;
use App\Models\User;
use App\Services\Subusers\SubuserDeletionService;
use Illuminate\Contracts\Console\Kernel;

umask(0077);
$panel = realpath(getenv('PANEL_DIR'));
$lab = realpath(getenv('HELIUM_TEST_DIR'));
require "$panel/vendor/autoload.php";
$app = require "$panel/bootstrap/app.php";
$app->make(Kernel::class)->bootstrap();
if (!$app->environment('local', 'testing') || config('database.default') !== 'sqlite') {
    throw new RuntimeException('Expected a disposable local SQLite Panel.');
}

if ($argv[1] === 'init') {
    $cfg = json_decode(file_get_contents("$lab/node.json"), flags: JSON_THROW_ON_ERROR);
    $password = bin2hex(random_bytes(24));
    $admin = User::factory()->create(['email' => 'admin@fixture.test', 'username' => 'fixtureadmin', 'password' => bcrypt($password)]);
    $admin->syncRoles(Role::getRootAdmin());
    User::factory()->create(['email' => 'viewer@fixture.test', 'username' => 'fixtureviewer', 'password' => bcrypt($password)]);
    $node = Node::factory()->create([
        'name' => 'Native fixture node', 'fqdn' => parse_url($cfg->Audience, PHP_URL_HOST),
        'scheme' => parse_url($cfg->Audience, PHP_URL_SCHEME), 'daemon_connect' => parse_url($cfg->Audience, PHP_URL_PORT),
    ]);
    $node->forceFill(['daemon_token_id' => $cfg->TokenID, 'daemon_token' => $cfg->Token])->saveQuietly();
    $egg = Egg::factory()->create(['name' => 'Helium Java Fixture', 'docker_images' => ['Java fixture' => 'helium/java-fixture:1'],
        'startup_commands' => ['Default' => 'java Fixture'], 'config_startup' => '{"done":"ready"}', 'config_stop' => 'stop']);
    $allocation = Allocation::factory()->create(['node_id' => $node->id, 'ip' => '127.0.0.1', 'port' => 25570]);
    file_put_contents("$lab/fixture.json", json_encode(['password' => $password, 'node' => $node->id, 'egg' => $egg->id,
        'owner' => $admin->id, 'allocation' => $allocation->id], JSON_THROW_ON_ERROR));
    return;
}
$cfg = json_decode(file_get_contents("$lab/fixture.json"), flags: JSON_THROW_ON_ERROR);
if ($argv[1] === 'verify-delete') {
    $record = json_decode(file_get_contents("$lab/record.json"), flags: JSON_THROW_ON_ERROR);
    if (Server::where('uuid', $record->uuid)->exists() || Allocation::findOrFail($cfg->allocation)->server_id !== null) {
        throw new RuntimeException('Panel deletion did not release the server and allocation.');
    }
    return;
}
$s = Server::where('name', 'Phase 3 Java')->where('node_id', $cfg->node)->sole();
$v = User::where('username', 'fixtureviewer')->sole();
if ($argv[1] === 'viewer') {
    $s->subusers()->firstOrCreate(['user_id' => $v->id], ['permissions' => ['websocket.connect']]);
    file_put_contents("$lab/record.json", json_encode(['id' => $s->id, 'uuid' => $s->uuid, 'short' => $s->uuid_short], JSON_THROW_ON_ERROR));
} elseif ($argv[1] === 'revoke') {
    app(SubuserDeletionService::class)->handle($s->subusers()->where('user_id', $v->id)->sole(), $s);
} else {
    throw new RuntimeException('Unknown fixture command.');
}
