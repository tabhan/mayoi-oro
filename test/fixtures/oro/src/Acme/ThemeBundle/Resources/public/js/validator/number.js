import $ from 'jquery';
import localeSettings from 'acmetheme/js/locale-settings';
import BannerView from 'acmetheme/js/app/views/banner-view';

const numberFormats = localeSettings.getNumberFormats('decimal');
const view = new BannerView({el: $('body'), formats: numberFormats});
export default view;
