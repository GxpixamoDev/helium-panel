<?php

use App\Checks\NodeVersionsCheck;
use App\Models\Node;
use App\Services\Helpers\SoftwareVersionService;
use Illuminate\Support\Facades\Http;
use Spatie\Health\Enums\Status;

beforeEach(function () {
    cache()->flush();
    config()->set('panel.wings.min_version', '1.0.0');
});

it('checks wings compatibility against the configured minimum', function (string $version, bool $expected) {
    expect(app(SoftwareVersionService::class)->isCompatibleWings($version))->toBe($expected);
})->with([
    'develop' => ['develop', true],
    'equal to minimum' => ['1.0.0', true],
    'newer patch' => ['1.0.1', true],
    'newer major' => ['2.0.0', true],
    'release candidate of minimum' => ['1.0.0-rc.3', true],
    'beta of minimum' => ['1.0.0-beta29', true],
    'build metadata on minimum' => ['1.0.0+abc', true],
    'prerelease of older' => ['0.9.0-rc.1', false],
    'older' => ['0.9.0', false],
]);

it('honours a config override of the minimum', function () {
    config()->set('panel.wings.min_version', '1.2.0');

    expect(app(SoftwareVersionService::class)->isCompatibleWings('1.1.9'))->toBeFalse()
        ->and(app(SoftwareVersionService::class)->isCompatibleWings('1.2.0'))->toBeTrue();
});

it('compares prereleases fully when the minimum is a prerelease', function (string $version, bool $expected) {
    config()->set('panel.wings.min_version', '1.0.0-rc.3');

    expect(app(SoftwareVersionService::class)->isCompatibleWings($version))->toBe($expected);
})->with([
    'older release candidate' => ['1.0.0-rc.1', false],
    'equal release candidate' => ['1.0.0-rc.3', true],
    'final release' => ['1.0.0', true],
]);

it('reports native version and connectivity status', function (array $versions, string $status) {
    config()->set('panel.native_agent_version', '0.7.0');
    $fakes = [];

    foreach ($versions as $version) {
        $node = Node::factory()->create();
        $fakes["$node->fqdn*"] = $version === null ? Http::response(null, 503) : Http::response(
            ['architecture' => 'amd64', 'cpu_count' => 1, 'kernel_version' => '6', 'os' => 'linux', 'version' => $version],
            headers: ['User-Agent' => "Helium Native/$version (id:$node->daemon_token_id)"],
        );
    }

    Http::fake($fakes);

    expect(app(NodeVersionsCheck::class)->run()->status)->toEqual(Status::from($status));
})->with([
    'current and newer' => [['0.7.0', '0.8.0'], 'ok'],
    'unreachable node' => [['0.7.0', null], 'warning'],
    'all unavailable' => [[null], 'warning'],
    'incompatible node' => [['0.6.0', null], 'failed'],
]);
