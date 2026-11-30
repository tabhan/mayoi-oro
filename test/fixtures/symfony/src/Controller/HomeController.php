<?php

namespace App\Controller;

use Symfony\Component\Routing\Attribute\Route;

class HomeController
{
    #[Route('/', name: 'app_home')]
    public function index($container): void
    {
        $container->get('app.newsletter');
        $container->getParameter('app.sender');
        $this->redirectToRoute('admin_dashboard_index');
        $this->generateUrl('acme_hello');
    }

    public function legacy(): void
    {
        $this->render('home/index.html.twig');
    }
}
