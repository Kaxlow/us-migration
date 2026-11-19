import {esc} from '../shared.js';
import {resultTable} from './components.js';

const outcomes = [
  ['net', 'Net direction', 'Net migration'],
  ['inflow', 'Inflow intensity', 'Inflow'],
  ['outflow', 'Outflow intensity', 'Outflow'],
];
const signed = (value, digits=2) => (value > 0 ? '+' : '') + value.toFixed(digits);
const percent = value => (100 * value).toFixed(2) + '%';

function classificationComparisons(findings) {
  const rows = [];
  for (const [key, label] of outcomes) {
    for (const [model, topic] of [['Logistic regression', 'regression'], ['AdaBoost', 'adaboost']]) {
      const task = findings[topic]?.tasks[key];
      if (!task) continue;
      rows.push([label, task.test_count, model, percent(task.accuracy), task.reference,
        percent(task.reference_accuracy), signed(100 * (task.accuracy - task.reference_accuracy)),
        signed(task.difference_correct, 0)]);
    }
  }
  if (!rows.length) return '';
  return `<h3>Head-to-head comparisons on held-out counties</h3>
    <p>Each row compares predictions for the same counties with the same class labels. A positive difference means the model in the third column classified more counties correctly. Inflow and outflow each have three intensity classes. Net direction has two classes, net inflow and net outflow.</p>
    ${resultTable(['Target', 'Test counties', 'Model', 'Accuracy', 'Comparator', 'Comparator accuracy', 'Difference (pp)', 'Difference (counties)'], rows)}`;
}

function researchFindings({regression, adaboost}) {
  const blocks = [];
  if (regression) {
    const {age_odds, education_odds, tasks, linear} = regression;
    blocks.push(`<article class="finding-block"><h3>Age, education, and net migration direction</h3>
      <p>Median age and education together added little predictive value. Mean validation macro-F1 changed by ${signed(tasks.net.cv_gain, 3)} for net direction, ${signed(tasks.inflow.cv_gain, 3)} for inflow intensity, and ${signed(tasks.outflow.cv_gain, 3)} for outflow intensity. Holding the other characteristics fixed, five years higher median age was associated with ${Math.round(100*(age_odds-1))}% higher fitted odds of net inflow versus net outflow. A five-percentage-point higher share of adults aged 25 or older with at least a bachelor’s degree was associated with ${Math.round(100*(1-education_odds))}% lower fitted odds.</p>
      <a href="#regression/section-results">Question 4 · Logistic regression results →</a></article>`);
    const rent = linear.net;
    blocks.push(`<article class="finding-block"><h3>Housing affordability across metro and nonmetro counties</h3>
      <p>Holding the home-value-to-income multiple fixed, a one-percentage-point increase in rent share changed the fitted net migration rate by ${signed(rent.rent_slope)} individuals per 1,000 residents in nonmetro counties and ${signed(rent.rent_slope + rent.rent_interaction)} in metro counties. At fixed rent share, a one-unit increase in the home-value multiple corresponded to changes of ${signed(rent.value_slope)} and ${signed(rent.value_slope + rent.value_interaction)}, respectively. Comparing changes over each predictor’s training interquartile range, home value had the larger fitted association in nonmetro counties and rent share had the larger association in metro counties for all three rates.</p>
      <a href="#regression/section-results">Question 6 · Affordability slopes and rate predictions →</a></article>`);
  }
  if (adaboost) {
    const {tasks} = adaboost;
    blocks.push(`<article class="finding-block"><h3>How much do hazards and weather add?</h3>
      <p>Environmental variables had modest predictive value for county migration in 2023. Adding FEMA declared incidents, precipitation, and temperature to the other county characteristics changed AdaBoost’s mean validation macro-F1 by ${signed(tasks.outflow.cv_gain, 3)} for outflow intensity, ${signed(tasks.inflow.cv_gain, 3)} for inflow intensity, and ${signed(tasks.net.cv_gain, 3)} for net direction.</p>
      <a href="#adaboost/section-results">Question 5 · AdaBoost results →</a></article>`);
  }
  return blocks.join('');
}

function rateResults(regression) {
  if (!regression) return '';
  const rows = outcomes.map(([key, , label]) => {
    const result = regression.linear[key];
    return [label, result.rmse.toFixed(2), result.r2.toFixed(3)];
  });
  return `<section class="section"><h2 id="section-rate-prediction">How closely do affordability models predict migration rates?</h2>
    <p>Root mean squared error (RMSE) measures error in individuals per 1,000 residents and gives greater weight to larger misses. R² compares squared prediction error with the variation around the test-set mean. An R² below zero indicates greater error than that reference.</p>
    ${resultTable(['2023 test outcome', 'RMSE per 1,000 residents', 'R²'], rows)}
    <p>The rate models assume constant affordability slopes within each metro group. The logistic models assume that predictors enter linearly on the log-odds scale. A model that allows slopes to change across the observed range might predict migration more accurately. Comparing performance on the same outcomes and county splits would test that possibility.</p>
    <p><a href="#regression/section-results">See each predicted rate against its observed value →</a></p></section>`;
}

