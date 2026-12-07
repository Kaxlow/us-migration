import {rateTables} from './rate-results.js';
import {esc} from '../shared.js';
import {analysisFigure, analysisSection as section, conclusionProse as subsectionProse, resultDownload, resultTable} from './components.js?v=boosting-1';

const outcomes = {inflow:'Inflow intensity', outflow:'Outflow intensity', net:'Net direction'};
const asPercent = value => (100 * value).toFixed(2) + '%';

const paragraphs = items => `<div class="prose analysis-prose">${items.map(text => '<p>'+esc(text)+'</p>').join('')}</div>`;

function overview(topic, d) {
  const method = paragraphs(d.narrative.Overview.slice(1));
  const image = (name, caption) => analysisFigure(topic, name, caption);
  if (topic === 'xgboost') return method
    + image('tree-penalty','Adding two leaves shifts the cost upward. Moving farther from zero increases the cost of a leaf’s score in either direction.')
    + image('early-stopping','Net direction in the validation counties. The dot marks the lowest loss for the selected settings. The shaded interval shows the additional rounds observed after that minimum.')
    + '<p><a href="https://xgboost.readthedocs.io/en/stable/tutorials/model.html">XGBoost’s tree objective</a> · <a href="https://xgboost.readthedocs.io/en/stable/python/sklearn_estimator.html#early-stopping">Early stopping documentation</a></p>';
  return method
    + image('running-sum','Squared-error example. One shallow tree fits the residuals at six observations. Halving the learning rate moves each prediction halfway to the full update.')
    + image('negative-gradient','Binary classification example. At a predicted probability of 0.8, a county with observed net outflow needs a correction of −0.8. A county with net inflow needs +0.2.')
    + '<p><a href="https://scikit-learn.org/stable/modules/ensemble.html#gradient-boosting">Scikit-learn’s gradient boosting guide</a></p>';
}

function preparation(topic, d) {
  const {context:c} = d;
  const labels = ['Labeled county sample','Training set used to fit candidates','Validation set','Testing set'];
  const link = (file, label) => resultDownload(file, label, topic);
  const codes = topic === 'xgboost'
    ? '<h3>Turning class labels into numbers</h3><p>The predictor columns are already numeric. The following mapping converts the text targets before fitting XGBoost. Predictions are decoded for the confusion matrices.</p>'
      + resultTable(['Target','Original label','Integer supplied to XGBoost'],Object.entries(d.encodings).flatMap(([o,values])=>Object.entries(values).map(([label,code])=>[outcomes[o],label,code])))
      + '<pre><code>y = counties[outcome + "_class"].map(encodings[outcome])</code></pre>'
    : '<p>The predictors are all numeric. Scikit-learn accepts the text class labels directly.</p>';
  return paragraphs(d.narrative['Data Prep'])
    + resultTable(['Rate per 1,000','Low at or below','Medium at or below'],['inflow','outflow'].map(o=>[outcomes[o],...c.thresholds[o].map(n=>n.toFixed(3))]))
    + `<h3>Predictor columns</h3><p>${c.features.map(f=>'<code>'+esc(f)+'</code>').join(', ')}.</p>`
    + codes + '<p>'+link('modeling-data.csv','Full labeled data, predictor columns and split assignments')+' · '+link('context.json','Class definitions and provenance')+'</p>'
    + d.samples.map((s,i)=>`<h3>${labels[i]}</h3>` + analysisFigure(topic,s.images[0].replace('.png',''),`Five rows from the ${labels[i].toLowerCase()}, with two predictors and the three observed labels.`) + '<p>'+link(s.name+'.csv','Download the 20-row sample')+'</p>').join('');
}

function comparison(topic, d) {
  const multi = topic === 'xgboost', heading = multi ? 'Six classifiers on the same test counties' : 'Comparison with Part 4 AdaBoost';
  const rows = Object.entries(d.comparison).map(([name,counts])=>[name,...Object.keys(outcomes).map(o=>`${counts[o]} (${asPercent(counts[o]/d.tasks[o].test_count)})`)]);
  const margins = Object.entries(outcomes).map(([o,label])=>{
    const ranked = Object.entries(d.comparison).sort((a,b)=>b[1][o]-a[1][o]);
    const delta = ranked[0][1][o]-ranked[1][1][o];
    return `For ${label.toLowerCase()}, ${ranked[0][0]} led ${ranked[1][0]} by ${delta} ${delta===1?'county':'counties'} (${(100*delta/d.tasks[o].test_count).toFixed(2)} percentage points).`;
  });
  return `<h4 id="section-results-comparison">${heading}</h4><p>Each cell gives correct classifications and accuracy. Each column uses the same ${d.tasks.net.test_count} counties.</p><p>${margins.join(' ')}</p>`
    +resultTable(['Model', ...Object.values(outcomes)],rows);
}

