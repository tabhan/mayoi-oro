<?php

namespace Fixture\App;

use Acme\Lib\Tool;
use Fixture\Lib\Greeter;

class Main
{
    public function handle(): string
    {
        $greeter = new Greeter();
        $tool = new Tool();
        $tool->run();
        return $greeter->greet("world");
    }

    public function broken(): void
    {
        undefined_function_xyz();
    }
}
