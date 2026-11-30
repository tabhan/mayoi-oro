<?php

namespace Acme\ConfigBundle\Provider;

class ConfigProvider
{
    public function isEnabled(): bool
    {
        if (!$this->featureChecker->isFeatureEnabled('acme_feature')) {
            return false;
        }
        $this->container->get('acme_config.placeholder.filter');
        $this->configManager->get('acme_config.unknown');

        return (bool) $this->configManager->get('acme_config.enabled');
    }
}
