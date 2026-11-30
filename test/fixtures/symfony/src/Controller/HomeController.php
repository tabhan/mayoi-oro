<?php

namespace App\Controller;

class HomeController
{
    public function index($container): void
    {
        $container->get('app.newsletter');
        $container->getParameter('app.sender');
    }
}
