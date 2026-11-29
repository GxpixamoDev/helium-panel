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
$record="$lab/second-node.json";
$gateway="$lab/second-gateway.json";
$main=json_decode(file_get_contents("$lab/operations.json"), true, flags: JSON_THROW_ON_ERROR);
if ($argv[1] === 'enroll') {
    if (file_exists($record)) {throw new RuntimeException('Existing test enrollment');}
    $node=App\Models\Node::factory()->create(['name'=>'Second native test node','fqdn'=>'127.0.0.1','scheme'=>'http','daemon_connect'=>18882,'daemon_listen'=>8081]);
    $a=Allocation::factory()->create(['node_id'=>$node->id,'ip'=>'127.0.0.1','port'=>25575]);
    file_put_contents($record,json_encode(['node'=>$node->id,'allocation'=>$a->id]));
    $config=json_decode(file_get_contents("$lab/node.json"),true,flags: JSON_THROW_ON_ERROR);
    $config['TokenID']=$node->daemon_token_id;
    $config['Token']=$node->daemon_token;
    $config['Audience']=$node->getConnectionAddress();
    file_put_contents($gateway,json_encode($config,JSON_THROW_ON_ERROR));
    return;
}
$r=json_decode(file_get_contents($record),true,flags: JSON_THROW_ON_ERROR);
$node=App\Models\Node::findOrFail($r['node']);
if ($argv[1] === 'cleanup') {
    if(isset($r['server']) && ($s=Server::where('uuid',$r['server'])->first())) {app(ServerDeletionService::class)->handle($s);}
    Allocation::whereKey($r['allocation'])->whereNull('server_id')->delete();
    $node->delete();unlink($record);unlink($gateway);return;
}
if ($argv[1] !== 'start' || isset($r['server'])) {throw new RuntimeException('Unexpected second node state');}
$s=app(ServerCreationService::class)->handle(['name'=>'Second node Luanti','owner_id'=>$cfg->owner,'egg_id'=>$main['egg'],'node_id'=>$node->id,'allocation_id'=>$r['allocation'],'skip_scripts'=>true,'memory'=>192,'io'=>500,'cpu'=>25,'disk'=>32,'swap'=>0]);
$r['server']=$s->uuid;file_put_contents($record,json_encode($r));
app(App\Repositories\Daemon\DaemonServerRepository::class)->setServer($s)->power('start')->throw();
