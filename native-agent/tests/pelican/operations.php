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
$path = "$lab/operations.json";
$rows = is_file($path) ? json_decode(file_get_contents($path), true, flags: JSON_THROW_ON_ERROR) : [];
$write = function () use (&$rows, $path) { file_put_contents($path, json_encode($rows, JSON_THROW_ON_ERROR)); };
if ($argv[1] === 'create') {
    if ($rows) { throw new RuntimeException('Fixture already exists'); }
    $egg = App\Models\Egg::factory()->create(['name'=>'Native Luanti test', 'docker_images'=>['Luanti'=>'helium/luanti:5'], 'startup_commands'=>['Default'=>'luantiserver --gameid minetest --port {{SERVER_PORT}}'], 'config_stop'=>'/shutdown', 'config_startup'=>'{"done":"listening"}']);
    $rows['egg'] = $egg->id;
    $write();
    foreach (['java'=>25574, 'luanti'=>25575, 'extra'=>25576] as $key=>$port) {
        $a = Allocation::factory()->create(['node_id'=>$cfg->node, 'ip'=>'127.0.0.1', 'port'=>$port]);
        $rows['allocations'][$key] = $a->id;
        $write();
        if ($key === 'extra') { continue; }
        $s = app(ServerCreationService::class)->handle(['name'=>"Helium operations $key", 'node_id'=>$cfg->node, 'owner_id'=>$cfg->owner,'egg_id'=>$key === 'java' ? $cfg->egg : $egg->id, 'skip_scripts'=>true,'memory'=>192,'cpu'=>25,'disk'=>32,'io'=>500,'swap'=>0,'allocation_id'=>$a->id,'allocation_limit'=>2,'backup_limit'=>5]);
        $rows['servers'][$key] = $s->uuid;
        $write();
    }
    return;
}
if ($argv[1] === 'cleanup') {
    foreach ($rows['servers'] ?? [] as $id) {
        if ($s = Server::where('uuid', $id)->first()) { app(ServerDeletionService::class)->handle($s); }
    }
    Allocation::whereIn('id',$rows['allocations'] ?? [])->whereNull('server_id')->delete();
    App\Models\Egg::whereKey($rows['egg'])->delete();
    unlink($path);
    return;
}
$s = Server::where('uuid',$rows['servers'][$argv[2] ?? 'java'])->sole();
$repo = app(App\Repositories\Daemon\DaemonServerRepository::class)->setServer($s);
switch ($argv[1]) {
    case 'prepare':
        $host = App\Models\BackupHost::firstOrCreate(['schema'=>'wings'], ['name'=>'Native local test', 'configuration'=>[]]);
        $s->node->backupHosts()->syncWithoutDetaching([$host->id]);
        $s->subusers()->updateOrCreate(['user_id'=>User::where('username','fixtureviewer')->sole()->id], ['permissions'=>['backup.read','websocket.connect']]);
        echo $s->uuid_short.PHP_EOL;
        break;
    case 'schedule':
        $schedule=$s->schedules()->create(['name'=>'Native scheduler smoke test','cron_minute'=>'*','next_run_at'=>now()->subMinute()]);
        try {
            foreach ([['power','start'], ['command','scheduled-echo-'.$schedule->id], ['backup','*.skip']] as $n=>[$action,$payload]) {
                $schedule->tasks()->create(['action'=>$action,'payload'=>$payload,'sequence_id'=>$n+1,'time_offset'=>0]);
            }
            // Start before the due tick so that stdin is ready when the command task runs.
            $repo->power('start')->throw();
            sleep(3);
            $before=$s->backups()->where('is_scheduled',true)->count();
            Illuminate\Support\Facades\Artisan::call('p:schedule:process');
            for ($i=0;$i<40;$i++) {
                $done=$s->backups()->where('is_scheduled',true)->where('is_successful',true)->count();
                if ($done>$before && $schedule->refresh()->last_run_at && !$schedule->is_processing) {
                    echo "Scheduled power, console command and backup completed (scheduled-echo-$schedule->id)".PHP_EOL;
                    break;
                }
                sleep(1);
            }
            if ($i===40) { throw new RuntimeException('Schedule did not finish'); }
        } finally { $schedule->delete(); }
        break;
    case 'backup':
        echo app(App\Services\Backups\InitiateBackupService::class)->setIgnoredFiles(['*.skip'])->handle($s,'Native archive test')->uuid.PHP_EOL;
        break;
    case 'start': case 'stop': case 'restart': $repo->power($argv[1])->throw(); break;
    case 'edit': case 'unassign':
        app(App\Services\Servers\BuildModificationService::class)->handle($s, ['memory'=>160,'cpu'=>20,'io'=>300,'disk'=>24,'allocation_limit'=>2,'backup_limit'=>5, ($argv[1] === 'edit' ? 'add_allocations' : 'remove_allocations')=>[$rows['allocations']['extra']]]);
        break;
    default: throw new RuntimeException('Unknown operation');
}
