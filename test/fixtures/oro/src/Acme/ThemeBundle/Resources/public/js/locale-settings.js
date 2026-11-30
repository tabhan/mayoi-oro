import _ from 'underscore';

/**
 * Locale settings
 */
const localeSettings = {
    defaults: {
        locale: 'en_US'
    },

    getLocale: function() {
        return this.defaults.locale;
    },

    getNumberFormats: function(style) {
        return _.result(this.defaults, style);
    }
};

export default localeSettings;