function classificationResults(topic, d) {
  let html = paragraphs(d.narrative.Results) + '<h4>Validation choices</h4><p>The star marks the selected setting. Validation scores guided selection. Test accuracy below comes from the subsequent refit using all eligible training counties.</p>'
    +resultTable(['Outcome','Learning rate','Depth','Rounds','Validation accuracy','Test accuracy'],Object.entries(outcomes).map(([o,label])=>{
      const {selected:s,model} = d.tasks[o];
      return [label,s.rate,s.depth,s.rounds,asPercent(s.accuracy),asPercent(model.accuracy)];
    }));
  for(const [o,label] of Object.entries(outcomes)){
    const {model} = d.tasks[o];
    html += `<h4>${label}</h4>` + analysisFigure(topic,o+'-validation',`${label}. ${topic==='xgboost'?'Validation accuracy through each candidate’s stopping round.':'Validation error (one minus accuracy) as rounds are added.'}`)
      +analysisFigure(topic,o+'-confusion',`${label}, held-out accuracy ${asPercent(model.accuracy)}. Rows show observed classes and columns show predictions. The left panel counts counties and the right shows shares of each observed class.`)
      +'<details><summary>Read confusion counts</summary>'+resultTable(['Actual / predicted',...model.classes],model.confusion.map((row,i)=>[model.classes[i],...row]))+'</details><p>'
      +resultDownload(o+'-validation.csv','Validation history',topic)+' · '+resultDownload(o+'-predictions.csv','Held-out predictions by county',topic)+'</p>';
  }
  if(topic==='xgboost') html += '<h4>Feature importance</h4>'+analysisFigure(topic,'feature-importance','Average gain from splits on each feature, scaled to sum to one within each outcome. Home value ranked first for inflow, rent for outflow and homeownership for net direction.');
  return html + comparison(topic,d);
}

function regressionResults(topic, d) {
  const modelName = topic === 'xgboost' ? 'XGBoost' : 'Gradient boosting';
  return '<h4 id="section-results-rates">How accurately can we predict migration rates?</h4>'
    + rateTables([[modelName, d.rates]])
    + '<p>' + resultDownload('rate-scores.csv','Full and reduced model scores and selected rounds',topic) + ' · '
    + resultDownload('rate-predictions.csv','Observed and predicted rates by county',topic) + '</p>';
}

export function renderBoosting(topic, d) {
  const x = topic === 'xgboost', filename = x ? 'fit_xgboost.py' : 'gradient_boosting.py';
  const [classification, regression] = d.conclusion_sections;
  return section('overview','Overview',overview(topic,d))
    +section('data-prep','Data Prep',preparation(topic,d))
    +section('code','Code',`<p>${resultDownload(filename,'Download the notebook’s Python code',topic)} · ${resultDownload(topic+'.ipynb','Executed Jupyter notebook',topic)} · ${resultDownload(topic+'.json','Results and selected settings',topic)}</p><p>Run the Python code from the repository root with the processed panel and the preceding model bundles. The notebook index lists the prerequisites.</p>` + subsectionProse(d.narrative.Code))
    +section('results','Results',
      `<section class="result-task" aria-labelledby="section-results-classification"><h3 id="section-results-classification">${esc(classification.title)}</h3>${classificationResults(topic,d)}</section>`
      +`<section class="result-task" aria-labelledby="section-results-regression"><h3 id="section-results-regression">${esc(regression.title)}</h3>${regressionResults(topic,d)}</section>`)
    +section('conclusions','Conclusions',
      subsectionProse([classification])+'<p><a href="#introduction/answer-q9">Read the answer to the classification question →</a></p>'
      +subsectionProse([regression])+'<p><a href="#introduction/answer-q10">Read the answer to the rate prediction question →</a></p>');
}
