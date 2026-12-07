import * as introduction from './introduction.js?v=task-sections';
import * as findings from './findings.js?v=rates-1';
import * as eda from './eda.js';
import * as clustering from './clustering.js';
import * as pca from './pca.js';
import * as naiveBayes from './naive-bayes.js?v=boosting-1';
import * as decisionTrees from './decision-trees.js?v=boosting-1';
import {renderRegression, renderAdaBoost} from './regression-boosting.js?v=boosting-2';
import * as conclusion from './conclusion.js?v=rates-1';
import {renderBoosting} from './gradient-models.js?v=task-results';

// Dependencies are loaded on chapter entry. init may return a cleanup function.
export const chapters = [
  {title:'Introduction', heading:'County Characteristics and Migration Flows', slug:'introduction', group:'Overview', status:'complete', datasets:['intro','findings','population','geo','states'], ...introduction},
  {title:'Findings and limitations', heading:'What the Evidence Shows', slug:'findings', group:'Findings', status:'complete', datasets:['intro','findings'], ...findings},
  {title:'Conclusion', heading:'What County Migration Means for Communities', slug:'conclusion', group:'Findings', status:'complete', datasets:[], ...conclusion},
  {title:'Clustering', heading:'Clustering: Discovering County Profiles', slug:'clustering', group:'Analyses', status:'complete', datasets:['clusteringResults','geo','states'], ...clustering},
  {title:'PCA', heading:'Principal Component Analysis: Dimensions of County Characteristics', slug:'pca', group:'Analyses', status:'complete', datasets:['pcaResults'], ...pca},
  {title:'Naive Bayes', heading:'Naive Bayes: Classifying County Migration', slug:'naivebayes', group:'Analyses', status:'complete', datasets:['naiveBayesResults'], ...naiveBayes},
  {title:'Decision Trees', heading:'Decision Trees: Classifying County Migration', slug:'dectrees', group:'Analyses', status:'complete', datasets:['decisionTreeResults'], ...decisionTrees},
  {title:'Exploration and data', heading:'Migration Patterns and Their Data Foundations', slug:'data-prep-eda', group:'Data & Methods', status:'complete', datasets:['analysis','cleaningEvidence','geo','states'], ...eda},
  {title:'Regression', heading:'Regression: Demographics, Affordability and Migration', slug:'regression', group:'Analyses', status:'complete', datasets:['regression'], render:renderRegression, init(){}},
  {title:'AdaBoost', heading:'AdaBoost: Environmental Exposure and Migration', slug:'adaboost', group:'Analyses', status:'complete', datasets:['adaboost'], render:renderAdaBoost, init(){}},
  {title:'Gradient Boosting', heading:'Gradient Boosting: Migration Classes and Rates', slug:'gradientboosting', group:'Analyses', status:'complete', datasets:['gradient_boosting'], render: d => renderBoosting('gradient_boosting', d.gradient_boosting), init(){}},
  {title:'XGBoost', heading:'XGBoost: Migration Rates and Six-Classifier Comparison', slug:'xgboost', group:'Analyses', status:'complete', datasets:['xgboost'], render: d => renderBoosting('xgboost', d.xgboost), init(){}},
];

export const datasets = {
  intro:'introduction.json?v=rates-1', findings:'findings.json?v=rates-1', population:'population.json', geo:'county.geojson', states:'state.geojson',
  analysis:'exploration/analysis.json', cleaningEvidence:'cleaning/cleaning-evidence.json',
  clusteringResults:'clustering/clustering.json', pcaResults:'pca/pca.json',
  naiveBayesResults:'classification/naive-bayes.json?v=county-models-2', decisionTreeResults:'classification/decision-trees.json?v=county-models-2',
  gradient_boosting:'gradient_boosting/gradient_boosting.json?v=task-sections', xgboost:'xgboost/xgboost.json?v=task-sections',
  regression:'regression/regression.json?v=county-models-2', adaboost:'adaboost/adaboost.json?v=county-models-3',
};
