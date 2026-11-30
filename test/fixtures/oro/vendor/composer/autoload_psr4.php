<?php

$vendorDir = dirname(__DIR__);
$baseDir = dirname($vendorDir);

return array(
    'Oro\\' => array($vendorDir . '/oro/platform/src/Oro'),
    'Acme\\' => array($baseDir . '/src/Acme'),
);
