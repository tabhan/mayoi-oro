<?php

namespace Acme\ShopBundle\Provider;

class OperationProvider
{
    public function names(): array
    {
        return ['acme_shop_clone', 'acme_shop_group', 'DELETE', 'unknown_op'];
    }
}
