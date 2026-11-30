<?php

namespace Acme\CatalogBundle\Controller\Frontend;

use Oro\Bundle\LayoutBundle\Attribute\Layout;
use Symfony\Component\Routing\Attribute\Route;

class BrandController
{
    #[Route('/brands/{id}', name: 'acme_catalog_frontend_brand_view')]
    #[Layout(vars: ['brand'])]
    public function viewAction(): array
    {
        return ['layout' => Layout::class];
    }

    #[Route('/brands', name: 'acme_catalog_frontend_brand_index')]
    #[Layout]
    public function indexAction(): array
    {
        return [];
    }

    #[Route('/brands/preview', name: 'acme_catalog_frontend_brand_preview')]
    #[Layout(
        action: 'acme_catalog_frontend_brand_view'
    )]
    public function previewAction(): array
    {
        return [];
    }
}
