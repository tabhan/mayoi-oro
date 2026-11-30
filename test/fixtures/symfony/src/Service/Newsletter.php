<?php

namespace App\Service;

class Newsletter
{
    use LoggerTrait;

    public function setLogger($logger): void
    {
    }

    public static function create(): self
    {
        return new self();
    }
}
