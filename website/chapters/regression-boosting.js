import {esc} from '../shared.js';
import {conclusionProse, resultDownload, resultTable} from './components.js';

const names = {inflow:'Inflow intensity', outflow:'Outflow intensity', net:'Net direction'};
const format = n => n.toFixed(3);
const pct = n => (100*n).toFixed(1)+'%';
const signed = (n, digits=3) => (n>0?'+':'')+n.toFixed(digits);
const mean = values => values.reduce((a,b)=>a+b,0)/values.length;
const section = (id, title, html) =>
  `<section class="section"><h2 id="section-${id}">${title}</h2>${html}</section>`;
const paragraph = text => `<div class="prose analysis-prose"><p>${text}</p></div>`;
const link = (topic, file, text) => resultDownload(file,text,topic);
function image(topic, file, caption) {
  const url=`assets/${topic}/${file}.png`;
  return `<figure class="chart-card analysis-figure"><a href="${url}"><img loading="lazy" src="${url}" alt="${esc(caption)}"></a><figcaption class="caption">${esc(caption)}</figcaption></figure>`;
}

function prep(topic, d) {
  const ctx=d.context;
  const cuts=resultTable(['Target column','Low at or below','Medium at or below','High above'],
    ['inflow','outflow'].map(o=>[o+'_class',format(ctx.thresholds[o][0]),format(ctx.thresholds[o][1]),format(ctx.thresholds[o][1])]));
  return paragraph(`Each row represents one eligible county in 2023. Supervised learning pairs county measurements with a known outcome. Sorting by FIPS and randomly splitting with seed ${ctx.seed} assigned ${ctx.split_counts.train.toLocaleString()} counties to training and ${ctx.split_counts.test} to testing. Keeping counties disjoint prevents the same observation from influencing model selection and final evaluation. Five-fold validation uses only training counties.`)
    +paragraph('The 13 numeric predictors describe population, age, education, housing, income, poverty, unemployment, FEMA incidents and annual weather. FIPS identifies each row. The two intensity labels use separate training tertiles of IRS individuals per 1,000 ACS residents. The middle class includes the upper cutoff. For net_class, positive rates indicate Net inflow and negative rates indicate Net outflow. The eight zero-rate training counties are excluded from net classification, leaving 2,432 training and 610 test counties.')
    +cuts
    +(topic==='regression'?paragraph('Linear regression uses net_individuals_per_1000, inflow_individuals_per_1000 and outflow_individuals_per_1000 as numeric targets. Zero remains a valid net rate. Its five inputs are annualized rent divided by income (%), home value divided by income, a metropolitan indicator, and the two affordability measures multiplied by that indicator. The July 2023 county delineation groups micropolitan and outside-CBSA counties together. <a href="https://www2.census.gov/programs-surveys/metro-micro/geographies/reference-files/2023/delineation-files/">Census source</a>.')
    :paragraph('AdaBoost receives a numeric feature matrix. In the source sample, declarations is a raw count. In the training sample, log1p_incidents is ln(1 + declarations). Population, income, home value and rent use base-10 logarithms. County identifiers and text-valued outcome labels accompany the rows for inspection and stay outside the feature matrix. There are no categorical predictor columns to one-hot encode.'))
    +`<p class="analysis-downloads">${link(topic,'modeling-data.csv','Full labeled modeling data and split')} · ${link(topic,'context.json','Cutoffs and provenance')}</p>`
    +d.samples.map((s,i)=>`<h3>${['Labeled source sample','Training set','Testing set'][i]}</h3><p>${link(topic,s.name+'.csv','Download 20 rows')} · Five rows shown in FIPS order.</p>`
      +image(topic,s.images[0].replace('.png',''),s.columns.slice(0,6).join(', '))
      +`<details><summary>Remaining sample columns</summary><div class="analysis-samples">${s.images.slice(1).map((name,j)=>image(topic,name.replace('.png',''),s.columns.slice((j+1)*6,(j+2)*6).join(', '))).join('')}</div></details>`).join('');
}

