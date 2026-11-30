<?php

namespace Acme\TransBundle\Provider;

class Labels
{
    #[ConfigField(defaultValues: ['entity' => ['label' => 'acme.trans.quoted.key']])]
    private $name;

    public function all($translator): array
    {
        return [
            $translator->trans('acme.trans.dotted.label'),
            $translator->trans('acme.trans.shared.title', ['%a%' => [1, 2]], 'validators'),
            $translator->trans('acme.trans.shared.title'),
            'label' => 'acme.trans.mixed.label',
        ];
    }
}
