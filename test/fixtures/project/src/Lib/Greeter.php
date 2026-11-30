<?php

namespace Fixture\Lib;

class Greeter
{
    /** Says hello to someone. */
    public function greet(string $name): string
    {
        return "Hello, " . $name;
    }
}
