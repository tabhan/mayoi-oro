<?php

namespace Acme\ConfigBundle\DependencyInjection;

use Oro\Bundle\ConfigBundle\DependencyInjection\SettingsBuilder;
use Symfony\Component\Config\Definition\Builder\TreeBuilder;
use Symfony\Component\Config\Definition\ConfigurationInterface;

class Configuration implements ConfigurationInterface
{
    public const ROOT_NAME = 'acme_config';
    public const string LIMIT = 'limit';

    public function getConfigTreeBuilder(): TreeBuilder
    {
        $treeBuilder = new TreeBuilder(self::ROOT_NAME);
        $rootNode = $treeBuilder->getRootNode();

        SettingsBuilder::append(
            $rootNode,
            [
                // 'commented' => ['value' => 1],
                'enabled' => ['value' => true, 'type' => 'boolean'],
                self::LIMIT => ['value' => ['max' => 10, 'min' => strlen('a, b')]],
                'hidden_setting' => ['value' => null],
            ]
        );

        return $treeBuilder;
    }
}