function code(topic) {
  return paragraph(topic==='regression'
    ? 'The Python notebook fits LinearRegression for continuous rates and LogisticRegression for direction and intensity. Each logistic validation fold fits its own standardization. Mean validation macro-F1 selects C, the inverse regularization strength, from 0.01, 0.1, 1, 10 and 100. Ties favor smaller C. Common-slope and metro-interaction linear models share five shuffled folds for the RMSE comparison. The notebook prespecifies the interaction model for the held-out rate predictions.'
    : 'The Python notebook fits AdaBoostClassifier with depth-one DecisionTreeClassifier estimators. At learning rates 0.1, 0.5 and 1.0, each fold records validation accuracy and macro-F1 after each available round up to 200. Only rounds reached by every fold qualify. Mean validation macro-F1 selects the round and learning rate separately for the full and reduced models. Exact ties favor fewer rounds, then a lower learning rate.')
    +`<p>${link(topic,topic+'.py','Download the notebook’s Python code')} · ${link(topic,topic+'.json','Model results and settings')}</p>`
    +paragraph('Run the code from the repository root with the project Python environment, processed county panel and Part 3 result bundles. The script uses the project’s shared preparation, evaluation and figure helpers.');
}

function classifierResults(topic, data) {
  const logistic=topic==='regression';
  const rows=logistic ? Object.entries(data.tasks) : ['inflow','outflow','net'].map(o=>[o,data.tasks[o]]);
  return (logistic ? resultTable(['Target','Test accuracy','Comparator','Comparator accuracy','Difference (pp)','Difference (counties)'],
    rows.map(([o,t])=>[names[o],pct(t.accuracy),t.reference,pct(t.reference_accuracy),signed(100*(t.accuracy-t.reference_accuracy),2),signed(t.difference_correct,0)])) : '')
    +rows.map(([o,t])=>{
      const {full,reduced}=t.choices;
      const parameter=c=>logistic?`C = ${c.C}`:`${c.rounds} rounds, rate ${c.rate}`;
      const comparison=t.difference_correct===0?'tied':t.difference_correct>0?'classified more counties correctly':'classified fewer counties correctly';
      return `<h3>${names[o]}</h3>`+paragraph(logistic
        ? `On the same ${t.test_count} test counties, logistic regression ${comparison} compared with ${esc(t.reference)}. The signed difference is ${signed(t.difference_correct,0)} counties.`
        : `The full AdaBoost model fitted ${t.fitted_rounds} stumps and classified ${pct(t.accuracy)} of the held-out counties correctly.`)
        +resultTable(['Predictors','Selected setting','Validation macro-F1','Validation accuracy'],[
          ['Full',parameter(full),format(full.macro_f1),pct(full.accuracy)],
          [logistic?'Without age and education':'Without incidents and weather',parameter(reduced),format(reduced.macro_f1),pct(reduced.accuracy)]])
        +paragraph(`Adding ${logistic?'age and education':'incidents and weather'} changed validation macro-F1 by ${signed(t.cv_gain)}.`)
        +image(topic,o+'-confusion',`${names[o]} on held-out counties. Rows show the observed class. Columns show the predicted class.`)
        +`<details><summary>Read confusion counts by class</summary>${resultTable(['Actual / predicted',...t.model.classes],t.model.confusion.map((row,i)=>[t.model.classes[i],...row]))}</details>`
        +(logistic?'':image(topic,o+'-validation',`${names[o]} validation accuracy by round and learning rate. The star marks the setting chosen by validation macro-F1.`))
        +`<p>${link(topic,o+'-predictions.csv','Paired test predictions')} · ${link(topic,o+'-full-folds.csv','Full model fold scores')} · ${link(topic,o+'-reduced-folds.csv','Reduced model fold scores')}${logistic?' · '+link(topic,o+'-coefficients.csv','Coefficients in input units'):''}</p>`;
    }).join('');
}

function naiveBayesComparison(d) {
  const outcomes=Object.entries(d.naive_bayes);
  const correct=m=>m.confusion.reduce((sum,row,i)=>sum+row[i],0);
  return '<h3>Naive Bayes comparisons across all three outcomes</h3>'
    +paragraph('Both classifiers use the same 13 county characteristics. Inflow and outflow each have Low, Medium and High classes based on their own rate cutoffs. The sign of the net migration rate defines the two direction classes. Within each training fold, the Naive Bayes pipeline fits up to five quantile bins per predictor. Each county activates one indicator per predictor. Multinomial Naive Bayes learns class priors and smoothed indicator frequencies, then predicts the class with the highest log score.')
    +paragraph('Five stratified training folds select the smoothing parameter alpha separately for each outcome by mean macro-F1. Each selected pipeline is refitted on all eligible training counties. Its predictions matched the saved Naive Bayes predictions county by county.')
    +resultTable(['Outcome','Alpha','Mean validation macro-F1','Selected'],outcomes.flatMap(([o,nb])=>
      nb.tuning.map(r=>[names[o],r.alpha,r.mean_test_score.toFixed(4),r.alpha===nb.alpha?'Yes':''])))
    +resultTable(['Outcome','Test counties','Naive Bayes correct','Logistic correct','Difference (counties)','Naive Bayes accuracy','Logistic accuracy','Naive Bayes macro-F1','Logistic macro-F1'],outcomes.map(([o,nb])=>{
      const t=d.tasks[o], logistic=t.model;
      return [names[o],t.test_count,correct(nb.model),correct(logistic),signed(correct(logistic)-correct(nb.model),0),
        pct(nb.model.accuracy),pct(logistic.accuracy),format(nb.model.macro_f1),format(logistic.macro_f1)];
    }))
    +paragraph('The difference counts how many more counties logistic regression classified correctly for each target. Accuracy weights counties equally. Macro-F1 weights classes equally within the target. <a href="#naivebayes/section-results">See the Naive Bayes results by class →</a>');
}

