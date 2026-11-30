<?php

namespace Acme\DemoBundle\Controller;

class NoticeController
{
    /**
     * @Template()
     */
    public function listAction(): array
    {
        return [];
    }

    public function send(): void
    {
        $this->renderView('@AcmeDemo/mail.html.twig');
    }
}
