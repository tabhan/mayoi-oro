<?php

namespace Acme\CatalogBundle\Entity;

use Acme\CatalogBundle\Entity\Repository\BrandRepository;
use Doctrine\ORM\Mapping as ORM;
use Oro\Bundle\EntityConfigBundle\Metadata\Attribute\Config;

#[ORM\Entity(repositoryClass: BrandRepository::class)]
#[ORM\Table(name: 'acme_catalog_brand')]
#[Config(
    routeName: 'acme_catalog_brand_index',
    routeView: 'acme_catalog_brand_view',
    defaultValues: [
        'entity' => ['icon' => 'fa-briefcase'],
        'ownership' => ['owner_type' => 'ORGANIZATION', 'owner_field_name' => 'organization'],
        'security' => ['type' => 'ACL', 'group_name' => ''],
    ]
)]
class Brand
{
}
