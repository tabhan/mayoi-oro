<?php

namespace App\Twig;

use Twig\Extension\AbstractExtension;
use Twig\TwigFilter;
use Twig\TwigFunction;
use Twig\TwigTest;

class AppExtension extends AbstractExtension
{
    public function getFunctions(): array
    {
        return [new TwigFunction('greet', [$this, 'greet'])];
    }

    public function getFilters(): array
    {
        return [new TwigFilter('shout', $this->shout(...))];
    }

    public function getTests(): array
    {
        return [new TwigTest('odd_number', 'is_odd_number')];
    }

    public function greet(string $who): string
    {
        return 'Hi ' . $who;
    }

    public function shout(string $s): string
    {
        return strtoupper($s);
    }
}
