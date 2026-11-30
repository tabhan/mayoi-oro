<?php

namespace Acme\ConfigBundle\Placeholder;

class Filter
{
    public function isApplicable($entity): bool
    {
        return true;
    }

    public function buildForm(): void
    {
    }
}
