<?php

namespace App\Controller\Admin;

use Symfony\Component\Routing\Attribute\Route;

#[Route('/dashboard', name: 'dashboard_')]
class DashboardController
{
    #[Route('/', name: 'index', methods: ['GET'])]
    public function index(): void
    {
    }

    #[Route(path: '/stats')]
    public function stats(): void
    {
    }
}
