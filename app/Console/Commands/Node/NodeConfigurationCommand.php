<?php

namespace App\Console\Commands\Node;

use App\Models\Node;
use Illuminate\Console\Command;
use Symfony\Component\Yaml\Yaml;

class NodeConfigurationCommand extends Command
{
    protected $signature = 'p:node:configuration
                            {node : The ID or UUID of the node to return the configuration for.}
                            {--format=json : The output format. Options are "yaml" and "json".}';

    protected $description = 'Displays the configuration for the specified node.';

    public function handle(): int
    {
        $column = ctype_digit((string) $this->argument('node')) ? 'id' : 'uuid';

        /** @var Node $node */
        $node = Node::query()->where($column, $this->argument('node'))->firstOr(function () {
            $this->error(trans('commands.node_config.error_not_exist'));

            exit(1);
        });

        $format = $this->option('format');
        if (!in_array($format, ['yaml', 'yml', 'json'])) {
            $this->error(trans('commands.node_config.error_invalid_format'));

            return 1;
        }

        if ($format === 'json') {
            $this->output->write(json_encode($node->getNativeConfiguration(false), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
        } else {
            $this->output->write(Yaml::dump($node->getNativeConfiguration(false)));
        }

        $this->output->newLine();

        return 0;
    }
}