export function findingsPreview(findings) {
  const blocks=[['clustering','County profiles','#clustering'],['pca','Characteristic dimensions','#pca']];
  return `<div class="findings-grid">${blocks.filter(([key])=>findings[key]).map(([key,title,href])=>`<article class="finding-card"><h3>${title}</h3><p>${esc(findings[key].conclusions[key==='clustering'?1:0])}</p><a href="${href}">Explore the evidence →</a></article>`).join('')}<article class="finding-card"><h3>Three views of movement</h3><p>Net migration describes the balance of arrivals and departures. Inflow and outflow reveal the amount of movement behind that balance.</p><a href="#data-prep-eda/section-eda-findings">Explore county patterns →</a></article></div>`;
}

export function render({findings:f,intro}) {
  const evidence=(key,title,href)=>f[key]?`<article class="finding-block"><h3>${title}</h3><p class="caption">${f[key].year} · ${f[key].counties.toLocaleString()} eligible counties</p>${f[key].conclusions.map(c=>`<p>${esc(c)}</p>`).join('')}<a href="${href}">Method, figures and downloads →</a></article>`:'';
  const rows=Object.entries(f.classification||{}).flatMap(([method,tasks])=>outcomes.filter(([key])=>tasks[key]).map(([outcome,label])=>{const t=tasks[outcome];return [label,method==='naive-bayes'?'Multinomial NB':'Decision tree',t.test_count,(t.model.accuracy*100).toFixed(1)+'%',(t.baseline.accuracy*100).toFixed(1)+'%',t.model.macro_f1.toFixed(3),t.baseline.macro_f1.toFixed(3)];}));
  return `<section class="section"><h2 id="section-findings">Findings across the analyses</h2><div class="prose"><p>County characteristics describe differences in migration patterns. The clearest common thread across clustering and PCA is two-way turnover: higher inflows and outflows can coexist with a small net balance. The evidence is descriptive and retrospective.</p>${f.consistentInput?'':`<p role="status">These exports use different input snapshots. Review the linked provenance before comparing analyses.</p>`}</div>${findingsPreview(f)}
  ${f.exploration?`<article class="finding-block"><h3>Movement across counties</h3><p>Exploration covers the longitudinal panel, while most characteristic comparisons use ${f.exploration.year} and ${f.exploration.counties.toLocaleString()} counties.</p>${[2,3,9].map(i=>`<p>${esc(f.exploration.captions[i])}</p>`).join('')}<a href="#data-prep-eda/section-eda-findings">Explore all ten charts →</a></article>`:''}
  ${evidence('clustering','County profiles and turnover','#clustering')}${evidence('pca','Dimensions of county characteristics','#pca')}${researchFindings(f)}</section>
  <section class="section"><h2 id="section-classification">Retrospective classification</h2>${classificationComparisons(f)}
  <h3>Part 3 models and their majority baselines</h3><p>Each baseline predicts the most frequent training class for its target. Macro-F1 gives each class equal weight.</p>${resultTable(['Outcome','Method','Test counties','Accuracy','Baseline accuracy','Macro-F1','Baseline F1'],rows)}<p><a href="#naivebayes">Naive Bayes</a> · <a href="#dectrees">Decision trees</a> · <a href="data/classification/question-9-results.csv" download>Part 3 results ↓</a></p></section>
  ${rateResults(f.regression)}
  <section class="section"><h2 id="section-limitations">What these results establish</h2><div class="prose"><p>Rates combine IRS-covered individuals with ACS population denominators. Source populations and reference periods differ. The longitudinal panel uses native geographic vintages, with state substitutes for Alaska and Connecticut. County-only analyses exclude those substitutes.</p><p>Clustering and PCA describe the full exploratory cohort. The supervised models use a random holdout from that same 2023 cohort. Nearby counties can share labor markets, weather, and migration corridors across the split. Testing future-year forecasts or transfer to new regions requires evaluation on later years or held-out geographic areas.</p>
  <p>Median age summarizes the middle of the county’s age distribution. Two counties with the same median can have different shares of young adults and retirees. FEMA declarations and annual weather summarize recorded conditions. They provide limited information about hazard intensity, unequal exposure within a county, and the timing of moves relative to an event.</p>
  <p>Affordability ratios combine county medians. A county’s median rent divided by its median household income describes its housing market. Measuring what individual renters spend requires income and housing costs for the same households. Overlapping ACS windows, inherited imputation, and correlated characteristics also limit how confidently these associations can explain why people moved.</p></div></section>
  <section class="section"><h2 id="section-future-work">Future work</h2><p>The outstanding questions identify where additional measurements or a different evaluation design would extend the 2023 results.</p><div class="questions">${intro.questions.filter(q=>q.status!=='addressed').map(q=>`<article class="question"><b>${q.id}</b><div><h3>${esc(q.text)}</h3><span class="question-status">${esc(q.status)}</span><p>${esc(q.gap)}</p></div></article>`).join('')}</div><p>Two planned analyses will extend the tree comparisons: <a href="#gradientboosting">Gradient boosting</a> and <a href="#xgboost">XGBoost</a>.</p></section>`;
}
export function init() {}
