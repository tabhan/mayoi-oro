<?php

namespace App\Controller\Shop;

use Symfony\Bridge\Twig\Attribute\Template;

class CartController
{
    #[Template]
    public function showItem(): array
    {
        return [];
    }

    #[Template('shop/cart/list.html.twig')]
    public function list(): array
    {
        return [];
    }

    public function mail($kernel): void
    {
        $this->render('@AcmeDemo/mail.html.twig');
        $kernel->locateResource('@AcmeDemoBundle/Resources/config/services.xml');
        $kernel->locateResource('@AcmeDemoBundle/Resources/views/mail.html.twig');
    }
}
