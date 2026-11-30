<?php

namespace Symfony\Component\DependencyInjection\Loader\Configurator;

return static function (ContainerConfigurator $container): void {
    $services = $container->services();
    $services->set('acme.transport', \stdClass::class)
        ->args([service('logger'), param('acme.mailer.class')]);
    $services->alias('acme.transport_alias', 'acme.transport');
};
