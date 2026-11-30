<?php

namespace Acme\ShopBundle\Controller;

use Symfony\Component\Routing\Attribute\Route;

#[Route('/shop')]
class ShopController
{
    #[Route('/list', name: 'acme_shop_list')]
    public function listAction()
    {
    }
}
