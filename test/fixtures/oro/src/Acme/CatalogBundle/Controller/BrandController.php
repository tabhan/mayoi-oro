<?php

namespace Acme\CatalogBundle\Controller;

use Acme\CatalogBundle\Entity\Brand;
use Oro\Bundle\SecurityBundle\Attribute\Acl;
use Symfony\Bridge\Twig\Attribute\Template;
use Symfony\Component\Routing\Attribute\Route;

class BrandController
{
    #[Route('/brand/{id}', name: 'acme_catalog_brand_view')]
    #[Template('@AcmeCatalog/Brand/view.html.twig')]
    #[Acl(id: 'acme_catalog_brand_view', type: 'entity', class: Brand::class, permission: 'VIEW')]
    public function viewAction(): array
    {
        return ['logo' => 'bundles/acmecatalog/img/brand.svg', 'missing' => 'bundles/acmecatalog/img/none.svg'];
    }

    #[Route('/brand/update/{id}', name: 'acme_catalog_brand_update')]
    #[Template('@AcmeCatalog/Brand/update.html.twig')]
    public function updateAction(): array
    {
        return [];
    }
}
