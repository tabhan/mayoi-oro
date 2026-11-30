<?php

namespace Acme\ApiBundle\Entity;

class OrderItem
{
    protected ?string $sku = null;

    /** @var Order */
    protected $order;
}
