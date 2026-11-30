<?php

namespace Acme\ApiBundle\Entity;

use Oro\Bundle\UserBundle\Entity\User;

abstract class BaseEntity
{
    #[ORM\ManyToOne(targetEntity: User::class)]
    protected ?User $owner = null;
}
