import {esc} from '../shared.js';
export function render(title='Analysis') {
  return `<section class="section"><h2 id="section-overview">Planned analysis</h2><div class="prose"><h3>Classifying migration outcomes</h3><p>${esc(title)} is a planned extension of the tree-based migration classifiers. The <a href="#adaboost/section-results">AdaBoost results</a> compare boosted stumps with individual trees on held-out 2023 counties.</p><h3>Predicting migration rates</h3><p>The <a href="#regression/section-results">regression results</a> also measure error when predicting 2023 migration rates from housing affordability. Testing future-year forecasts requires predictors available at the forecast date and evaluation on later years.</p><p><a href="#conclusion/section-future-work">Read the remaining research questions →</a></p></div></section>`;
}
export function init(){}
