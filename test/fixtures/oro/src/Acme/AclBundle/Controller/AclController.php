<?php

namespace Acme\AclBundle\Controller;

use Oro\Bundle\SecurityBundle\Attribute\Acl;
use Oro\Bundle\SecurityBundle\Attribute\AclAncestor;
use Oro\Bundle\UserBundle\Entity\User;
use Symfony\Component\Routing\Attribute\Route;

#[Route('/acl')]
class AclController
{
    #[Route('/view', name: 'acme_acl_view_route')]
    #[Acl(id: 'acme_acl_attr', type: 'entity', class: User::class, permission: 'VIEW')]
    public function viewAction()
    {
    }

    #[Route('/manage', name: 'acme_acl_manage_route')]
    #[Acl(
        id: 'acme_acl_both',
        type: 'action',
        group_name: ''
    )]
    public function manageAction()
    {
    }

    #[Route('/other', name: 'acme_acl_other_route')]
    #[AclAncestor('acme_acl_attr')]
    public function otherAction()
    {
        $this->isGranted('acme_acl_attr', $this);
        $this->isGranted('VIEW', $this);
        return 'acme_acl_attr';
    }
}
