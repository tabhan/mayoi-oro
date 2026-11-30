<?php

namespace Acme\ConfigBundle\Controller;

use Oro\Bundle\SecurityBundle\Attribute\Acl;

class ConfigController
{
    #[Acl(id: 'acme_config_edit', type: 'action', category: 'acme_settings')]
    public function editAction()
    {
    }
}
