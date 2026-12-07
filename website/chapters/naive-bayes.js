import {renderSupervised,initSupervised} from './supervised.js?v=boosting-1';
export const render=data=>renderSupervised(data,true);
export const init=data=>initSupervised(data.naiveBayesResults.tasks);
