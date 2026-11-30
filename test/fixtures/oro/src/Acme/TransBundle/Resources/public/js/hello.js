import _ from 'underscore';
import __ from 'orotranslation/js/translator';

export default {
    hello: __('acme.trans.js.hello'),
    flow: _.__('acme.trans.flow.label'),
    title: __('acme.trans.shared.title'),
    plain: 'acme.trans.js.hello'
};
