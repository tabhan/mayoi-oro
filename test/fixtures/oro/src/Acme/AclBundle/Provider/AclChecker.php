<?php

namespace Acme\AclBundle\Provider;

class AclChecker
{
    public function check($checker): array
    {
        return [$checker->isGranted('acme_acl_manage'), 'acme_acl_manage'];
    }
}
