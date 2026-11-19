import {renderSupervised,initSupervised} from './supervised.js?v=county-models-2';
export const render=data=>renderSupervised(data,true);
export const init=data=>initSupervised(data.naiveBayesResults.tasks);
