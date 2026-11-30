<?php

namespace Acme\FlowBundle\Provider;

class FlowProvider
{
    public function name(): string
    {
        return 'order_flow';
    }

    public function other(): string
    {
        return 'closed';
    }
}
