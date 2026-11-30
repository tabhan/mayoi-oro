import BannerComponent from 'acmetheme/js/app/components/banner-component';
import slider from 'acme-slider';
import template from 'tpl-loader!acmetheme/templates/banner.html';
import helper from './banner-helper';
import routing from 'routing';

const url = routing.generate('acme_shop_list', {page: 1});
const grid = 'acme-shop-grid';

export default {BannerComponent, slider, template, helper, url, grid};