function decisionTreeComparison(d) {
  const rows = Object.keys(names).map(outcome => {
    const t = d.tasks[outcome];
    const correct = t.model.confusion.reduce((sum, row, i) => sum + row[i], 0);
    return [names[outcome], t.test_count, correct - t.difference_correct, correct, signed(t.difference_correct, 0),
      pct(t.reference_accuracy), pct(t.accuracy), format(t.reference_macro_f1), format(t.model.macro_f1)];
  });
  const {inflow, outflow, net} = d.tasks;
  return '<h3 id="section-results-decision-trees">Comparison with decision trees</h3>'
    +paragraph('Each outcome has its own decision tree. Mean macro-F1 across five training folds selects its depth, minimum leaf size and split criterion. The tree and the full AdaBoost ensemble use the same 13 county characteristics and training split. Predictions are paired by county FIPS on the held-out set. Accuracy counts each county equally. Macro-F1 gives each class equal weight.')
    +resultTable(['Outcome','Test counties','Tree correct','AdaBoost correct','Additional correct','Tree accuracy','AdaBoost accuracy','Tree macro-F1','AdaBoost macro-F1'],rows)
    +paragraph(`AdaBoost correctly classified ${inflow.difference_correct} more counties for inflow intensity and ${outflow.difference_correct} more for outflow intensity. Its largest gain was for net direction, with ${net.difference_correct} more counties classified correctly and macro-F1 rising from ${format(net.reference_macro_f1)} to ${format(net.model.macro_f1)}. <a href="#dectrees/section-results">See the decision-tree results by class.</a>`);
}

function rateResults(d) {
  const rows=Object.entries(d.linear);
  const net=d.linear.net;
  return `<h3>Q6 · Affordability and continuous migration rates</h3>`+paragraph('RMSE measures the typical size of a prediction error in individuals per 1,000 residents. R² measures improvement in squared error relative to predicting the test mean. The interaction model estimates separate affordability slopes for metro and nonmetro counties.')
    +resultTable(['Rate','CV RMSE, common slopes','CV RMSE, interactions','Test RMSE, interactions','Test R²'],rows.map(([o,r])=>[o,format(mean(r.validation_rmse.common)),format(mean(r.validation_rmse.interaction)),format(r.rmse),format(r.r2)]))
    +'<h4>From fitted coefficients to metro and nonmetro slopes</h4>'
    +paragraph('Fit a separate model for each rate using rent share, home-value-to-income multiple, a metro indicator, and the product of the indicator with each affordability measure. Read the four slope coefficients from each fit.')
    +resultTable(['Outcome','Rent','Metro × rent','Value','Metro × value'],rows.map(([o,r])=>[o,format(r.rent_slope),format(r.rent_interaction),format(r.value_slope),format(r.value_interaction)]))
    +paragraph('Set the metro indicator to 0 for a nonmetro county. The interaction terms drop out, leaving the rent and value coefficients as the two slopes. Set the indicator to 1 for a metro county. Add the rent coefficient to the metro × rent coefficient, and the value coefficient to the metro × value coefficient. The intercept and the metro main effect cancel when taking a change within either group.')
    +resultTable(['Rate','Nonmetro rent slope','Metro rent slope','Nonmetro value slope','Metro value slope'],rows.map(([o,r])=>[o,format(r.rent_slope),format(r.rent_slope+r.rent_interaction),format(r.value_slope),format(r.value_slope+r.value_interaction)]))
    +'<h4>Worked example for net migration</h4>'
    +paragraph(`At a fixed home-value multiple of 3, increasing rent share from 18% to 19% changes the fitted net rate by ${signed(net.rent_slope)} individuals per 1,000 in a nonmetro county. In a metro county, the change is ${format(net.rent_slope)} + (${format(net.rent_interaction)}) ≈ ${signed(net.rent_slope+net.rent_interaction)}.`)
    +paragraph(`Hold rent share at 18% and increase the home-value-to-income multiple from 3 to 4. The fitted net rate changes by ${signed(net.value_slope)} individuals per 1,000 in a nonmetro county. In a metro county, the change is ${format(net.value_slope)} + (${format(net.value_interaction)}) ≈ ${signed(net.value_slope+net.value_interaction)}.`)
    +paragraph(`Rent share and the home-value multiple use different units. Across training counties, their 25th-to-75th percentile spans are ${d.affordability_iqr.annual_rent_pct_income.toFixed(2)} percentage points and ${d.affordability_iqr.value_income_multiple.toFixed(2)} multiples, respectively. Multiplying each slope above by its corresponding span gives the rate change for a typical difference in that measure, holding the other fixed.`)
    +resultTable(['Rate change per interquartile increase','Nonmetro rent','Metro rent','Nonmetro value','Metro value'],rows.map(([o,r])=>[
      o,signed(r.rent_slope*d.affordability_iqr.annual_rent_pct_income,2),signed((r.rent_slope+r.rent_interaction)*d.affordability_iqr.annual_rent_pct_income,2),
      signed(r.value_slope*d.affordability_iqr.value_income_multiple,2),signed((r.value_slope+r.value_interaction)*d.affordability_iqr.value_income_multiple,2)]))
    +rows.map(([o])=>image('regression',o+'-rate-fit',`Predicted versus observed ${o} migration rates for 610 test counties. The dashed line marks exact predictions.`)+link('regression',o+'-rate-predictions.csv','Download '+o+' rate predictions')).join('');
}

