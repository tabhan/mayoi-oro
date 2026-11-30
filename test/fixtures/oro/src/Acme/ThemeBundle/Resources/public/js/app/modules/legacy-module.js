define([
    'acme-lib/slider',
    'text!acmetheme/templates/banner.html',
    'acmetheme/js/missing'
], function(slider, html) {
    'use strict';

    var Banner = require('acme-banner');
    return {slider: slider, html: html, Banner: Banner};
});
