<?php

namespace Acme\ApiBundle\Entity;

use Doctrine\Common\Collections\Collection;
use Doctrine\ORM\Mapping as ORM;

class Order extends BaseEntity
{
    use TimestampTrait;

    #[ORM\Id]
    protected ?int $id = null;

    #[ORM\Column(type: 'string')]
    protected ?string $label = null;

    #[ORM\ManyToOne(targetEntity: Customer::class)]
    #[ORM\JoinColumn(name: 'customer_id')]
    protected $customer;

    /**
     * @var Collection<int, OrderItem>
     *
     * @ORM\OneToMany(targetEntity="OrderItem", mappedBy="order", cascade={"persist"})
     */
    protected $lineItems;

    public function setCustomer(Customer $customer): void
    {
        $this->customer = $customer;
    }

    public function getTotal(): float
    {
        return 0.0;
    }
}