export function renderRegression({regression:d}) {
  const odds=d.education_odds;
  return section('overview','Overview',paragraph('How do age and education relate to migration classes (Q4), and how does the affordability–migration relationship vary by metro status (Q6)? Linear regression fits a numeric rate by minimizing squared residuals. Logistic regression fits class probabilities. A sigmoid converts a linear score into a probability for a binary class. At a probability above 0.5, the model chooses that class. For Low, Medium and High intensity, softmax converts three scores into probabilities summing to one and the largest probability determines the class.')
    +image('regression','regression-line','Illustrative fitted rates and residuals for six example counties.')
    +image('regression','regression-probabilities','Sigmoid probability for net direction and softmax probabilities for three levels of inflow.'))
    +section('data-prep','Data Prep',prep('regression',d))+section('code','Code',code('regression'))
    +section('results','Results','<h3>Q4 · Age, education and migration classes</h3>'+classifierResults('regression',d)
      +paragraph(`Holding the other characteristics fixed, a five-year higher median age multiplies the fitted odds of net inflow relative to net outflow by ${format(d.age_odds)}. A five-percentage-point higher share with a bachelor’s degree or above multiplies those odds by ${format(odds)}.`)+naiveBayesComparison(d)+rateResults(d))
    +section('conclusions','Conclusion',conclusionProse(d.conclusion_sections)+paragraph('<a href="#conclusion/section-limitations">Read the study limitations →</a>'));
}

export function renderAdaBoost({adaboost:d}) {
  return section('overview','Overview',paragraph('Do declared incidents and annual weather improve classification of county migration (Q5)? Bagging fits trees independently on resampled rows. Boosting fits one tree after another. Each AdaBoost decision stump splits on one numeric feature at one threshold. After each round, misclassified rows receive more relative weight in the next fit.')
    +image('adaboost','adaboost-ensembles','Bagging resamples counties independently. Boosting reweights them across rounds.')
    +paragraph('In discrete AdaBoost (SAMME), a stump’s vote weight alpha depends on its weighted error, the number of classes and the learning rate. A more accurate stump receives a larger vote. The model adds the alphas voting for each class and predicts the class with the greatest total.')
    +image('adaboost','adaboost-stumps','Five illustrative rows show how errors change the next fit and how stump weights determine the final vote.'))
    +section('data-prep','Data Prep',prep('adaboost',d))+section('code','Code',code('adaboost'))
    +section('results','Results',decisionTreeComparison(d)+classifierResults('adaboost',d)
      +`<h3>Declared incidents and high outflow</h3>`+paragraph('For each observed incident count, assign that count to every training county while keeping its remaining characteristics fixed. The averages below describe the fitted model’s response.')
      +resultTable(['Declared incidents','Mean fitted probability of high outflow'],d.incident_profile.map(r=>[r.incidents,(100*r.probability).toFixed(2)+'%'])))
    +section('conclusions','Conclusion',conclusionProse(d.conclusion_sections)+paragraph('<a href="#conclusion/section-limitations">Read the study limitations →</a>'));
}

