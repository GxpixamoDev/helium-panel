<?php

// Invoked by the system installer as www-data. stdout is the private gateway config.
use App\Models\Allocation;
use App\Models\BackupHost;
use App\Models\Egg;
use App\Models\Node;
use App\Models\User;
use App\Services\Eggs\Sharing\EggImporterService;
use App\Services\Users\UserCreationService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;

require dirname(__DIR__, 2) . '/vendor/autoload.php';
$app = require dirname(__DIR__, 2) . '/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
[$script, $host, $scheme, $gameIp, $email] = $argv;
$password = rtrim(stream_get_contents(STDIN), "\r\n");
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || !filter_var($gameIp, FILTER_VALIDATE_IP)) {
    throw new InvalidArgumentException('Invalid email or allocation address');
}

$node = DB::transaction(function () use ($host, $scheme, $gameIp, $email, $password) {
    if (!User::exists()) {
        if (strlen($password) < 12) {
            throw new InvalidArgumentException('Use an administrator password of at least 12 characters.');
        }
        config(['panel.email.send_account_created_notification' => false]);
        app(UserCreationService::class)->handle(['email' => $email, 'username' => 'admin', 'password' => $password, 'root_admin' => true]);
    }
    $node = Node::firstOrCreate(['fqdn' => $host, 'daemon_connect' => 8443], [
        'name' => 'Helium local node', 'scheme' => $scheme, 'behind_proxy' => $scheme === 'https',
        'daemon_listen' => $scheme === 'https' ? 8081 : 8443, 'daemon_base' => '/var/lib/helium-data',
    ]);
    for ($port = 25565; $port <= 25568; $port++) {
        Allocation::firstOrCreate(['node_id' => $node->id, 'ip' => $gameIp, 'port' => $port]);
    }
    $backupHost = BackupHost::firstOrCreate(['name' => 'Helium local backups', 'schema' => 'wings']);
    $node->backupHosts()->syncWithoutDetaching([$backupHost->id]);
    if (!Egg::where('uuid', '9ac39f3d-0c34-4d93-8174-c52ab9e6c57b')->exists()) {
        $egg = app(EggImporterService::class)->fromContent(file_get_contents(__DIR__ . '/vanilla.yaml'));
        $egg->update(['docker_images' => ['Native Java 21' => 'ghcr.io/pelican-eggs/yolks:java_21']]);
        $egg->variables()->where('env_variable', 'VANILLA_VERSION')->update(['default_value' => '1.21.1']);
    }
    if (!Egg::where('uuid', '591145c7-2dfb-44a2-9d8e-f578144901bf')->exists()) {
        app(EggImporterService::class)->fromContent(file_get_contents(__DIR__ . '/luanti.yaml'));
    }

    return $node;
});
echo json_encode($node->getNativeConfiguration(false), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
