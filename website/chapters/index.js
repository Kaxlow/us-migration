import * as introduction from './introduction.js?v=county-models-2';
import * as findings from './findings.js?v=county-models-2';
import * as eda from './eda.js';
import * as clustering from './clustering.js';
import * as pca from './pca.js';
import * as naiveBayes from './naive-bayes.js?v=county-models-2';
import * as decisionTrees from './decision-trees.js?v=county-models-2';
import {renderRegression, renderAdaBoost} from './regression-boosting.js?v=county-models-3';
import * as placeholder from './placeholder.js?v=county-models-3';

// Dependencies are loaded on chapter entry. init may return a cleanup function.
export const chapters = [
  {title:'Overview', heading:'County Characteristics and Migration Flows', slug:'introduction', group:'Overview', status:'complete', datasets:['intro','findings','population','geo','states'], ...introduction},
  {title:'Findings and limitations', heading:'What the Evidence Shows', slug:'conclusion', group:'Findings', status:'complete', datasets:['intro','findings'], ...findings},
  {title:'Clustering', heading:'Clustering: Discovering County Profiles', slug:'clustering', group:'Analyses', status:'complete', datasets:['clusteringResults','geo','states'], ...clustering},
  {title:'PCA', heading:'Principal Component Analysis: Dimensions of County Characteristics', slug:'pca', group:'Analyses', status:'complete', datasets:['pcaResults'], ...pca},
  {title:'Naive Bayes', heading:'Naive Bayes: Classifying County Migration', slug:'naivebayes', group:'Analyses', status:'complete', datasets:['naiveBayesResults'], ...naiveBayes},
  {title:'Decision Trees', heading:'Decision Trees: Classifying County Migration', slug:'dectrees', group:'Analyses', status:'complete', datasets:['decisionTreeResults'], ...decisionTrees},
  {title:'Exploration and data', heading:'Migration Patterns and Their Data Foundations', slug:'data-prep-eda', group:'Data & Methods', status:'complete', datasets:['analysis','cleaningEvidence','geo','states'], ...eda},
  {title:'Regression', heading:'Regression: Demographics, Affordability and Migration', slug:'regression', group:'Analyses', status:'complete', datasets:['regression'], render:renderRegression, init(){}},
  {title:'AdaBoost', heading:'AdaBoost: Environmental Exposure and Migration', slug:'adaboost', group:'Analyses', status:'complete', datasets:['adaboost'], render:renderAdaBoost, init(){}},
  ...[['Gradient boosting','gradientboosting'],['XGBoost','xgboost']].map(([title,slug])=>({title,heading:title,slug,group:'Future work',status:'planned',datasets:[],render:()=>placeholder.render(title),init:placeholder.init})),
];

export const datasets = {
  intro:'introduction.json?v=county-models-2', findings:'findings.json?v=county-models-3', population:'population.json', geo:'county.geojson', states:'state.geojson',
  analysis:'exploration/analysis.json', cleaningEvidence:'cleaning/cleaning-evidence.json',
  clusteringResults:'clustering/clustering.json', pcaResults:'pca/pca.json',
  naiveBayesResults:'classification/naive-bayes.json?v=county-models-2', decisionTreeResults:'classification/decision-trees.json?v=county-models-2',
  regression:'regression/regression.json?v=county-models-2', adaboost:'adaboost/adaboost.json?v=county-models-3',
};
