import {renderSupervised,initSupervised} from './supervised.js?v=county-models-2';
export const render=data=>renderSupervised(data,false);
export const init=data=>initSupervised(data.decisionTreeResults.tasks);
