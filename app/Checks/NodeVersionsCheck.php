<?php

namespace App\Checks;

use App\Models\Node;
use Spatie\Health\Checks\Check;
use Spatie\Health\Checks\Result;
use Spatie\Health\Enums\Status;

class NodeVersionsCheck extends Check
{
    public function run(): Result
    {
        $all = Node::all();

        if ($all->isEmpty()) {
            $result = Result::make()
                ->notificationMessage(trans('admin/health.results.nodeversions.no_nodes_created'))
                ->shortSummary(trans('admin/health.results.nodeversions.no_nodes'));
            $result->status = Status::skipped();

            return $result;
        }

        $versions = $all
            ->map(fn (Node $node) => $node->systemInformation())
            ->reject(fn (array $info) => isset($info['exception']))
            ->pluck('version')
            ->filter();

        $min = config('panel.native_agent_version');
        $incompatible = $versions->filter(fn (string $version) => version_compare($version, $min, '<'))->count();

        $all = $all->count();
        $unreachable = $all - $versions->count();

        $result = Result::make()
            ->meta([
                'all' => $all,
                'outdated' => $incompatible,
                'unreachable' => $unreachable,
                'incompatible' => $incompatible,
                'latestVersion' => $min,
                'minVersion' => $min,
            ]);

        if ($incompatible > 0) {
            return $result
                ->shortSummary(trans('admin/health.results.nodeversions.incompatible', ['incompatible' => $incompatible, 'all' => $all]))
                ->failed(trans('admin/health.results.nodeversions.failed_incompatible', ['incompatible' => $incompatible, 'all' => $all, 'min' => $min]));
        }

        if ($unreachable > 0) {
            $message = trans('admin/health.results.nodeversions.unreachable', ['count' => $unreachable, 'all' => $all]);

            return $result->shortSummary($message)->warning($message);
        }

        return $result
            ->shortSummary(trans('admin/health.results.nodeversions.all_up_to_date'))
            ->ok(trans('admin/health.results.nodeversions.ok'));
    }
}
